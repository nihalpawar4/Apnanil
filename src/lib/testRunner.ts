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
  onError?: (msg: string) => void;
}

class RetryableBatchError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * High-Concurrency Adaptive Wave Runner for subq-savant-1.4:
 * - Deterministically builds 1..N (up to 65) slots & groups into 2-Q or 3-Q micro-batches.
 * - Runs up to 8 concurrent workers (9 for 30-65Q tests), leaving headroom under SubQ's 10 limit.
 * - Adaptive rate-limit control: trims concurrency temporarily (to 4-5) and retries with jittered
 *   1.5s / 3s backoff on 429 / 502 / 504 without failing the whole test.
 * - Enforces live cross-batch stem deduplication + remainingSlots checkpointing + targeted top-up.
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

  // Use exact checkpointed resumeSlots if recovering an interrupted job, else plan cleanly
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
    const res = await fetch('/api/ai/generate-batch', {
      method: 'POST',
      signal,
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

    if (res.status === 429 || res.status === 502 || res.status === 504) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      throw new RetryableBatchError(
        errJson.error || `Upstream HTTP ${res.status}`,
        res.status
      );
    }

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error || `HTTP ${res.status}`);
    }

    const data = (await res.json()) as { questions?: Question[] };
    if (!Array.isArray(data.questions) || data.questions.length === 0) {
      throw new RetryableBatchError('Empty batch returned', 502);
    }
    return data.questions;
  };

  // Serialize state merging & persistence callbacks safely
  let persistChain = Promise.resolve();
  const enqueueMerge = (fn: () => Promise<void>): Promise<void> => {
    persistChain = persistChain.then(fn);
    return persistChain;
  };

  interface QueuedBatch {
    spec: MicroBatchSpec;
    attempt: number;
    earliestRunAt: number;
  }

  const queue: QueuedBatch[] = microBatches.map((spec) => ({
    spec,
    attempt: 0,
    earliestRunAt: 0,
  }));

  const maxConcurrency = total >= 30 ? 9 : 8;
  let allowedConcurrency = Math.min(maxConcurrency, queue.length);
  let inFlight = 0;
  let consecutiveSuccesses = 0;
  let hardErrorMsg: string | null = null;
  let delayedRetries = 0;

  await new Promise<void>((resolveAll) => {
    const checkDoneOrDispatch = () => {
      if (signal?.aborted) {
        if (inFlight === 0) resolveAll();
        return;
      }

      if (queue.length === 0 && inFlight === 0 && delayedRetries === 0) {
        resolveAll();
        return;
      }

      while (inFlight < allowedConcurrency && queue.length > 0 && !signal?.aborted) {
        const readyIdx = queue.findIndex((item) => item.earliestRunAt <= Date.now());
        if (readyIdx === -1) break;

        const [item] = queue.splice(readyIdx, 1);
        inFlight++;

        void (async () => {
          try {
            const rawQuestions = await fetchMicroBatch(
              item.spec.slots,
              usedStems.slice(-18)
            );
            if (signal?.aborted) return;

            consecutiveSuccesses++;
            if (
              consecutiveSuccesses >= 3 &&
              allowedConcurrency < maxConcurrency
            ) {
              allowedConcurrency = Math.min(maxConcurrency, allowedConcurrency + 1);
              consecutiveSuccesses = 0;
            }

            await enqueueMerge(async () => {
              const added = mergeUniqueBatch(rawQuestions, item.spec.slots);
              // Mark satisfied slots complete; retain unfulfilled slots if any deduped out
              const satisfiedCount = Math.min(added.length, item.spec.slots.length);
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
            if (signal?.aborted) return;
            consecutiveSuccesses = 0;

            if (err instanceof RetryableBatchError && item.attempt < 2) {
              // Adaptive throttle drop (8/9 -> 5) and jittered backoff (1.5s, 3s)
              allowedConcurrency = Math.max(4, Math.min(5, allowedConcurrency - 3));
              const nextAttempt = item.attempt + 1;
              const baseDelay = nextAttempt === 1 ? 1500 : 3000;
              const jitter = Math.floor(Math.random() * 400);
              const delayMs = baseDelay + jitter;

              delayedRetries++;
              setTimeout(() => {
                delayedRetries--;
                queue.push({
                  spec: item.spec,
                  attempt: nextAttempt,
                  earliestRunAt: Date.now(),
                });
                checkDoneOrDispatch();
              }, delayMs);
            } else {
              hardErrorMsg =
                hardErrorMsg ||
                (err instanceof Error ? err.message : 'Micro-batch generation failed');
            }
          } finally {
            inFlight--;
            checkDoneOrDispatch();
          }
        })();
      }
    };

    checkDoneOrDispatch();
  });

  await persistChain;

  // Targeted Parallel Exact-Count Top-Up Rounds (up to 3 rounds until accepted.length === total)
  for (
    let topUpRound = 0;
    topUpRound < 3 && accepted.length < total && !signal?.aborted;
    topUpRound++
  ) {
    const missingTotal = total - accepted.length;
    const leftover = Array.from(pendingSlots.values());
    const neededSlots: SlotSpec[] = [];

    for (let i = 0; i < missingTotal; i++) {
      if (i < leftover.length) {
        const s = leftover[i];
        neededSlots.push({
          ...s,
          angleHint: `${s.angleHint} — fresh variant top-up R${topUpRound + 1}`,
        });
      } else {
        const fallbackSlot =
          fullBlueprint[(accepted.length + i + topUpRound * 7) % fullBlueprint.length];
        neededSlots.push({
          ...fallbackSlot,
          slotNumber: accepted.length + i + 1,
          angleHint: `${fallbackSlot.angleHint} — distinct angle top-up R${topUpRound + 1}#${i + 1}`,
        });
      }
    }

    const topUpBatches = groupBlueprintIntoMicroBatches(neededSlots, eliteMode);
    let addedInRound = 0;
    const topUpQueue = [...topUpBatches];
    const topUpWorkers = Math.min(6, topUpQueue.length);

    await Promise.all(
      Array.from({ length: topUpWorkers }, async () => {
        while (topUpQueue.length > 0 && accepted.length < total && !signal?.aborted) {
          const batch = topUpQueue.shift();
          if (!batch) break;
          try {
            const topUpRaw = await fetchMicroBatch(
              batch.slots,
              usedStems.slice(-20)
            );
            if (signal?.aborted) break;
            await enqueueMerge(async () => {
              const added = mergeUniqueBatch(topUpRaw, batch.slots);
              addedInRound += added.length;
              for (let sIdx = 0; sIdx < Math.min(added.length, batch.slots.length); sIdx++) {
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
            if (accepted.length === 0 && !hardErrorMsg) {
              hardErrorMsg =
                err instanceof Error ? err.message : 'Unable to generate test questions';
            }
          }
        }
      })
    );

    if (addedInRound === 0) {
      await sleep(600);
      break;
    }
  }

  if (accepted.length === 0 && hardErrorMsg) {
    callbacks.onError?.(hardErrorMsg);
  }

  return accepted.slice(0, total).map((q, idx) => ({
    ...q,
    questionNumber: String(idx + 1),
  }));
}

export const runParallelTestGeneration = runWaveTestGeneration;
