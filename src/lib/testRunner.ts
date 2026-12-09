import { Question, TestConfig } from '@/types';

export interface ParallelRunCallbacks {
  onBatchReady: (
    questionsSoFar: Question[],
    completedBatches: number,
    totalBatches: number,
    latestBatch: Question[]
  ) => void;
  onError?: (msg: string) => void;
}

/**
 * Parallel Batch Test Runner (SubQ Server API):
 * - Splits into <= 5 questions per LLM request.
 * - Executes Batch 0 immediately (~2–4s) so the GATE CBT Exam Window opens instantly.
 * - Runs remaining batches concurrently (maxConcurrency = 3).
 */
export async function runParallelTestGeneration(params: {
  testConfig: TestConfig;
  signal?: AbortSignal;
  callbacks: ParallelRunCallbacks;
}): Promise<Question[]> {
  const { testConfig, signal, callbacks } = params;
  const total = testConfig.questionCount;
  const batchSize = 5;

  const sizes: number[] = [];
  for (let left = total; left > 0; left -= batchSize) {
    sizes.push(Math.min(batchSize, left));
  }

  const totalBatches = sizes.length;
  const batchStore: Array<Question[] | undefined> = new Array(totalBatches);
  let completed = 0;

  const fetchBatch = async (batchIdx: number, count: number): Promise<Question[]> => {
    const res = await fetch('/api/ai/generate-test', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: testConfig.mode,
        subject: testConfig.subject,
        topic: testConfig.topic,
        mix: testConfig.questionMix,
        batchIndex: batchIdx,
        batchSize: count,
      }),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as { questions?: Question[] };
    if (!Array.isArray(data.questions) || data.questions.length === 0) {
      throw new Error('Empty batch returned');
    }
    return data.questions;
  };

  try {
    const first = await fetchBatch(0, sizes[0]);
    if (signal?.aborted) return [];
    batchStore[0] = first;
    completed = 1;
    callbacks.onBatchReady([...first], completed, totalBatches, first);
  } catch (err) {
    if (signal?.aborted) return [];
    callbacks.onError?.(
      err instanceof Error ? err.message : 'Unable to generate first batch'
    );
    return [];
  }

  const queue = sizes.map((_, idx) => idx).slice(1);
  const workerCount = Math.min(3, queue.length);

  const worker = async () => {
    while (queue.length > 0 && !signal?.aborted) {
      const idx = queue.shift();
      if (idx === undefined) break;
      try {
        const batch = await fetchBatch(idx, sizes[idx]);
        if (signal?.aborted) break;
        batchStore[idx] = batch;
        completed++;
        const merged = batchStore.flatMap((b) => b || []);
        callbacks.onBatchReady(merged, completed, totalBatches, batch);
      } catch {
        completed++;
        const merged = batchStore.flatMap((b) => b || []);
        callbacks.onBatchReady(merged, completed, totalBatches, []);
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return batchStore.flatMap((b) => b || []);
}
