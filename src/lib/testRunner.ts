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
 * Exact-Count Dynamic Parallel Test Runner (SubQ Server API):
 * - If total <= 5 (e.g., 1, 2, 3), executes 1 single fast request for that exact count.
 * - If total > 5 (e.g., 12 -> [5, 5, 2]), splits into chunks <= 5 with maxConcurrency = 3.
 * - Opens CBT Exam Window immediately when Batch 0 arrives.
 */
export async function runParallelTestGeneration(params: {
  testConfig: TestConfig;
  signal?: AbortSignal;
  callbacks: ParallelRunCallbacks;
}): Promise<Question[]> {
  const { testConfig, signal, callbacks } = params;
  const total = Math.min(65, Math.max(1, testConfig.questionCount));
  const maxBatch = 5;

  const sizes: number[] = [];
  for (let left = total; left > 0; left -= maxBatch) {
    sizes.push(Math.min(maxBatch, left));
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
        selectedTopics: testConfig.selectedTopics,
        customTopic: testConfig.customTopic,
        difficulty: testConfig.difficulty,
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
    return data.questions.slice(0, count);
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
  return batchStore.flatMap((b) => b || []).slice(0, total);
}
