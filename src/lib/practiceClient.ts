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

export async function fetchPracticeCard(
  params: FetchPracticeCardParams
): Promise<FetchPracticeCardResult> {
  const res = await fetchWithFirebaseAuth('/api/ai/practice-next', {
    method: 'POST',
    signal: params.signal,
    body: JSON.stringify({
      topic: params.topic,
      questionType: params.questionType,
      marks: params.marks,
      language: params.language || 'English',
      reasoningEffort: params.reasoningEffort || 'low',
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
    throw new Error(errText);
  }

  const data = (await res.json()) as {
    ok?: boolean;
    card?: ChatQuizCardSpec;
    latencyMs?: number;
    offlineFallback?: boolean;
    error?: string;
  };

  if (!data?.card) {
    throw new Error(data?.error || 'Missing question card in response');
  }

  return {
    card: data.card,
    latencyMs: data.latencyMs || 0,
    offlineFallback: data.offlineFallback,
  };
}
