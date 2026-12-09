export class PoolTaskError extends Error {
  status: number;
  retryable429: boolean;
  retryableTransient: boolean;

  constructor(
    message: string,
    status: number,
    opts?: { retryable429?: boolean; retryableTransient?: boolean }
  ) {
    super(message);
    this.status = status;
    this.retryable429 = Boolean(opts?.retryable429);
    this.retryableTransient = Boolean(opts?.retryableTransient);
  }
}

interface PoolTaskEntry<T> {
  taskId: string;
  jobId: string;
  attempt: number;
  readyAt: number;
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

interface PoolJobEntry {
  jobId: string;
  totalQuestions: number;
  isSmallJob: boolean;
  inFlight: number;
  cancelled: boolean;
  onStatusNotice?: (notice: string | null) => void;
  queue: PoolTaskEntry<unknown>[];
}

const BACKOFF_429_MS = [2500, 5000, 9000, 14000] as const;

/**
 * Shared Global Concurrency Pool (Max 6 Concurrent SubQ Batch Requests Globally):
 * - Leaves 4 of SubQ's 10 concurrent slots open for live Chat / PYQ requests.
 * - Fast-Lane Priority: when both a small test (<=10Q) and a large test (>10Q) run,
 *   reserves >= 2 slots for the large job and gives up to 4 fast-lane slots to small jobs.
 *   Solo jobs automatically scale to all 6 slots.
 * - AIMD Self-Healing on 429: drops global ceiling 6 -> 3 -> 2, backs off 2.5s/5s/9s/14s
 *   (up to 4 retries), surfaces a calm statusNotice, and ramps back +1 per 2 successes.
 */
export class GlobalSubqBatchPool {
  readonly baseMaxSlots: number;
  private allowedSlots: number;
  private globalInFlight = 0;
  private peakInFlight = 0;
  private successStreak = 0;
  private jobs = new Map<string, PoolJobEntry>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private waitTimer: ReturnType<typeof setTimeout> | null = null;
  private activeNotice: string | null = null;

  constructor(baseMaxSlots = 6) {
    this.baseMaxSlots = baseMaxSlots;
    this.allowedSlots = baseMaxSlots;
  }

  getStats() {
    return {
      allowedSlots: this.allowedSlots,
      globalInFlight: this.globalInFlight,
      peakInFlight: this.peakInFlight,
      activeNotice: this.activeNotice,
      jobCount: this.jobs.size,
    };
  }

  resetPeakStat(): void {
    this.peakInFlight = 0;
  }

  registerJob(params: {
    jobId: string;
    totalQuestions: number;
    onStatusNotice?: (notice: string | null) => void;
  }): void {
    const existing = this.jobs.get(params.jobId);
    if (existing) {
      existing.cancelled = false;
      existing.totalQuestions = params.totalQuestions;
      existing.isSmallJob = params.totalQuestions <= 10;
      existing.onStatusNotice = params.onStatusNotice;
      return;
    }
    this.jobs.set(params.jobId, {
      jobId: params.jobId,
      totalQuestions: params.totalQuestions,
      isSmallJob: params.totalQuestions <= 10,
      inFlight: 0,
      cancelled: false,
      onStatusNotice: params.onStatusNotice,
      queue: [],
    });
  }

  unregisterJob(jobId: string): void {
    const job = this.jobs.get(jobId);
    if (!job) return;
    job.cancelled = true;
    while (job.queue.length > 0) {
      const task = job.queue.shift();
      task?.reject(new Error('Cancelled by user'));
    }
    this.jobs.delete(jobId);
  }

