import { ReasoningLevel, SubqReasoningEffort } from '@/types';

export function normalizeSubqReasoningEffort(
  effort?: ReasoningLevel | SubqReasoningEffort | 'turbo' | 'deep'
): SubqReasoningEffort {
  if (effort === 'max' || effort === 'high') return 'high';
  if (effort === 'medium' || effort === 'deep') return 'medium';
  return 'low';
}

export interface SubqJsonSchemaFormat {
  type: 'json_schema';
  json_schema: {
    name: string;
    strict: true;
    schema: Record<string, unknown>;
  };
}

export interface SubqCallParams {
  systemPrompt: string;
  userPrompt: string;
  reasoningEffort?: ReasoningLevel | SubqReasoningEffort;
  responseFormat?: SubqJsonSchemaFormat;
  timeoutMs?: number;
  idleTimeoutMs?: number;
  rawJsonInstruction?: string;
  stream?: boolean;
  signal?: AbortSignal;
  noStore?: boolean;
  onTokenActivity?: () => void;
}

export interface SubqCallResult {
  ok: boolean;
  status: number;
  latencyMs: number;
  model: string;
  keyConfigured: boolean;
  finishReason: string | null;
  content: string;
  usedSchemaFallback: boolean;
  error?: string;
  detail?: string;
}

const DEFAULT_TIMEOUT_MS = 45000;

export function resolveSubqModel(): string {
  const raw = (process.env.SUBQ_MODEL || 'subq-savant-1.4').trim();
  if (!raw || /subq-savant-latest/i.test(raw)) return 'subq-savant-1.4';
  return raw;
}

