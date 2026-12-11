import {
  ChatMessage,
  ChatQuizCardSpec,
  LanguageMode,
  PracticeMarksFilter,
  PracticeQuestionType,
  ReasoningLevel,
  SubqReasoningEffort,
} from '@/types';
import { fetchWithFirebaseAuth } from './authHeaders';

export interface FetchPracticeCardParams {
  topic: string;
  questionType: PracticeQuestionType;
  marks: PracticeMarksFilter;
  language?: LanguageMode;
  reasoningEffort?: SubqReasoningEffort | ReasoningLevel;
  avoidSnippets?: string[];
  signal?: AbortSignal;
}

export interface FetchPracticeCardResult {
  card: ChatQuizCardSpec;
  latencyMs: number;
  offlineFallback?: boolean;
}

export function buildPracticeContextKey(
  topic: string,
  questionType: PracticeQuestionType,
  marks: PracticeMarksFilter
): string {
  return `${topic.trim().toLowerCase()}::${questionType}::${marks}`;
}

export function formatQuizCardTag(card: ChatQuizCardSpec): string {
  return `[[QUIZ_CARD:${JSON.stringify(card)}]]`;
}

export function extractAvoidSnippetsFromMessages(
  messages: ChatMessage[],
  limit = 6
): string[] {
  const snippets: string[] = [];
  for (let i = messages.length - 1; i >= 0 && snippets.length < limit; i--) {
    const m = messages[i];
    if (!m || m.role !== 'assistant' || !m.content) continue;
    const match = m.content.match(/"question"\s*:\s*"((?:\\.|[^"\\]){10,160})"/);
    if (match?.[1]) {
      snippets.push(match[1].replace(/\s+/g, ' ').trim());
    }
  }
  return snippets.reverse();
}

class PracticeRequestError extends Error {
  status: number;
  retryable: boolean;

  constructor(message: string, status = 500, retryable = false) {
    super(message);
    this.name = 'PracticeRequestError';
    this.status = status;
    this.retryable = retryable;
  }
}

async function executePracticeCardAttempt(
  params: FetchPracticeCardParams,
  reasoningEffort: SubqReasoningEffort | ReasoningLevel
): Promise<FetchPracticeCardResult> {
  const attemptCtrl = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    attemptCtrl.abort();
  }, 60000);

  const onCallerAbort = () => attemptCtrl.abort();
  params.signal?.addEventListener('abort', onCallerAbort, { once: true });

  try {
    const res = await fetchWithFirebaseAuth('/api/ai/practice-next', {
      method: 'POST',
      signal: attemptCtrl.signal,
      body: JSON.stringify({
        topic: params.topic,
        questionType: params.questionType,
        marks: params.marks,
        language: params.language || 'English',
        reasoningEffort,
        avoidSnippets: (params.avoidSnippets || []).slice(-6),
      }),
    });

    if (!res.ok) {
      let errText = `Practice generator returned HTTP ${res.status}`;
      try {
        const errData = (await res.json()) as { error?: string };
        if (errData?.error) errText = errData.error;
      } catch {
        // ignore parse failure
      }
      const retryable =
        res.status === 408 || res.status === 502 || res.status === 504;
      throw new PracticeRequestError(errText, res.status, retryable);
    }

    const contentType = res.headers?.get?.('content-type') || '';
    if (contentType.includes('application/x-ndjson') && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let foundCard: FetchPracticeCardResult | null = null;

      const processLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        const msg = JSON.parse(trimmed) as {
          type?: 'ping' | 'card' | 'error';
          card?: ChatQuizCardSpec;
          latencyMs?: number;
          offlineFallback?: boolean;
          status?: number;
          error?: string;
        };
        if (msg.type === 'ping') return;
        if (msg.type === 'error') {
          const status = msg.status || 502;
          const retryable =
            status === 408 ||
            status === 502 ||
            status === 504 ||
            /timeout|idle|malformed|json/i.test(msg.error || '');
          throw new PracticeRequestError(
            msg.error || 'Practice question generation failed',
            status,
            retryable
          );
        }
        if (msg.type === 'card' && msg.card) {
          foundCard = {
            card: msg.card,
            latencyMs: msg.latencyMs ?? 0,
            offlineFallback: msg.offlineFallback,
          };
        }
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split('\n');
          buf = lines.pop() || '';
          for (const line of lines) {
            processLine(line);
          }
        }
        buf += decoder.decode();
        if (buf.trim()) {
          processLine(buf);
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // already released
        }
      }

      if (!foundCard) {
        throw new PracticeRequestError(
          'Practice stream ended without a question card',
          502,
          true
        );
      }
      return foundCard;
    }

    const data = (await res.json()) as {
      ok?: boolean;
      card?: ChatQuizCardSpec;
      latencyMs?: number;
      offlineFallback?: boolean;
      error?: string;
    };

    if (!data?.card) {
      throw new PracticeRequestError(
        data?.error || 'Missing question card in response',
        502,
        true
      );
    }

    return {
      card: data.card,
      latencyMs: data.latencyMs ?? 0,
      offlineFallback: data.offlineFallback,
    };
  } catch (err) {
    if (params.signal?.aborted) {
      throw err;
    }
    if (timedOut) {
      throw new PracticeRequestError(
        'Practice question timed out after 60s',
        504,
        true
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener('abort', onCallerAbort);
  }
}

export async function fetchPracticeCard(
  params: FetchPracticeCardParams
): Promise<FetchPracticeCardResult> {
  const requestedEffort = params.reasoningEffort || 'low';
  try {
    return await executePracticeCardAttempt(params, requestedEffort);
  } catch (err) {
    if (params.signal?.aborted) {
      throw err;
    }
    const isRetryable =
      (err instanceof PracticeRequestError && err.retryable) ||
      (err instanceof Error &&
        /timeout|idle|malformed|json|ended without|network|fetch failed/i.test(
          err.message
        ));

    if (!isRetryable) {
      throw err;
    }

    return await executePracticeCardAttempt(params, 'low');
  }
}
