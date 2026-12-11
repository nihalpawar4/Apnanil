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
  onPartialComplete?: (
    questionsSoFar: Question[],
    remainingSlots: SlotSpec[],
    reason: string
  ) => Promise<void> | void;
  onStatusNotice?: (notice: string | null) => void;
  onError?: (msg: string) => Promise<void> | void;
}

const CLIENT_BATCH_TIMEOUT_MS = 58000;
const TOPUP_BACKOFF_MS = [600, 1200, 2000] as const;

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function formatCleanRunnerError(rawMsg: string): string {
  const clean = (rawMsg || '')
    .replace(/[{}"[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean || 'SubQ AI generation failed before completing the test.';
}

/**
 * Shared-Pool Q1-First Adaptive Wave Runner:
 * - Solo 1Q worker runs first so Q1 completes in ~5-10s and unlocks Start Now.
 * - Remaining chunks run through GlobalSubqBatchPool (smooth cap = 3 + 200ms stagger).
 * - Smart Auto-Split Fallback: when a 2Q batch fails, automatically splits into
 *   two solo 1Q retries (max 1 retry per chunk) instead of retrying the same 2Q call.
 * - Client-side fetch timeout = 58s (matching server maxDuration = 60 + NDJSON keep-alives).
 * - Preserves partial completed questions cleanly whenever some chunks succeed.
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
      ? resumeSlots.slice(0, remainingNeeded)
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
        headers: {
          'x-batch-stream': '1',
        },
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
          'Request timed out after 58s waiting for AI batch.',
          504,
          { retryableTransient: true }
        );
      }
      throw new PoolTaskError(
        err instanceof Error ? err.message : 'Network error calling AI batch.',
        502,
        { retryableTransient: true }
      );
    }

    let bodyJson: {
      questions?: Question[];
      error?: string;
      status?: number;
      detail?: string;
    } = {};

    try {
      const contentType = res.headers?.get?.('content-type') || '';
      if (res.body && contentType.includes('application/x-ndjson')) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let lineBuf = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          lineBuf += decoder.decode(value, { stream: true });
          const lines = lineBuf.split('\n');
          lineBuf = lines.pop() || '';
          for (const rawLine of lines) {
            const trimmed = rawLine.trim();
            if (!trimmed) continue;
            try {
              const obj = JSON.parse(trimmed) as {
                tick?: number;
                questions?: Question[];
                error?: string;
                status?: number;
                detail?: string;
              };
              if (obj.tick && !obj.questions && !obj.error) {
                continue;
              }
              bodyJson = obj;
            } catch {
              // ignore partial NDJSON line
            }
          }
        }
        if (lineBuf.trim()) {
          try {
            const tailObj = JSON.parse(lineBuf.trim()) as typeof bodyJson;
            if (!('tick' in tailObj) || tailObj.questions || tailObj.error) {
              bodyJson = tailObj;
            }
          } catch {
            // ignore trailing non-JSON
          }
        }
      } else {
        bodyJson = (await res.json().catch(() => ({}))) as typeof bodyJson;
      }
    } catch (readErr) {
      if (signal?.aborted) {
        throw new Error('Cancelled by user');
      }
      const isAbort =
        reqController.signal.aborted ||
        (readErr instanceof Error &&
          (readErr.name === 'AbortError' || /abort/i.test(readErr.message)));
      throw new PoolTaskError(
        isAbort
          ? 'Request timed out after 58s while streaming AI batch.'
          : readErr instanceof Error
            ? readErr.message
            : 'Failed reading AI batch stream.',
        isAbort ? 504 : 502,
        { retryableTransient: true }
      );
    } finally {
      clearTimeout(timeoutTimer);
      signal?.removeEventListener('abort', onExternalAbort);
    }

    const effectiveStatus =
      typeof bodyJson.status === 'number' && bodyJson.status >= 400
        ? bodyJson.status
        : res.status;

    if (effectiveStatus === 429) {
      throw new PoolTaskError(
        bodyJson.error || 'SubQ 429: Concurrent requests limit exceeded.',
        429,
        { retryable429: true }
      );
    }

    if (effectiveStatus === 502 || effectiveStatus === 504) {
      throw new PoolTaskError(
        bodyJson.error || `Upstream HTTP ${effectiveStatus}`,
        effectiveStatus,
        { retryableTransient: true }
      );
    }

    if (!res.ok || (typeof bodyJson.status === 'number' && bodyJson.status >= 400)) {
      throw new PoolTaskError(
        formatCleanRunnerError(
          bodyJson.error || bodyJson.detail || `Server HTTP ${effectiveStatus}`
        ),
        effectiveStatus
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
  let fatalStatus: number | null = null;

  if (accepted.length === 0) {
    callbacks.onStatusNotice?.('Generating Q1...');
  }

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
            if (accepted.length >= 1) {
              callbacks.onStatusNotice?.(null);
            }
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

          // Smart Auto-Split Fallback:
          // Never blindly retry a failed 2-Q chunk — split it into two solo 1-Q calls (max 1 retry per chunk).
          const soloRetryTasks =
            batch.slots.length > 1
              ? batch.slots.map((soloSlot) => [soloSlot])
              : [batch.slots];

          await Promise.all(
            soloRetryTasks.map(async (soloSlots, sIdx) => {
              if (signal?.aborted || accepted.length >= total) return;
              const targetSlot = soloSlots[0];
              try {
                const retryRaw = await pool.enqueue(
                  poolJobKey,
                  `fallback-1q-${batch.batchId}-${targetSlot.slotNumber}-${sIdx}`,
                  () =>
                    fetchMicroBatch(
                      soloSlots,
                      usedStems.slice(-14),
                      `Solo fallback Slot#${targetSlot.slotNumber}: ${targetSlot.subject} (${targetSlot.topic})`
                    )
                );
                if (signal?.aborted) return;

                await enqueueMerge(async () => {
                  if (signal?.aborted || accepted.length >= total) return;
                  const added = mergeUniqueBatch(retryRaw, soloSlots);
                  if (accepted.length >= 1) {
                    callbacks.onStatusNotice?.(null);
                  }
                  if (added.length > 0) {
                    pendingSlots.delete(targetSlot.slotNumber);
                  }
                  await callbacks.onBatchReady(
                    [...accepted],
                    accepted.length,
                    total,
                    added,
                    Array.from(pendingSlots.values())
                  );
                });
              } catch (retryErr) {
                if (
                  retryErr instanceof PoolTaskError &&
                  (retryErr.status === 401 ||
                    retryErr.status === 403 ||
                    retryErr.status === 503)
                ) {
                  fatalStatus = retryErr.status;
                }
                const retryMsg =
                  retryErr instanceof Error
                    ? formatCleanRunnerError(retryErr.message)
                    : err instanceof Error
                      ? formatCleanRunnerError(err.message)
                      : 'Question worker timed out';
                hardErrorMsg = hardErrorMsg || retryMsg;
              }
            })
          );
        }
      })
    );

    await persistChain;

    if (signal?.aborted) {
      return accepted;
    }

    // Automatic Deficit Top-Up Loop (up to 3 solo 1Q recovery rounds with 600ms -> 1200ms -> 2000ms backoff)
    if (accepted.length < total && !signal?.aborted && !fatalStatus) {
      for (
        let round = 0;
        round < TOPUP_BACKOFF_MS.length &&
        accepted.length < total &&
        !signal?.aborted;
        round++
      ) {
        await sleepWithAbort(TOPUP_BACKOFF_MS[round], signal);
        if (signal?.aborted || accepted.length >= total) break;

        const missing = total - accepted.length;
        if (accepted.length > 0) {
          callbacks.onStatusNotice?.(`Finishing ${accepted.length}/${total}...`);
        }

        const candidates = Array.from(pendingSlots.values());
        if (candidates.length < missing) {
          const present = new Set(candidates.map((s) => s.slotNumber));
          for (const bpSlot of fullBlueprint) {
            if (candidates.length >= missing) break;
            if (!present.has(bpSlot.slotNumber)) {
              const variant: SlotSpec = {
                ...bpSlot,
                angleHint: `${bpSlot.angleHint} (Recovery angle R${round + 1})`,
              };
              candidates.push(variant);
              pendingSlots.set(variant.slotNumber, variant);
            }
          }
        }

        const roundSlots = candidates.slice(0, missing);
        if (roundSlots.length === 0) break;

        await Promise.all(
          roundSlots.map(async (slot, idx) => {
            if (signal?.aborted || accepted.length >= total) return;
            try {
              const topUpRaw = await pool.enqueue(
                poolJobKey,
                `auto-topup-r${round}-${idx}-${slot.slotNumber}`,
                () =>
                  fetchMicroBatch(
                    [slot],
                    usedStems.slice(-14),
                    `Solo unique recovery R${round + 1} Slot#${slot.slotNumber}: ${slot.subject} (${slot.topic})`
                  )
              );
              if (signal?.aborted) return;
              await enqueueMerge(async () => {
                if (signal?.aborted || accepted.length >= total) return;
                const added = mergeUniqueBatch(topUpRaw, [slot]);
                if (added.length > 0) {
                  pendingSlots.delete(slot.slotNumber);
                }
                callbacks.onStatusNotice?.(
                  accepted.length >= total
                    ? null
                    : `Finishing ${accepted.length}/${total}...`
                );
                await callbacks.onBatchReady(
                  [...accepted],
                  accepted.length,
                  total,
                  added,
                  Array.from(pendingSlots.values())
                );
              });
            } catch (err) {
              if (
                err instanceof PoolTaskError &&
                (err.status === 401 || err.status === 403 || err.status === 503)
              ) {
                fatalStatus = err.status;
              }
              hardErrorMsg =
                hardErrorMsg ||
                (err instanceof Error
                  ? formatCleanRunnerError(err.message)
                  : 'Recovery worker failed');
            }
          })
        );

        await persistChain;
        if (fatalStatus) break;
      }
    }

    if (accepted.length === 0 && !signal?.aborted) {
      await callbacks.onError?.(
        hardErrorMsg ||
          'All AI generation requests failed after retries. Please check Settings -> SubQ Savant speed.'
      );
      return [];
    }

    if (accepted.length > 0 && accepted.length < total && !signal?.aborted) {
      await callbacks.onPartialComplete?.(
        accepted.slice(0, total),
        Array.from(pendingSlots.values()),
        hardErrorMsg ||
          `${accepted.length}/${total} questions completed; tap Start (${accepted.length}Q Ready) or Retry Missing ${total - accepted.length}Q.`
      );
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
