import { getFirebaseClient } from '@/lib/firebase';

let activeChatId = '';
let activeThreadTitle = '';

export function setActiveAiChatMeta(chatId: string, title?: string): void {
  activeChatId = chatId || '';
  if (title !== undefined) activeThreadTitle = title;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  try {
    const { auth } = getFirebaseClient();
    const token = await auth?.currentUser?.getIdToken();
    if (!token) return {};
    return { Authorization: `Bearer ${token}` };
  } catch {
    return {};
  }
}

export async function invalidateServerMemoryCacheClient(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const authHeaders = await getAuthHeaders();
    if (!authHeaders.Authorization) return;
    await fetch('/api/ai/memory/extract', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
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
    const authHeaders = await getAuthHeaders();
    if (!authHeaders.Authorization) return;
    const res = await fetch('/api/ai/memory/extract', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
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
 * - Attaches Firebase Auth Bearer ID token so /api/ai/chat verifies uid cleanly.
 * - Passively observes completed SSE turns without adding latency and invokes
 *   fire-and-forget POST /api/ai/memory/extract in the background.
 * Leaves BackgroundJobsContext, /api/ai/generate-batch, Tests, and PYQs untouched.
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

      const authHeaders = await getAuthHeaders();
      const mergedHeaders = new Headers(
        init?.headers || (input instanceof Request ? input.headers : undefined)
      );
      if (authHeaders.Authorization && !mergedHeaders.has('Authorization')) {
        mergedHeaders.set('Authorization', authHeaders.Authorization);
      }

      const nextInit: RequestInit = {
        ...init,
        headers: mergedHeaders,
      };

      const userText = readUserTextFromBody(init?.body);
      const capturedChatId = activeChatId || `chat-${Date.now()}`;
      const capturedTitle = activeThreadTitle || '';

      const res = await nativeFetch(input, nextInit);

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
