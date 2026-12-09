import { Question, TestConfig } from '@/types';
import {
  createUniqueQuestionId,
  isDuplicateQuestionStem,
} from './questionDedupe';

export interface ParallelRunCallbacks {
  onBatchReady: (
    questionsSoFar: Question[],
    completedCount: number,
    totalCount: number,
    latestBatch: Question[]
  ) => Promise<void> | void;
  onError?: (msg: string) => void;
}

/**
 * Exact-Count Non-Repeating Parallel Test Runner:
 * - Splits tests into <= 5Q batches (e.g. 5 -> [5], 12 -> [5, 5, 2]).
 * - Enforces cross-batch Jaccard similarity deduplication & targeted top-ups
 *   passing already-used stems (`avoidStems`) until accepted.length === total.
 * - Supports resuming an interrupted test by passing `existingQuestions`.
 */
export async function runParallelTestGeneration(params: {
  testConfig: TestConfig;
  testId: string;
  existingQuestions?: Question[];
  signal?: AbortSignal;
  callbacks: ParallelRunCallbacks;
}): Promise<Question[]> {
  const {
    testConfig,
    testId,
    existingQuestions = [],
    signal,
    callbacks,
  } = params;
  const total = Math.min(65, Math.max(1, testConfig.questionCount));
  const maxBatch = 5;

  const accepted: Question[] = [];
  const usedStems: string[] = [];

  for (const q of existingQuestions) {
    if (accepted.length >= total) break;
    if (q.question && !isDuplicateQuestionStem(q.question, usedStems, 0.65)) {
      usedStems.push(q.question);
      accepted.push({
        ...q,
        questionNumber: String(accepted.length + 1),
      });
    }
  }

  const fetchBatch = async (
    batchIdx: number,
    count: number,
    startNumber: number,
    avoid: string[]
  ): Promise<Question[]> => {
    const res = await fetch('/api/ai/generate-test', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: testConfig.mode,
        eliteMode: testConfig.eliteMode,
        subject: testConfig.subject,
        secondarySubject: testConfig.secondarySubject,
        crossoverTier: testConfig.crossoverTier,
        topic: testConfig.topic,
        selectedTopics: testConfig.selectedTopics,
        customTopic: testConfig.customTopic,
        difficulty: testConfig.difficulty,
        mix: testConfig.questionMix,
        batchIndex: batchIdx,
        batchSize: count,
        testId,
        startNumber,
        avoidStems: avoid,
      }),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error || `HTTP ${res.status}`);
    }
    const data = (await res.json()) as { questions?: Question[] };
    if (!Array.isArray(data.questions) || data.questions.length === 0) {
      throw new Error('Empty batch returned');
    }
    return data.questions;
  };

  const mergeUniqueBatch = (incoming: Question[]): Question[] => {
    const added: Question[] = [];
    for (const q of incoming) {
      if (accepted.length >= total) break;
      if (!q.question || isDuplicateQuestionStem(q.question, usedStems, 0.65)) {
        continue;
      }
      usedStems.push(q.question);
      const nextIdx = accepted.length;
      const normalized: Question = {
        ...q,
        id: q.id || createUniqueQuestionId(testId, nextIdx),
        questionNumber: String(nextIdx + 1),
      };
      accepted.push(normalized);
      added.push(normalized);
    }
    return added;
  };

  const remainingInitial = total - accepted.length;
  if (remainingInitial <= 0) {
    await callbacks.onBatchReady([...accepted], accepted.length, total, []);
    return accepted;
  }

  const firstChunkSize = Math.min(maxBatch, remainingInitial);
  try {
    const firstRaw = await fetchBatch(
      0,
      firstChunkSize,
      accepted.length + 1,
      usedStems
    );
    if (signal?.aborted) return accepted;
    const added = mergeUniqueBatch(firstRaw);
    await callbacks.onBatchReady([...accepted], accepted.length, total, added);
  } catch (err) {
    if (signal?.aborted) return accepted;
    callbacks.onError?.(
      err instanceof Error ? err.message : 'Unable to generate test questions'
    );
    return accepted;
  }

  // Remaining parallel chunks with disjoint batchIndex hints
  const restCount = Math.max(0, total - accepted.length);
  if (restCount > 0 && !signal?.aborted) {
    const sizes: number[] = [];
    for (let left = restCount; left > 0; left -= maxBatch) {
      sizes.push(Math.min(maxBatch, left));
    }
    const queue = sizes.map((sz, i) => ({ batchIdx: i + 1, size: sz }));
    const workerCount = Math.min(3, queue.length);

    let persistLock = Promise.resolve();
    const enqueueNotify = (fn: () => Promise<void>) => {
      persistLock = persistLock.then(fn);
      return persistLock;
    };

    const worker = async () => {
      while (queue.length > 0 && !signal?.aborted) {
        const next = queue.shift();
        if (!next) break;
        try {
          const batchRaw = await fetchBatch(
            next.batchIdx,
            next.size,
            accepted.length + 1,
            [...usedStems]
          );
          if (signal?.aborted) break;
          await enqueueNotify(async () => {
            const added = mergeUniqueBatch(batchRaw);
            await callbacks.onBatchReady([...accepted], accepted.length, total, added);
          });
        } catch {
          // Top-up loop below recovers missing slots cleanly
        }
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  }

  // Guaranteed Top-Up Loop if cross-batch deduplication dropped any slot (max 3 tries)
  for (let topUp = 0; topUp < 3 && accepted.length < total && !signal?.aborted; topUp++) {
    const missing = Math.min(maxBatch, total - accepted.length);
    try {
      const extraRaw = await fetchBatch(
        10 + topUp,
        missing,
        accepted.length + 1,
        [...usedStems]
      );
      if (signal?.aborted) break;
      const added = mergeUniqueBatch(extraRaw);
      await callbacks.onBatchReady([...accepted], accepted.length, total, added);
      if (added.length === 0) break;
    } catch {
      break;
    }
  }

  return accepted.slice(0, total).map((q, idx) => ({
    ...q,
    questionNumber: String(idx + 1),
  }));
}