  enqueue<T>(jobId: string, taskId: string, run: () => Promise<T>): Promise<T> {
    const job = this.jobs.get(jobId);
    if (!job || job.cancelled) {
      return Promise.reject(new Error('Job not active or cancelled'));
    }

    return new Promise<T>((resolve, reject) => {
      job.queue.push({
        taskId,
        jobId,
        attempt: 0,
        readyAt: Date.now(),
        run: run as () => Promise<unknown>,
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.pump();
    });
  }

  private broadcastNotice(notice: string | null): void {
    this.activeNotice = notice;
    this.jobs.forEach((job) => {
      if (!job.cancelled) {
        job.onStatusNotice?.(notice);
      }
    });
  }

  private pickNextReadyTask(now: number): {
    job: PoolJobEntry;
    task: PoolTaskEntry<unknown>;
  } | null {
    const readyLarge: Array<{ job: PoolJobEntry; idx: number }> = [];
    const readySmall: Array<{ job: PoolJobEntry; idx: number }> = [];
    let largeInFlightTotal = 0;

    this.jobs.forEach((job) => {
      if (job.cancelled) return;
      if (!job.isSmallJob) {
        largeInFlightTotal += job.inFlight;
      }
      const idx = job.queue.findIndex((t) => t.readyAt <= now);
      if (idx === -1) return;
      if (job.isSmallJob) readySmall.push({ job, idx });
      else readyLarge.push({ job, idx });
    });

    if (readyLarge.length === 0 && readySmall.length === 0) {
      return null;
    }

    // 1. Guarantee active large jobs (>10Q) keep at least 2 concurrent slots when cap permits
    const largeReserveTarget = this.allowedSlots >= 4 ? 2 : 1;
    if (readyLarge.length > 0 && largeInFlightTotal < largeReserveTarget) {
      // Pick the large job with lowest current inFlight
      readyLarge.sort((a, b) => a.job.inFlight - b.job.inFlight);
      const picked = readyLarge[0];
      const [task] = picked.job.queue.splice(picked.idx, 1);
      return { job: picked.job, task };
    }

    // 2. Prioritize Fast-Lane small jobs (<=10Q) whenever available
    if (readySmall.length > 0) {
      readySmall.sort(
        (a, b) => a.job.totalQuestions - b.job.totalQuestions || a.job.inFlight - b.job.inFlight
      );
      const picked = readySmall[0];
      const [task] = picked.job.queue.splice(picked.idx, 1);
      return { job: picked.job, task };
    }

    // 3. Otherwise scale large jobs to all remaining pool slots (up to 6)
    readyLarge.sort((a, b) => a.job.inFlight - b.job.inFlight);
    const picked = readyLarge[0];
    const [task] = picked.job.queue.splice(picked.idx, 1);
    return { job: picked.job, task };
  }

  private scheduleDelayedWakeup(now: number): void {
    if (this.waitTimer) {
      clearTimeout(this.waitTimer);
      this.waitTimer = null;
    }
    let nextReadyAt = Infinity;
    this.jobs.forEach((job) => {
      if (job.cancelled) return;
      for (const t of job.queue) {
        if (t.readyAt > now && t.readyAt < nextReadyAt) {
          nextReadyAt = t.readyAt;
        }
      }
    });
    if (Number.isFinite(nextReadyAt)) {
      const waitMs = Math.max(25, nextReadyAt - now + 10);
      this.waitTimer = setTimeout(() => {
        this.waitTimer = null;
        this.pump();
      }, waitMs);
    }
  }

  private pump(): void {
    const now = Date.now();
    while (this.globalInFlight < this.allowedSlots) {
      const picked = this.pickNextReadyTask(now);
      if (!picked) break;

      const { job, task } = picked;
      this.globalInFlight++;
      job.inFlight++;
      if (this.globalInFlight > this.peakInFlight) {
        this.peakInFlight = this.globalInFlight;
      }

      void (async () => {
        try {
          const result = await task.run();
          if (job.cancelled) {
            task.reject(new Error('Cancelled by user'));
            return;
          }
          // AIMD additive increase: +1 slot every 2 clean successes up to 6
          this.successStreak++;
          if (this.successStreak >= 2) {
            if (this.allowedSlots < this.baseMaxSlots) {
              this.allowedSlots = Math.min(
                this.baseMaxSlots,
                this.allowedSlots + 1
              );
            }
            this.successStreak = 0;
            if (this.allowedSlots >= this.baseMaxSlots && this.activeNotice) {
              this.broadcastNotice(null);
            }
          }
          task.resolve(result);
        } catch (err) {
          if (job.cancelled) {
            task.reject(new Error('Cancelled by user'));
            return;
          }

          if (err instanceof PoolTaskError && err.retryable429 && task.attempt < 4) {
            // AIMD multiplicative decrease: 6 -> 3 -> 2 on 429 without failing job
            this.successStreak = 0;
            this.allowedSlots =
              this.allowedSlots >= 4 ? 3 : 2;
            const baseWait = BACKOFF_429_MS[task.attempt] ?? 14000;
            const jitter = Math.floor(Math.random() * 450);
            task.attempt++;
            task.readyAt = Date.now() + baseWait + jitter;
            this.broadcastNotice('SubQ busy — auto-retrying...');
            job.queue.push(task);
          } else if (
            err instanceof PoolTaskError &&
            err.retryableTransient &&
            task.attempt < 1
          ) {
            task.attempt++;
            task.readyAt = Date.now() + 1800 + Math.floor(Math.random() * 350);
            job.queue.push(task);
          } else {
            task.reject(err);
          }
        } finally {
          this.globalInFlight = Math.max(0, this.globalInFlight - 1);
          job.inFlight = Math.max(0, job.inFlight - 1);
          this.pump();
        }
      })();
    }

    this.scheduleDelayedWakeup(Date.now());
  }

  clearAll(): void {
    if (this.waitTimer) {
      clearTimeout(this.waitTimer);
      this.waitTimer = null;
    }
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
    Array.from(this.jobs.keys()).forEach((id) => this.unregisterJob(id));
    this.allowedSlots = this.baseMaxSlots;
    this.successStreak = 0;
    this.activeNotice = null;
  }
}

export const sharedBatchPool = new GlobalSubqBatchPool(6);
