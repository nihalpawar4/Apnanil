import { ChatPracticeConfig } from '@/types';
import { fetchWithFirebaseAuth, getAuthHeaders } from '@/lib/authHeaders';

let activeChatId = '';
let activeThreadTitle = '';
let nextChatPracticeConfig: ChatPracticeConfig | null = null;

export function setActiveAiChatMeta(chatId: string, title?: string): void {
  activeChatId = chatId || '';
  if (title !== undefined) activeThreadTitle = title;
}

export function setNextChatPracticeConfig(
  config: ChatPracticeConfig | null
): void {
  nextChatPracticeConfig = config;
}

export async function invalidateServerMemoryCacheClient(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const headers = await getAuthHeaders(false);
    if (!headers.Authorization) return;
    await fetchWithFirebaseAuth('/api/ai/memory/extract', {
      method: 'POST',
      body: JSON.stringify({ action: 'invalidate' }),
    });
  } catch {
    // non-fatal cache invalidation
  }
}

async function triggerPostStreamExtraction(params: {
  chatId: string;
  threadTitle?: string;
  userText: string;
  assistantContent: string;
}): Promise<void> {
  if (!params.userText.trim()) return;
  try {
    const headers = await getAuthHeaders(false);
    if (!headers.Authorization) return;
    const res = await fetchWithFirebaseAuth('/api/ai/memory/extract', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    if (res.ok && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('apnanil:memory-updated'));
    }
  } catch {
    // non-fatal background extraction
  }
}

function isChatEndpoint(input: RequestInfo | URL): boolean {
  try {
    const raw =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.pathname
          : input.url;
    if (raw === '/api/ai/chat') return true;
    const base =
      typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    return new URL(raw, base).pathname === '/api/ai/chat';
  } catch {
    return false;
  }
}

function readUserTextFromBody(body: BodyInit | null | undefined): string {
  if (typeof body !== 'string') return '';
  try {
    const parsed = JSON.parse(body) as { userText?: string };
    return typeof parsed.userText === 'string' ? parsed.userText : '';
  } catch {
    return '';
  }
}

/**
 * Installs a strictly scoped fetch enhancer ONLY for `/api/ai/chat`:
 * - Guarantees Firebase Bearer token attachment + 401 refresh retry if not already handled.
 * - Passively observes completed SSE turns without adding latency and invokes
 *   fire-and-forget POST /api/ai/memory/extract in the background.
 */
export function installAiChatMemoryBridge(): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as unknown as {
    __apnanilOrigFetch?: typeof window.fetch;
    __apnanilBridgeRefs?: number;
  };

  win.__apnanilBridgeRefs = (win.__apnanilBridgeRefs || 0) + 1;

  if (!win.__apnanilOrigFetch) {
    const nativeFetch = window.fetch.bind(window);
    win.__apnanilOrigFetch = nativeFetch;

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!isChatEndpoint(input)) {
        return nativeFetch(input, init);
      }

      const buildHeaders = async (forceRefresh: boolean) => {
        const merged = new Headers(
          init?.headers || (input instanceof Request ? input.headers : undefined)
        );
        if (forceRefresh || !merged.has('Authorization')) {
          const authHeaders = await getAuthHeaders(forceRefresh);
          if (authHeaders.Authorization) {
            merged.set('Authorization', authHeaders.Authorization);
          }
        }
        if (!merged.has('Content-Type')) {
          merged.set('Content-Type', 'application/json');
        }
        return merged;
      };

      const practiceOverride = nextChatPracticeConfig;
      nextChatPracticeConfig = null;

      let effectiveBody = init?.body;
      if (practiceOverride && typeof effectiveBody === 'string') {
        try {
          const parsedBody = JSON.parse(effectiveBody) as Record<string, unknown>;
          if (!parsedBody.practiceConfig) {
            parsedBody.practiceConfig = practiceOverride;
            effectiveBody = JSON.stringify(parsedBody);
          }
        } catch {
          // leave original body untouched if non-JSON
        }
      }

      const userText = readUserTextFromBody(effectiveBody);
      const capturedChatId = activeChatId || `chat-${Date.now()}`;
      const capturedTitle = activeThreadTitle || '';

      let res = await nativeFetch(input, {
        ...init,
        body: effectiveBody,
        headers: await buildHeaders(false),
      });

      if (res.status === 401) {
        const retryHeaders = await buildHeaders(true);
        if (retryHeaders.has('Authorization')) {
          res = await nativeFetch(input, {
            ...init,
            body: effectiveBody,
            headers: retryHeaders,
          });
        }
      }

      if (
        !res.ok ||
        !res.body ||
        typeof TransformStream === 'undefined'
      ) {
        return res;
      }

      try {
        const decoder = new TextDecoder();
        let sseBuf = '';
        let deltaAccum = '';
        let parsedFinalText = '';

        const observer = new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            controller.enqueue(chunk);
            try {
              sseBuf += decoder.decode(chunk, { stream: true });
              const events = sseBuf.split('\n\n');
              sseBuf = events.pop() || '';
              for (const evt of events) {
                const line = evt.trim();
                if (!line.startsWith('data:')) continue;
                const payload = JSON.parse(line.slice(5).trim()) as {
                  delta?: string;
                  done?: boolean;
                  parsed?: { content?: string };
                };
                if (payload.delta) deltaAccum += payload.delta;
                if (payload.done && payload.parsed?.content) {
                  parsedFinalText = payload.parsed.content;
                }
              }
            } catch {
              // Ignore passive parse noise; never disrupt stream
            }
          },
          flush() {
            const assistantContent = (parsedFinalText || deltaAccum).trim();
            if (userText.trim() && assistantContent) {
              setTimeout(() => {
                void triggerPostStreamExtraction({
                  chatId: capturedChatId,
                  threadTitle: capturedTitle,
                  userText,
                  assistantContent,
                });
              }, 0);
            }
          },
        });

        const transformedBody = res.body.pipeThrough(observer);
        return new Response(transformedBody, {
          status: res.status,
          statusText: res.statusText,
          headers: res.headers,
        });
      } catch {
        return res;
      }
    };
  }

  return () => {
    win.__apnanilBridgeRefs = Math.max(0, (win.__apnanilBridgeRefs || 1) - 1);
    if (win.__apnanilBridgeRefs === 0 && win.__apnanilOrigFetch) {
      window.fetch = win.__apnanilOrigFetch;
      delete win.__apnanilOrigFetch;
    }
  };
}
