import { fetchWithFirebaseAuth } from './authHeaders';
import {
  GlobalSubqBatchPool,
  PoolTaskError,
  sharedBatchPool,
} from '@/lib/globalBatchPool';
import {
  buildTestBlueprint,
  groupBlueprintIntoMicroBatches,
  resolveBlueprintMode,
} from '@/lib/testBlueprint';
import { Question, SlotSpec, TestConfig } from '@/types';
import {
  createUniqueQuestionId,
  isDuplicateQuestionStem,
} from './questionDedupe';

export interface ParallelRunCallbacks {
  onBatchReady: (
    questionsSoFar: Question[],
    completedCount: number,
    totalCount: number,
    latestBatch: Question[],
    remainingSlots: SlotSpec[]
  ) => Promise<void> | void;
  onStatusNotice?: (notice: string | null) => void;
  onError?: (msg: string) => Promise<void> | void;
}

const CLIENT_BATCH_TIMEOUT_MS = 40000;

function formatCleanRunnerError(rawMsg: string): string {
  const clean = (rawMsg || '')
    .replace(/[{}"[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean || 'SubQ AI generation failed before completing the test.';
}

/**
 * Shared-Pool Adaptive Wave Runner:
 * - Dispatches ALL micro-batches into the shared global 6-slot Fast-Lane pool
 *   so simultaneous 5Q & 65Q jobs never exceed SubQ's 10-concurrent limit.
 * - Keeps 55s AbortController per-request timeout + upstream cancellation cleanup.
 * - Handles 429 rate-limit self-healing via GlobalSubqBatchPool (6->3->2 + 4 retries).
 */
export async function runWaveTestGeneration(params: {
  testConfig: TestConfig;
  testId: string;
  existingQuestions?: Question[];
  resumeSlots?: SlotSpec[];
  signal?: AbortSignal;
  pool?: GlobalSubqBatchPool;
  callbacks: ParallelRunCallbacks;
}): Promise<Question[]> {
  const {
    testConfig,
    testId,
    existingQuestions = [],
    resumeSlots,
    signal,
    pool = sharedBatchPool,
    callbacks,
  } = params;

  const total = Math.min(65, Math.max(1, Math.round(testConfig.questionCount) || 1));
  const eliteMode = resolveBlueprintMode(testConfig);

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

  const remainingNeeded = total - accepted.length;
  if (remainingNeeded <= 0) {
    await callbacks.onBatchReady([...accepted], accepted.length, total, [], []);
    return accepted;
  }

  const fullBlueprint = buildTestBlueprint(testConfig);
  const initialSlots: SlotSpec[] =
    resumeSlots && resumeSlots.length > 0
      ? resumeSlots.slice(0, total)
      : fullBlueprint.slice(accepted.length, accepted.length + remainingNeeded);

  const pendingSlots = new Map<number, SlotSpec>();
  for (const s of initialSlots) {
    pendingSlots.set(s.slotNumber, s);
  }

  const microBatches = groupBlueprintIntoMicroBatches(initialSlots, eliteMode);

  const mergeUniqueBatch = (
    incoming: Question[],
    completedSlots?: SlotSpec[]
  ): Question[] => {
    const added: Question[] = [];
    for (let i = 0; i < incoming.length; i++) {
      if (accepted.length >= total) break;
      const q = incoming[i];
      if (!q.question || isDuplicateQuestionStem(q.question, usedStems, 0.65)) {
        continue;
      }
      usedStems.push(q.question);
      const nextIdx = accepted.length;
      const slot = completedSlots?.[i];
      const normalized: Question = {
        ...q,
        id: q.id || createUniqueQuestionId(testId, nextIdx),
        questionNumber: String(nextIdx + 1),
        marks: slot?.marks ?? q.marks,
      };
      accepted.push(normalized);
      added.push(normalized);
    }
    return added;
  };

  const fetchMicroBatch = async (
    slots: SlotSpec[],
    avoid: string[],
    workerTopicHint?: string
  ): Promise<Question[]> => {
    if (signal?.aborted) {
      throw new Error('Cancelled by user');
    }

    const reqController = new AbortController();
    const timeoutTimer = setTimeout(
      () => reqController.abort(),
      CLIENT_BATCH_TIMEOUT_MS
    );
    const onExternalAbort = () => reqController.abort();
    signal?.addEventListener('abort', onExternalAbort, { once: true });

    let res: Response;
    try {
      res = await fetchWithFirebaseAuth('/api/ai/generate-batch', {
        method: 'POST',
        signal: reqController.signal,
        body: JSON.stringify({
          slots,
          testId,
          crossoverTier: testConfig.crossoverTier,
          difficulty: testConfig.difficulty,
          customTopic: testConfig.customTopic,
          workerTopicHint,
          avoidStems: avoid,
        }),
      });
    } catch (err) {
      if (signal?.aborted) {
        throw new Error('Cancelled by user');
      }
      const isAbort =
        reqController.signal.aborted ||
        (err instanceof Error &&
          (err.name === 'AbortError' || /abort/i.test(err.message)));
      if (isAbort) {
        throw new PoolTaskError(
          'Request timed out after 38s waiting for AI batch.',
          504,
          { retryableTransient: true }
        );
      }
      throw new PoolTaskError(
        err instanceof Error ? err.message : 'Network error calling AI batch.',
        502,
        { retryableTransient: true }
      );
    } finally {
      clearTimeout(timeoutTimer);
      signal?.removeEventListener('abort', onExternalAbort);
    }

    const bodyJson = (await res.json().catch(() => ({}))) as {
      questions?: Question[];
      error?: string;
      detail?: string;
    };

    if (res.status === 429) {
      throw new PoolTaskError(
        bodyJson.error || 'SubQ 429: Concurrent requests limit exceeded.',
        429,
        { retryable429: true }
      );
    }

    if (res.status === 502 || res.status === 504) {
      throw new PoolTaskError(
        bodyJson.error || `Upstream HTTP ${res.status}`,
        res.status,
        { retryableTransient: true }
      );
    }

    if (!res.ok) {
      throw new PoolTaskError(
        formatCleanRunnerError(
          bodyJson.error || bodyJson.detail || `Server HTTP ${res.status}`
        ),
        res.status
      );
    }

    if (!Array.isArray(bodyJson.questions) || bodyJson.questions.length === 0) {
      throw new PoolTaskError(
        bodyJson.error || 'Empty question batch returned',
        502,
        { retryableTransient: true }
      );
    }

    return bodyJson.questions;
  };

  let persistChain = Promise.resolve();
  const enqueueMerge = (fn: () => Promise<void>): Promise<void> => {
    persistChain = persistChain.then(fn);
    return persistChain;
  };

  const poolJobKey = testId;
  pool.registerJob({
    jobId: poolJobKey,
    totalQuestions: total,
    onStatusNotice: callbacks.onStatusNotice,
  });

  const onAbortPool = () => {
    pool.unregisterJob(poolJobKey);
  };
  signal?.addEventListener('abort', onAbortPool, { once: true });

  let hardErrorMsg: string | null = null;

  try {
    await Promise.all(
      microBatches.map(async (batch) => {
        if (signal?.aborted) return;
        try {
          const rawQuestions = await pool.enqueue(
            poolJobKey,
            batch.batchId,
            () => fetchMicroBatch(batch.slots, usedStems.slice(-14), batch.workerTopicHint)
          );
          if (signal?.aborted) return;

          await enqueueMerge(async () => {
            if (signal?.aborted) return;
            const added = mergeUniqueBatch(rawQuestions, batch.slots);
            const satisfiedCount = Math.min(added.length, batch.slots.length);
            for (let sIdx = 0; sIdx < satisfiedCount; sIdx++) {
              pendingSlots.delete(batch.slots[sIdx].slotNumber);
            }
            await callbacks.onBatchReady(
              [...accepted],
              accepted.length,
              total,
              added,
              Array.from(pendingSlots.values())
            );
          });
        } catch (err) {
          if (signal?.aborted) return;
          const msg =
            err instanceof Error
              ? formatCleanRunnerError(err.message)
              : 'Micro-batch generation failed';
          hardErrorMsg = hardErrorMsg || msg;
        }
      })
    );

    await persistChain;

    if (signal?.aborted) {
      return accepted;
    }

    // Targeted 1-round top-up via shared pool ONLY if >= 1 Q succeeded and gaps remain
    if (accepted.length > 0 && accepted.length < total && !signal?.aborted) {
      const missingTotal = total - accepted.length;
      const leftover = Array.from(pendingSlots.values());
      const neededSlots: SlotSpec[] = [];

      for (let i = 0; i < missingTotal; i++) {
        if (i < leftover.length) {
          const s = leftover[i];
          neededSlots.push({
            ...s,
            angleHint: `${s.angleHint} — fresh angle top-up`,
          });
        } else {
          const fallbackSlot =
            fullBlueprint[(accepted.length + i) % fullBlueprint.length];
          neededSlots.push({
            ...fallbackSlot,
            slotNumber: accepted.length + i + 1,
            angleHint: `${fallbackSlot.angleHint} — distinct top-up #${i + 1}`,
          });
        }
      }

      const topUpBatches = groupBlueprintIntoMicroBatches(neededSlots, eliteMode);
      await Promise.all(
        topUpBatches.map(async (batch, idx) => {
          if (signal?.aborted || accepted.length >= total) return;
          try {
            const topUpRaw = await pool.enqueue(
              poolJobKey,
              `topup-${idx}-${batch.batchId}`,
              () => fetchMicroBatch(batch.slots, usedStems.slice(-14), batch.workerTopicHint)
            );
            if (signal?.aborted) return;
            await enqueueMerge(async () => {
              if (signal?.aborted || accepted.length >= total) return;
              const added = mergeUniqueBatch(topUpRaw, batch.slots);
              for (
                let sIdx = 0;
                sIdx < Math.min(added.length, batch.slots.length);
                sIdx++
              ) {
                pendingSlots.delete(batch.slots[sIdx].slotNumber);
              }
              await callbacks.onBatchReady(
                [...accepted],
                accepted.length,
                total,
                added,
                Array.from(pendingSlots.values())
              );
            });
          } catch (err) {
            hardErrorMsg =
              hardErrorMsg ||
              (err instanceof Error
                ? formatCleanRunnerError(err.message)
                : 'Top-up batch failed');
          }
        })
      );

      await persistChain;
    }

    if (accepted.length === 0 && !signal?.aborted) {
      await callbacks.onError?.(
        hardErrorMsg ||
          'All AI generation requests failed after retries. Please check Settings -> Test AI Speed.'
      );
      return [];
    }

    return accepted.slice(0, total).map((q, idx) => ({
      ...q,
      questionNumber: String(idx + 1),
    }));
  } finally {
    signal?.removeEventListener('abort', onAbortPool);
    pool.unregisterJob(poolJobKey);
    callbacks.onStatusNotice?.(null);
  }
}

export const runParallelTestGeneration = runWaveTestGeneration;
