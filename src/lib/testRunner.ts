import {
  buildTestBlueprint,
  groupBlueprintIntoMicroBatches,
  resolveBlueprintMode,
} from '@/lib/testBlueprint';
import {
  MicroBatchSpec,
  Question,
  SlotSpec,
  TestConfig,
} from '@/types';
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
  onError?: (msg: string) => Promise<void> | void;
}

class RetryableBatchError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const CLIENT_BATCH_TIMEOUT_MS = 55000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * High-Concurrency Adaptive Wave Runner for subq-savant-1.4:
 * - Splits Elite modes into 1-question parallel micro-calls across 5-8 workers
 *   and Standard tests into 3-question batches across up to 8-9 workers.
 * - Enforces strict 55s AbortController per-request timeout + max 1 retry per failed slot.
 * - Never hangs silently: transitions immediately to onError when all workers fail.
 */
export async function runWaveTestGeneration(params: {
  testConfig: TestConfig;
  testId: string;
  existingQuestions?: Question[];
  resumeSlots?: SlotSpec[];
  signal?: AbortSignal;
  callbacks: ParallelRunCallbacks;
}): Promise<Question[]> {
  const {
    testConfig,
    testId,
    existingQuestions = [],
    resumeSlots,
    signal,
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
    avoid: string[]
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
      res = await fetch('/api/ai/generate-batch', {
        method: 'POST',
        signal: reqController.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slots,
          testId,
          crossoverTier: testConfig.crossoverTier,
          difficulty: testConfig.difficulty,
          customTopic: testConfig.customTopic,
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
        throw new RetryableBatchError(
          'Request timed out after 55s waiting for AI batch.',
          504
        );
      }
      throw new RetryableBatchError(
        err instanceof Error ? err.message : 'Network error calling AI batch.',
        502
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

    if (res.status === 429 || res.status === 502 || res.status === 504) {
      throw new RetryableBatchError(
        bodyJson.error || `Upstream HTTP ${res.status}`,
        res.status
      );
    }

    if (!res.ok) {
      throw new Error(
        bodyJson.error || bodyJson.detail || `Server HTTP ${res.status}`
      );
    }

    if (!Array.isArray(bodyJson.questions) || bodyJson.questions.length === 0) {
      throw new RetryableBatchError(
        bodyJson.error || 'Empty question batch returned',
        502
      );
    }

    return bodyJson.questions;
  };

  let persistChain = Promise.resolve();
  const enqueueMerge = (fn: () => Promise<void>): Promise<void> => {
    persistChain = persistChain.then(fn);
    return persistChain;
  };

  interface QueuedBatch {
    spec: MicroBatchSpec;
    attempt: number;
  }

  const queue: QueuedBatch[] = microBatches.map((spec) => ({
    spec,
    attempt: 0,
  }));

  const maxConcurrency = total >= 30 ? 9 : 8;
  let allowedConcurrency = Math.min(maxConcurrency, queue.length);
  let inFlight = 0;
  let consecutiveSuccesses = 0;
  let hardErrorMsg: string | null = null;
  let delayedRetries = 0;
  const activeTimers = new Set<ReturnType<typeof setTimeout>>();

  await new Promise<void>((resolveAll) => {
    let resolved = false;
    const finishWave = () => {
      if (resolved) return;
      resolved = true;
      activeTimers.forEach((t) => clearTimeout(t));
      activeTimers.clear();
      signal?.removeEventListener('abort', onCancelWave);
      resolveAll();
    };

    const onCancelWave = () => {
      queue.length = 0;
      finishWave();
    };

    if (signal?.aborted) {
      finishWave();
      return;
    }
    signal?.addEventListener('abort', onCancelWave, { once: true });

    const checkDoneOrDispatch = () => {
      if (resolved) return;
      if (signal?.aborted) {
        finishWave();
        return;
      }

      if (queue.length === 0 && inFlight === 0 && delayedRetries === 0) {
        finishWave();
        return;
      }

      while (
        inFlight < allowedConcurrency &&
        queue.length > 0 &&
        !signal?.aborted &&
        !resolved
      ) {
        const item = queue.shift();
        if (!item) break;
        inFlight++;

        void (async () => {
          try {
            const rawQuestions = await fetchMicroBatch(
              item.spec.slots,
              usedStems.slice(-14)
            );
            if (signal?.aborted || resolved) return;

            consecutiveSuccesses++;
            if (
              consecutiveSuccesses >= 3 &&
              allowedConcurrency < maxConcurrency
            ) {
              allowedConcurrency = Math.min(
                maxConcurrency,
                allowedConcurrency + 1
              );
              consecutiveSuccesses = 0;
            }

            await enqueueMerge(async () => {
              if (signal?.aborted || resolved) return;
              const added = mergeUniqueBatch(rawQuestions, item.spec.slots);
              const satisfiedCount = Math.min(
                added.length,
                item.spec.slots.length
              );
              for (let sIdx = 0; sIdx < satisfiedCount; sIdx++) {
                pendingSlots.delete(item.spec.slots[sIdx].slotNumber);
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
            if (signal?.aborted || resolved) return;
            consecutiveSuccesses = 0;

            // Max 1 retry per failed slot strictly on retryable 429/502/504 errors
            if (err instanceof RetryableBatchError && item.attempt < 1) {
              allowedConcurrency = Math.max(
                4,
                Math.min(5, allowedConcurrency - 3)
              );
              const delayMs = 1500 + Math.floor(Math.random() * 400);
              delayedRetries++;
              const timer = setTimeout(() => {
                activeTimers.delete(timer);
                delayedRetries = Math.max(0, delayedRetries - 1);
                if (!signal?.aborted && !resolved) {
                  queue.push({
                    spec: item.spec,
                    attempt: item.attempt + 1,
                  });
                  checkDoneOrDispatch();
                } else {
                  checkDoneOrDispatch();
                }
              }, delayMs);
              activeTimers.add(timer);
            } else {
              const errMsg =
                err instanceof Error
                  ? err.message
                  : 'Micro-batch generation failed';
              hardErrorMsg = hardErrorMsg || errMsg;
            }
          } finally {
            inFlight = Math.max(0, inFlight - 1);
            checkDoneOrDispatch();
          }
        })();
      }
    };

    checkDoneOrDispatch();
  });

  await persistChain;

  if (signal?.aborted) {
    return accepted;
  }

  // Targeted 1-round parallel top-up ONLY if at least 1 Q succeeded and gaps remain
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
    const topUpQueue = [...topUpBatches];
    const topUpWorkers = Math.min(5, topUpQueue.length);

    await Promise.all(
      Array.from({ length: topUpWorkers }, async () => {
        while (topUpQueue.length > 0 && accepted.length < total && !signal?.aborted) {
          const batch = topUpQueue.shift();
          if (!batch) break;
          try {
            const topUpRaw = await fetchMicroBatch(
              batch.slots,
              usedStems.slice(-14)
            );
            if (signal?.aborted) break;
            await enqueueMerge(async () => {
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
              (err instanceof Error ? err.message : 'Top-up batch failed');
          }
        }
      })
    );
  }

  if (accepted.length === 0 && !signal?.aborted) {
    await callbacks.onError?.(
      hardErrorMsg ||
        'All AI generation requests failed or timed out without returning questions.'
    );
    return [];
  }

  return accepted.slice(0, total).map((q, idx) => ({
    ...q,
    questionNumber: String(idx + 1),
  }));
}

export const runParallelTestGeneration = runWaveTestGeneration;
