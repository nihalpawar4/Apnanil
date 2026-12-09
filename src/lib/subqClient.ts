import { ReasoningLevel } from '@/types';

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
  reasoningEffort?: ReasoningLevel;
  responseFormat?: SubqJsonSchemaFormat;
  timeoutMs?: number;
  rawJsonInstruction?: string;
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

function summarizeSubqHttpError(status: number, bodyText: string): string {
  const compact = bodyText.replace(/\s+/g, ' ').trim().slice(0, 180);
  if (status === 401 || status === 403) {
    return `SubQ ${status}: Invalid or unauthorized API key${compact ? ` (${compact})` : ''}`;
  }
  if (status === 429) {
    return `SubQ 429: Rate limit exceeded${compact ? ` (${compact})` : ''}`;
  }
  if (status === 529) {
    return `SubQ 529: Upstream overloaded${compact ? ` (${compact})` : ''}`;
  }
  return `SubQ HTTP ${status}${compact ? `: ${compact}` : ''}`;
}

async function executeSingleSubqRequest(params: {
  endpoint: string;
  apiKey: string;
  model: string;
  reasoningEffort: ReasoningLevel;
  systemPrompt: string;
  userPrompt: string;
  responseFormat?: SubqJsonSchemaFormat;
  timeoutMs: number;
}): Promise<{
  ok: boolean;
  status: number;
  latencyMs: number;
  finishReason: string | null;
  content: string;
  error?: string;
  detail?: string;
}> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), params.timeoutMs);
  const startedAt = Date.now();

  try {
    // SubQ reasoning model requirement:
    // - Pin subq-savant-1.4
    // - Omit temperature, top_p, frequency_penalty, presence_penalty, logprobs, logit_bias, max_tokens
    // - Pass reasoning_effort: 'low' | 'high' | 'max' (never 'none')
    const bodyPayload: Record<string, unknown> = {
      model: params.model,
      reasoning_effort: params.reasoningEffort,
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userPrompt },
      ],
    };

    if (params.responseFormat) {
      bodyPayload.response_format = params.responseFormat;
    }

    const res = await fetch(params.endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify(bodyPayload),
    });

    const latencyMs = Date.now() - startedAt;

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status,
        latencyMs,
        finishReason: null,
        content: '',
        error: summarizeSubqHttpError(res.status, errText),
        detail: errText.slice(0, 300),
      };
    }

    const json = (await res.json()) as {
      choices?: Array<{
        finish_reason?: string | null;
        message?: { content?: string | null };
      }>;
    };

    const choice = json?.choices?.[0];
    const finishReason = choice?.finish_reason ?? null;
    const rawContent =
      typeof choice?.message?.content === 'string' ? choice.message.content : '';

    if (!rawContent.trim()) {
      return {
        ok: false,
        status: res.status,
        latencyMs,
        finishReason,
        content: '',
        error: `SubQ returned empty/null content (finish_reason=${finishReason || 'unknown'})`,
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
    const latencyMs = Date.now() - startedAt;
    const isAbort =
      err instanceof Error &&
      (err.name === 'AbortError' || /abort/i.test(err.message));
    const sec = Math.round(params.timeoutMs / 1000);
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      latencyMs,
      finishReason: null,
      content: '',
      error: isAbort
        ? `SubQ timeout after ${sec}s`
        : err instanceof Error
          ? `SubQ network error: ${err.message}`
          : 'SubQ network request failed',
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Calls SubQ chat completions with a strict 45s AbortController timeout
 * and automatic one-shot non-schema raw JSON retry on HTTP 400/422 or null content.
 */
export async function callSubqChatCompletion(
  params: SubqCallParams
): Promise<SubqCallResult> {
  const apiKey = (process.env.SUBQ_API_KEY || '').trim();
  const model = resolveSubqModel();
  const endpoint = resolveSubqEndpoint();
  const timeoutMs = Math.max(5000, params.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const reasoningEffort: ReasoningLevel =
    params.reasoningEffort === 'high' || params.reasoningEffort === 'max'
      ? params.reasoningEffort
      : 'low';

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
  });

  if (first.ok) {
    return {
      ok: true,
      status: first.status,
      latencyMs: first.latencyMs,
      model,
      keyConfigured: true,
      finishReason: first.finishReason,
      content: first.content,
      usedSchemaFallback: false,
    };
  }

  // Mandatory automatic non-schema fallback if strict json_schema triggered 400/422 or empty content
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
    'CRITICAL: Return ONLY a single valid raw JSON object (no markdown commentary outside JSON). Escape all LaTeX backslashes.'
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
  });

  if (!retry.ok) {
    console.error('[subqClient] raw JSON fallback also failed', {
      status: retry.status,
      latencyMs: retry.latencyMs,
      finishReason: retry.finishReason,
      error: retry.error,
    });
  }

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
 * Lightweight 1-line SubQ diagnostic ping for Settings -> Test AI Speed.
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

  const res = await callSubqChatCompletion({
    systemPrompt: 'Reply strictly with {"ok":true}',
    userPrompt: 'Ping',
    reasoningEffort: 'low',
    timeoutMs: 20000,
  });

  return {
    ok: res.ok,
    status: res.status,
    latencyMs: res.latencyMs,
    model: res.model,
    keyConfigured: res.keyConfigured,
    finishReason: res.finishReason,
    error: res.ok ? undefined : res.error || `SubQ HTTP ${res.status}`,
  };
}
