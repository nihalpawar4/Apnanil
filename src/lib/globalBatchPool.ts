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
 * Shared Global Concurrency Pool (Smooth Cap = 3 Concurrent Batch Requests + 200ms Stagger):
 * - Prevents SubQ flooding when heavy Programming/DS chunks launch together.
 * - Launches Q1 worker immediately, then staggers subsequent launches by >= 200ms.
 * - Keeps Fast-Lane priority when small (<=10Q) and large (>10Q) jobs overlap.
 * - AIMD self-healing on HTTP 429 (3 -> 2 -> 1 backoff 2.5s/5s/9s/14s -> ramp back to 3).
 * - Transient non-429 failures bubble straight back so testRunner can perform
 *   Smart Auto-Split Fallback (2Q -> two solo 1Q retries) instead of blind heavy retries.
 */
export class GlobalSubqBatchPool {
  readonly baseMaxSlots: number;
  private allowedSlots: number;
  private globalInFlight = 0;
  private peakInFlight = 0;
  private successStreak = 0;
  private lastDispatchAt = 0;
  private readonly staggerMs: number;
  private jobs = new Map<string, PoolJobEntry>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private waitTimer: ReturnType<typeof setTimeout> | null = null;
  private activeNotice: string | null = null;

  constructor(baseMaxSlots = 3, staggerMs = 200) {
    this.baseMaxSlots = baseMaxSlots;
    this.allowedSlots = baseMaxSlots;
    this.staggerMs = staggerMs;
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

    // 1. Guarantee active large jobs (>10Q) keep at least 1 concurrent slot when <=3 cap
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

  private scheduleDelayedWakeup(now: number, forceAtMs?: number): void {
    if (this.waitTimer) {
      clearTimeout(this.waitTimer);
      this.waitTimer = null;
    }
    let nextReadyAt = forceAtMs && forceAtMs > now ? forceAtMs : Infinity;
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
    let staggerWakeAt: number | undefined;

    while (this.globalInFlight < this.allowedSlots) {
      const checkNow = Date.now();
      const sinceLast = this.lastDispatchAt > 0 ? checkNow - this.lastDispatchAt : this.staggerMs;
      if (sinceLast < this.staggerMs) {
        staggerWakeAt = this.lastDispatchAt + this.staggerMs;
        break;
      }

      const picked = this.pickNextReadyTask(checkNow);
      if (!picked) break;

      this.lastDispatchAt = checkNow;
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
          // AIMD additive increase: +1 slot every 2 clean successes up to baseMaxSlots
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
            // AIMD multiplicative decrease: 3 -> 2 -> 1 on 429 without failing job
            this.successStreak = 0;
            this.allowedSlots = this.allowedSlots >= 3 ? 2 : 1;
            const baseWait = BACKOFF_429_MS[task.attempt] ?? 14000;
            const jitter = Math.floor(Math.random() * 450);
            task.attempt++;
            task.readyAt = Date.now() + baseWait + jitter;
            this.broadcastNotice('SubQ busy — auto-retrying...');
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

    this.scheduleDelayedWakeup(now, staggerWakeAt);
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

export const sharedBatchPool = new GlobalSubqBatchPool(3, 200);