export function resolveSubqEndpoint(): string {
  const clean = (process.env.SUBQ_BASE_URL || 'https://api.subq.ai/v1')
    .trim()
    .replace(/\/+$/, '');
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`;
}

export function hasSubqApiKey(): boolean {
  return Boolean((process.env.SUBQ_API_KEY || '').trim());
}

/**
 * Strips raw upstream JSON objects into concise human-readable diagnostic messages.
 */
export function humanizeSubqError(status: number, bodyText = ''): string {
  let cleanMessage = '';
  const trimmed = bodyText.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { message?: string } | string;
        message?: string;
      };
      if (typeof parsed.error === 'string') cleanMessage = parsed.error;
      else if (parsed.error && typeof parsed.error.message === 'string') {
        cleanMessage = parsed.error.message;
      } else if (typeof parsed.message === 'string') {
        cleanMessage = parsed.message;
      }
    } catch {
      // fall through to raw cleanup
    }
  }
  const compact = (cleanMessage || trimmed)
    .replace(/[{}"[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 150);

  if (status === 401 || status === 403) {
    return 'SubQ 401: Invalid or unauthorized API key. Check SUBQ_API_KEY in Vercel.';
  }
  if (status === 429) {
    return compact
      ? `SubQ 429: ${compact}`
      : 'SubQ 429: Concurrent requests limit exceeded. Auto-throttling and retrying.';
  }
  if (status === 529) {
    return 'SubQ 529: Upstream server temporarily overloaded.';
  }
  if (status === 504) {
    return 'SubQ timeout after 45s while generating response.';
  }
  return compact ? `SubQ ${status}: ${compact}` : `SubQ HTTP ${status}`;
}

async function readStreamedSubqResponse(
  res: Response,
  signal: AbortSignal,
  onChunkActivity?: () => void
): Promise<{ content: string; finishReason: string | null }> {
  if (!res.body) {
    return { content: '', finishReason: null };
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let sseBuf = '';
  let content = '';
  let finishReason: string | null = null;

  try {
    while (true) {
      if (signal.aborted) {
        await reader.cancel().catch(() => {});
        break;
      }
      const { done, value } = await reader.read();
      if (done) break;
      onChunkActivity?.();
      sseBuf += decoder.decode(value, { stream: true });
      const lines = sseBuf.split('\n');
      sseBuf = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{
              finish_reason?: string | null;
              delta?: { content?: string | null };
              message?: { content?: string | null };
            }>;
          };
          const choice = parsed?.choices?.[0];
          if (choice?.finish_reason) finishReason = choice.finish_reason;
          const chunk =
            choice?.delta?.content ?? choice?.message?.content ?? '';
          if (typeof chunk === 'string' && chunk) {
            content += chunk;
          }
        } catch {
          // ignore partial SSE line
        }
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // already released
    }
  }

  return { content, finishReason };
}

async function executeSingleSubqRequest(params: {
  endpoint: string;
  apiKey: string;
  model: string;
  reasoningEffort: SubqReasoningEffort;
  systemPrompt: string;
  userPrompt: string;
  responseFormat?: SubqJsonSchemaFormat;
  timeoutMs: number;
  idleTimeoutMs?: number;
  stream: boolean;
  parentSignal?: AbortSignal;
  noStore?: boolean;
  onTokenActivity?: () => void;
}): Promise<{
  ok: boolean;
  status: number;
  latencyMs: number;
  finishReason: string | null;
  content: string;
  aborted?: boolean;
  error?: string;
  detail?: string;
}> {
  if (params.parentSignal?.aborted) {
    return {
      ok: false,
      status: 499,
      latencyMs: 0,
      finishReason: null,
      content: '',
      aborted: true,
      error: 'Cancelled by client',
    };
  }

  const controller = new AbortController();
  let abortReason: 'hard' | 'idle' | 'parent' | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  const hardTimer = setTimeout(() => {
    abortReason = 'hard';
    controller.abort();
  }, params.timeoutMs);

  const resetIdleTimer = () => {
    if (!params.stream || !params.idleTimeoutMs) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      abortReason = 'idle';
      controller.abort();
    }, params.idleTimeoutMs);
  };
  resetIdleTimer();

  const onParentAbort = () => {
    abortReason = 'parent';
    controller.abort();
  };
  params.parentSignal?.addEventListener('abort', onParentAbort, { once: true });

  const t0 = performance.now();

  try {
    // SubQ reasoning model requirement:
    // - Pin subq-savant-1.4
    // - Omit temperature, top_p, frequency_penalty, presence_penalty, logprobs, logit_bias, max_tokens
    // - Pass reasoning_effort: 'low' | 'medium' | 'high' (never 'max' or 'none')
    const bodyPayload: Record<string, unknown> = {
      model: params.model,
      reasoning_effort: params.reasoningEffort,
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userPrompt },
      ],
    };

    if (params.stream) {
      bodyPayload.stream = true;
    }
    if (params.responseFormat) {
      bodyPayload.response_format = params.responseFormat;
    }

    const res = await fetch(params.endpoint, {
      method: 'POST',
      signal: controller.signal,
      cache: params.noStore ? 'no-store' : 'default',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify(bodyPayload),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      return {
        ok: false,
        status: res.status,
        latencyMs,
        finishReason: null,
        content: '',
        error: humanizeSubqError(res.status, errText),
        detail: errText.slice(0, 300),
      };
    }

    resetIdleTimer();

    const contentType = res.headers?.get?.('content-type') || '';
    let finishReason: string | null = null;
    let rawContent = '';

    if (
      params.stream &&
      res.body &&
      (contentType.includes('text/event-stream') || typeof res.json !== 'function')
    ) {
      const streamed = await readStreamedSubqResponse(res, controller.signal, () => {
        resetIdleTimer();
        params.onTokenActivity?.();
      });
      rawContent = streamed.content;
      finishReason = streamed.finishReason;
    } else {
      const json = (await res.json()) as {
        choices?: Array<{
          finish_reason?: string | null;
          message?: { content?: string | null };
        }>;
      };
      const choice = json?.choices?.[0];
      finishReason = choice?.finish_reason ?? null;
      rawContent =
        typeof choice?.message?.content === 'string'
          ? choice.message.content
          : '';
    }

    const latencyMs = Math.max(1, Math.round(performance.now() - t0));

    if (!rawContent.trim()) {
      return {
        ok: false,
        status: res.status,
        latencyMs,
        finishReason,
        content: '',
        error: `SubQ returned empty content (finish_reason=${finishReason || 'unknown'})`,
      };
    }

    return {
      ok: true,
      status: res.status,
      latencyMs,
      finishReason,
      content: rawContent,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    if (params.parentSignal?.aborted || abortReason === 'parent') {
      return {
        ok: false,
        status: 499,
        latencyMs,
        finishReason: null,
        content: '',
        aborted: true,
        error: 'Cancelled by client',
      };
    }
    const isAbort =
      controller.signal.aborted ||
      (err instanceof Error &&
        (err.name === 'AbortError' || /abort/i.test(err.message)));
    const timeoutSec =
      abortReason === 'idle' && params.idleTimeoutMs
        ? Math.round(params.idleTimeoutMs / 1000)
        : Math.round(params.timeoutMs / 1000);
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      latencyMs,
      finishReason: null,
      content: '',
      error: isAbort
        ? abortReason === 'idle'
          ? `SubQ idle timeout after ${timeoutSec}s between tokens`
          : `SubQ timeout after ${timeoutSec}s`
        : err instanceof Error
          ? `SubQ network error: ${err.message}`
          : 'SubQ network request failed',
    };
  } finally {
    clearTimeout(hardTimer);
    if (idleTimer) clearTimeout(idleTimer);
    params.parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

/**
 * Calls SubQ chat completions with upstream cancellation propagation,
 * optional SSE streaming (`stream: true`), 45s timeout, and automatic
 * non-schema raw JSON retry on HTTP 400/422 or null content.
 */
export async function callSubqChatCompletion(
  params: SubqCallParams
): Promise<SubqCallResult> {
  const apiKey = (process.env.SUBQ_API_KEY || '').trim();
  const model = resolveSubqModel();
  const endpoint = resolveSubqEndpoint();
  const timeoutMs = Math.max(5000, params.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const reasoningEffort: SubqReasoningEffort = normalizeSubqReasoningEffort(
    params.reasoningEffort
  );
  const useStream = Boolean(params.stream);
  const effectiveIdleTimeoutMs =
    params.idleTimeoutMs ?? (useStream ? 35000 : undefined);

  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      latencyMs: 0,
      model,
      keyConfigured: false,
      finishReason: null,
      content: '',
      usedSchemaFallback: false,
      error: 'Missing SUBQ_API_KEY in server environment',
    };
  }

  const first = await executeSingleSubqRequest({
    endpoint,
    apiKey,
    model,
    reasoningEffort,
    systemPrompt: params.systemPrompt,
    userPrompt: params.userPrompt,
    responseFormat: params.responseFormat,
    timeoutMs,
    idleTimeoutMs: effectiveIdleTimeoutMs,
    stream: useStream,
    parentSignal: params.signal,
    noStore: params.noStore,
    onTokenActivity: params.onTokenActivity,
  });

  if (first.ok || first.aborted) {
    return {
      ok: first.ok,
      status: first.status,
      latencyMs: first.latencyMs,
      model,
      keyConfigured: true,
      finishReason: first.finishReason,
      content: first.content,
      usedSchemaFallback: false,
      error: first.error,
      detail: first.detail,
    };
  }

  // Automatic non-schema fallback if strict json_schema triggered 400/422 or empty content
  const shouldBypassSchema =
    Boolean(params.responseFormat) &&
    (first.status === 400 ||
      first.status === 422 ||
      (first.status === 200 && !first.content.trim()));

  if (!shouldBypassSchema) {
    console.error('[subqClient] request failed', {
      status: first.status,
      latencyMs: first.latencyMs,
      finishReason: first.finishReason,
      error: first.error,
    });
    return {
      ok: false,
      status: first.status,
      latencyMs: first.latencyMs,
      model,
      keyConfigured: true,
      finishReason: first.finishReason,
      content: '',
      usedSchemaFallback: false,
      error: first.error,
      detail: first.detail,
    };
  }

  console.warn('[subqClient] json_schema rejected or empty; retrying raw JSON mode', {
    status: first.status,
    error: first.error,
  });

  const fallbackPrompt = `${params.userPrompt}\n\n${
    params.rawJsonInstruction ||
    'CRITICAL: Return ONLY a single valid raw JSON object (no commentary outside JSON). Escape LaTeX backslashes.'
  }`;

  const retry = await executeSingleSubqRequest({
    endpoint,
    apiKey,
    model,
    reasoningEffort,
    systemPrompt: params.systemPrompt,
    userPrompt: fallbackPrompt,
    responseFormat: undefined,
    timeoutMs,
    idleTimeoutMs: effectiveIdleTimeoutMs,
    stream: useStream,
    parentSignal: params.signal,
    noStore: params.noStore,
    onTokenActivity: params.onTokenActivity,
  });

  return {
    ok: retry.ok,
    status: retry.status,
    latencyMs: first.latencyMs + retry.latencyMs,
    model,
    keyConfigured: true,
    finishReason: retry.finishReason,
    content: retry.content,
    usedSchemaFallback: true,
    error: retry.error,
    detail: retry.detail,
  };
}

/**
 * Uncached live SubQ diagnostic ping for Settings -> Test AI Speed.
 * Includes unique nonce + no-store fetch so Vercel/SubQ never return 0.0s cached hits.
 */
export async function pingSubqHealth(): Promise<{
  ok: boolean;
  status: number;
  latencyMs: number;
  model: string;
  keyConfigured: boolean;
  finishReason?: string | null;
  error?: string;
}> {
  const model = resolveSubqModel();
  if (!hasSubqApiKey()) {
    return {
      ok: false,
      status: 503,
      latencyMs: 0,
      model,
      keyConfigured: false,
      error: 'Missing SUBQ_API_KEY in Vercel / server environment',
    };
  }

  const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const res = await callSubqChatCompletion({
    systemPrompt: 'Reply strictly with OK.',
    userPrompt: `Reply OK ${nonce}`,
    reasoningEffort: 'low',
    timeoutMs: 25000,
    stream: false,
    noStore: true,
  });

  return {
    ok: res.ok,
    status: res.status,
    latencyMs: Math.max(1, res.latencyMs),
    model: res.model,
    keyConfigured: res.keyConfigured,
    finishReason: res.finishReason,
    error: res.ok ? undefined : res.error || humanizeSubqError(res.status),
  };
}
