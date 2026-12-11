'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { AppTab, BackgroundJob } from '@/types';
import { useBackgroundJobs } from '@/context/BackgroundJobsContext';
import {
  humanizeActivityError,
  useActivityTracker,
} from '@/context/ActivityTrackerContext';
import { useToast } from '@/context/ToastContext';

interface GlobalActivityBarProps {
  activeTab: AppTab;
  reviewTestId: string | null;
  examTestId: string | null;
  onNavigateTab: (
    tab: AppTab,
    opts?: { testsSubTab?: 'create' | 'in_progress' | 'past' }
  ) => void;
  onOpenReview: (testId: string) => void;
}

interface UnifiedBarItem {
  id: string;
  source: 'bg_job' | 'activity';
  status: 'error' | 'completed' | 'running';
  title: string;
  progressBadge?: string;
  primaryActionLabel?: string;
  isErrorAction?: boolean;
  onPrimaryAction?: () => void;
  onTapBody?: () => void;
  onDismiss?: () => void;
  onCancel?: () => void;
  updatedAt: number;
}

function triggerHaptic(pattern: number | number[]) {
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore unsupported environments
  }
}

export const GlobalActivityBar: React.FC<GlobalActivityBarProps> = ({
  activeTab,
  reviewTestId,
  examTestId,
  onNavigateTab,
  onOpenReview,
}) => {
  const {
    jobs,
    readyToast,
    activeThreadId,
    dismissReadyToast,
    openGeneratedTestNow,
    cancelJob,
    dismissJob,
    retryTestJob,
    selectThread,
  } = useBackgroundJobs();
  const { activities, dismissActivity } = useActivityTracker();
  const { showToast } = useToast();

  const [mounted, setMounted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [acknowledgedBgIds, setAcknowledgedBgIds] = useState<Set<string>>(
    () => new Set()
  );
  const [newlyCompletedJobs, setNewlyCompletedJobs] = useState<
    Record<string, BackgroundJob>
  >({});
  const [newlyFailedJobs, setNewlyFailedJobs] = useState<
    Record<string, BackgroundJob>
  >({});

  const initializedRef = useRef(false);
  const prevStatusRef = useRef<Map<string, BackgroundJob['status']>>(new Map());

  useEffect(() => {
    setMounted(true);
  }, []);

  // Observe BackgroundJobs transitions so completed/failed states NEVER vanish silently
  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      const initMap = new Map<string, BackgroundJob['status']>();
      for (const j of jobs) {
        initMap.set(j.id, j.status);
      }
      prevStatusRef.current = initMap;
      return;
    }

    const nextMap = new Map<string, BackgroundJob['status']>();
    const toComplete: BackgroundJob[] = [];
    const toFail: BackgroundJob[] = [];

    for (const j of jobs) {
      const prevStatus = prevStatusRef.current.get(j.id);
      nextMap.set(j.id, j.status);

      if (prevStatus && prevStatus !== 'completed' && j.status === 'completed') {
        toComplete.push(j);
      } else if (prevStatus !== 'failed' && j.status === 'failed') {
        toFail.push(j);
      }
    }

    prevStatusRef.current = nextMap;

    if (toComplete.length > 0) {
      triggerHaptic([12, 40, 12]);
      setNewlyCompletedJobs((prev) => {
        const copy = { ...prev };
        for (const j of toComplete) copy[j.id] = j;
        return copy;
      });
    }

    if (toFail.length > 0) {
      setNewlyFailedJobs((prev) => {
        const copy = { ...prev };
        for (const j of toFail) copy[j.id] = j;
        return copy;
      });
    }
  }, [jobs]);

  // Also ensure readyToast promotes into sticky completed list cleanly
  useEffect(() => {
    if (!readyToast) return;
    const match = jobs.find((j) => j.id === readyToast.jobId);
    const jobObj: BackgroundJob = match || {
      id: readyToast.jobId,
      type: readyToast.type,
      title: readyToast.title,
      status: 'completed',
      completedCount: 1,
      totalCount: 1,
      progressPercent: 100,
      resultId: readyToast.resultId,
      targetTab: readyToast.targetTab,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setNewlyCompletedJobs((prev) => {
      if (prev[jobObj.id]) return prev;
      return { ...prev, [jobObj.id]: jobObj };
    });
  }, [readyToast, jobs]);

  // Auto-clear completed items once the user navigates directly into that opened item
  useEffect(() => {
    const ackIds: string[] = [];
    Object.values(newlyCompletedJobs).forEach((j) => {
      if (j.resultId && reviewTestId === j.resultId) ackIds.push(j.id);
      else if (j.resultId && examTestId === j.resultId) ackIds.push(j.id);
      else if (
        j.type === 'ai_chat' &&
        activeTab === 'ai' &&
        j.resultId &&
        activeThreadId === j.resultId
      ) {
        ackIds.push(j.id);
      }
    });
    if (ackIds.length > 0) {
      setAcknowledgedBgIds((prev) => {
        const next = new Set(prev);
        let changed = false;
        for (const id of ackIds) {
          if (!next.has(id)) {
            next.add(id);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
  }, [newlyCompletedJobs, reviewTestId, examTestId, activeTab, activeThreadId]);

  const acknowledgeBgJob = (jobId: string) => {
    setAcknowledgedBgIds((prev) => new Set(prev).add(jobId));
    setNewlyCompletedJobs((prev) => {
      if (!prev[jobId]) return prev;
      const copy = { ...prev };
      delete copy[jobId];
      return copy;
    });
    setNewlyFailedJobs((prev) => {
      if (!prev[jobId]) return prev;
      const copy = { ...prev };
      delete copy[jobId];
      return copy;
    });
    if (readyToast?.jobId === jobId) {
      dismissReadyToast();
    }
  };

  const openBgJob = (job: BackgroundJob) => {
    acknowledgeBgJob(job.id);
    if (job.type === 'pyq_evaluation' && job.resultId) {
      onOpenReview(job.resultId);
    } else if (job.type === 'test_generation' && job.resultId) {
      openGeneratedTestNow(String(job.resultId));
    } else if (job.type === 'ai_chat' && job.resultId) {
      void selectThread(job.resultId);
      onNavigateTab('ai');
    } else {
      onNavigateTab(job.targetTab || 'tests');
    }
  };

  const barItems = useMemo<UnifiedBarItem[]>(() => {
    const out: UnifiedBarItem[] = [];
    const seenIds = new Set<string>();

    // 1. BackgroundJobs running items
    for (const job of jobs) {
      if (job.status !== 'running') continue;
      if (activeTab === 'tests' && job.type === 'test_generation' && !reviewTestId) {
        continue;
      }
      if (
        activeTab === 'ai' &&
        job.type === 'ai_chat' &&
        !reviewTestId &&
        (!job.resultId || job.resultId === activeThreadId)
      ) {
        continue;
      }

      const canStartNow =
        job.type === 'test_generation' &&
        Boolean(job.resultId) &&
        job.completedCount >= 1;

      const isFinishing = Boolean(job.statusNotice?.startsWith('Finishing'));
      const cleanName = job.title.replace(/^Creating\s+/i, '').trim();
      const title =
        job.type === 'ai_chat'
          ? 'ApnaNil AI replying...'
          : isFinishing
            ? `Finishing ${cleanName}`
            : job.completedCount === 0 && job.statusNotice
              ? job.statusNotice
              : job.title;

      out.push({
        id: `bg_${job.id}`,
        source: 'bg_job',
        status: 'running',
        title,
        progressBadge:
          job.type === 'ai_chat'
            ? undefined
            : `${job.completedCount}/${job.totalCount}`,
        onTapBody: () => {
          if (job.type === 'ai_chat' && job.resultId) {
            void selectThread(job.resultId);
            onNavigateTab('ai');
          } else if (job.type === 'pyq_evaluation' && job.resultId) {
            onOpenReview(job.resultId);
          } else if (canStartNow) {
            openGeneratedTestNow(String(job.resultId));
          } else {
            onNavigateTab('tests', { testsSubTab: 'create' });
          }
        },
        onCancel:
          job.type === 'test_generation'
            ? () => {
                void cancelJob(job.id);
                showToast('Generation cancelled', 'info');
              }
            : undefined,
        updatedAt: Date.parse(job.updatedAt) || Date.now(),
      });
      seenIds.add(job.id);
    }

    // 2. Sticky Completed BackgroundJobs
    for (const job of Object.values(newlyCompletedJobs)) {
      if (acknowledgedBgIds.has(job.id) || seenIds.has(job.id)) continue;
      seenIds.add(job.id);
      const label =
        job.type === 'ai_chat'
          ? 'AI Reply Ready'
          : job.type === 'pyq_evaluation'
            ? 'PYQ Result Checked'
            : job.type === 'test_generation'
              ? `${job.totalCount}Q Test Ready`
              : job.title.toLowerCase().includes('ready')
                ? job.title
                : `${job.title} Ready`;
      out.push({
        id: `bg_${job.id}`,
        source: 'bg_job',
        status: 'completed',
        title: label,
        primaryActionLabel: 'Open',
        onPrimaryAction: () => openBgJob(job),
        onTapBody: () => openBgJob(job),
        onDismiss: () => acknowledgeBgJob(job.id),
        updatedAt: Date.parse(job.updatedAt) || Date.now(),
      });
    }

    // 3. Failed BackgroundJobs (hide test_generation on Tests tab where detailed retry card exists)
    for (const job of Object.values(newlyFailedJobs)) {
      if (acknowledgedBgIds.has(job.id) || seenIds.has(job.id)) continue;
      if (activeTab === 'tests' && job.type === 'test_generation' && !reviewTestId) {
        continue;
      }
      seenIds.add(job.id);
      const isPartial =
        job.type === 'test_generation' &&
        job.completedCount > 0 &&
        Boolean(job.resultId);
      out.push({
        id: `bg_${job.id}`,
        source: 'bg_job',
        status: 'error',
        title: isPartial
          ? `${job.completedCount}/${job.totalCount} ready`
          : humanizeActivityError(job.error || `${job.title} failed`),
        primaryActionLabel:
          job.type === 'test_generation' ? 'Retry' : undefined,
        isErrorAction: true,
        onPrimaryAction:
          job.type === 'test_generation'
            ? () => {
                acknowledgeBgJob(job.id);
                void retryTestJob(job);
              }
            : undefined,
        onTapBody: isPartial
          ? () => {
              acknowledgeBgJob(job.id);
              openGeneratedTestNow(String(job.resultId));
            }
          : undefined,
        onDismiss: () => {
          acknowledgeBgJob(job.id);
          void dismissJob(job.id);
        },
        updatedAt: Date.parse(job.updatedAt) || Date.now(),
      });
    }

    // 4. Local UI Tool Activities (Scheduled Tasks, Trace Code, Twist PYQ, etc.)
    for (const act of activities) {
      out.push({
        id: `act_${act.id}`,
        source: 'activity',
        status: act.status,
        title:
          act.status === 'error'
            ? act.errorMsg || `${act.title} failed`
            : act.title,
        progressBadge:
          act.status === 'running' &&
          act.progressText &&
          act.progressText !== 'Running'
            ? act.progressText
            : undefined,
        primaryActionLabel:
          act.status === 'completed' && act.onOpen
            ? 'Open'
            : act.status === 'error' && act.onRetry
              ? 'Retry'
              : undefined,
        isErrorAction: act.status === 'error',
        onPrimaryAction: () => {
          if (act.status === 'completed' && act.onOpen) {
            act.onOpen();
            dismissActivity(act.id);
          } else if (act.status === 'error' && act.onRetry) {
            dismissActivity(act.id);
            act.onRetry();
          }
        },
        onTapBody:
          act.status === 'completed' && act.onOpen
            ? () => {
                act.onOpen?.();
                dismissActivity(act.id);
              }
            : undefined,
        onCancel:
          act.status === 'running' && act.onCancel
            ? () => {
                act.onCancel?.();
                dismissActivity(act.id);
              }
            : undefined,
        onDismiss:
          act.status !== 'running' ? () => dismissActivity(act.id) : undefined,
        updatedAt: act.updatedAt,
      });
    }

    const rank: Record<UnifiedBarItem['status'], number> = {
      error: 0,
      completed: 1,
      running: 2,
    };

    return out.sort((a, b) => {
      if (rank[a.status] !== rank[b.status]) {
        return rank[a.status] - rank[b.status];
      }
      return b.updatedAt - a.updatedAt;
    });
  }, [
    jobs,
    activities,
    newlyCompletedJobs,
    newlyFailedJobs,
    acknowledgedBgIds,
    activeTab,
    reviewTestId,
    activeThreadId,
  ]);

  if (barItems.length === 0) return null;

  const primary = barItems[0];
  const extraCount = barItems.length - 1;

  const renderIslandStyle = (status: UnifiedBarItem['status']) => {
    if (status === 'completed') {
      return 'bg-white/95 text-[#0E0E12] border-emerald-500/25 dark:bg-[#1C1C1E]/95 dark:text-[#F5F5F7] dark:border-emerald-400/25';
    }
    if (status === 'error') {
      return 'bg-white/95 text-[#0E0E12] border-black/[0.08] dark:bg-[#1C1C1E]/95 dark:text-[#F5F5F7] dark:border-white/[0.12]';
    }
    return 'bg-white/95 text-[#0E0E12] border-[#EAEBF4] dark:bg-[#1C1C1E]/95 dark:text-[#F5F5F7] dark:border-white/[0.12]';
  };

  const pillNode = (
    <div className="fixed inset-x-0 top-[max(0.5rem,env(safe-area-inset-top))] z-[80] flex justify-center px-3 pointer-events-none">
      <div className="pointer-events-auto w-fit max-w-[min(390px,calc(100vw-24px))] mx-auto flex flex-col items-center">
        <div
          className={`ui-sheet-panel rounded-full border backdrop-blur-xl shadow-floating px-3.5 py-2 flex items-center gap-2 min-w-0 max-w-full transition-colors ${renderIslandStyle(
            primary.status
          )}`}
        >
          <button
            type="button"
            onClick={primary.onTapBody || primary.onPrimaryAction}
            disabled={!primary.onTapBody && !primary.onPrimaryAction}
            className="flex items-center gap-2 min-w-0 text-left disabled:cursor-default"
          >
            {primary.status === 'running' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB] dark:text-[#2997FF] shrink-0" />
            ) : primary.status === 'completed' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <span
                className="w-2 h-2 rounded-full bg-rose-500 shrink-0"
                aria-hidden="true"
              />
            )}

            <span className="text-[12.5px] font-semibold truncate max-w-[200px]">
              {primary.title}
            </span>
          </button>

          {primary.progressBadge && (
            <span className="px-2 py-0.5 rounded-full bg-black/[0.06] dark:bg-white/[0.12] text-[11px] font-bold tabular-nums shrink-0">
              {primary.progressBadge}
            </span>
          )}

          {primary.primaryActionLabel && primary.onPrimaryAction && (
            <button
              type="button"
              onClick={primary.onPrimaryAction}
              className={`h-6 px-2.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 ui-press ${
                primary.status === 'completed'
                  ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-[#000000]'
                  : primary.status === 'error'
                    ? 'bg-[#0E0E12] text-white dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                    : 'bg-[#0E0E12] text-white dark:bg-[#F5F5F7] dark:text-[#000000]'
              }`}
            >
              {primary.isErrorAction && (
                <RefreshCw className="w-2.5 h-2.5 shrink-0" />
              )}
              <span>{primary.primaryActionLabel}</span>
            </button>
          )}

          {extraCount > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              aria-label={`Show ${extraCount} more activities`}
              aria-expanded={expanded}
              className="h-6 px-2 rounded-full bg-black/[0.06] dark:bg-white/[0.12] text-[10.5px] font-bold inline-flex items-center gap-0.5 tabular-nums shrink-0 ui-press"
            >
              +{extraCount}
              {expanded ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </button>
          )}

          {(primary.onCancel || primary.onDismiss) && (
            <button
              type="button"
              onClick={primary.onCancel || primary.onDismiss}
              aria-label={primary.onCancel ? 'Cancel task' : 'Dismiss status'}
              className="w-6 h-6 rounded-full bg-black/[0.05] dark:bg-white/[0.1] hover:bg-black/[0.1] dark:hover:bg-white/[0.18] flex items-center justify-center shrink-0 ui-press"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Expandable +N Queue List */}
        {expanded && extraCount > 0 && (
          <div className="ui-sheet-panel mt-2 w-[min(350px,calc(100vw-24px))] rounded-[20px] bg-white/95 dark:bg-[#1C1C1E]/95 border border-[#EAEBF4] dark:border-white/[0.12] backdrop-blur-xl shadow-floating p-2 space-y-1.5">
            {barItems.slice(1).map((item) => (
              <div
                key={item.id}
                className={`rounded-2xl border px-3 py-2 flex items-center justify-between gap-2 ${renderIslandStyle(
                  item.status
                )}`}
              >
                <button
                  type="button"
                  onClick={item.onTapBody || item.onPrimaryAction}
                  disabled={!item.onTapBody && !item.onPrimaryAction}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left"
                >
                  {item.status === 'running' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB] dark:text-[#2997FF] shrink-0" />
                  ) : item.status === 'completed' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <span
                      className="w-2 h-2 rounded-full bg-rose-500 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span className="text-[12px] font-semibold truncate">
                    {item.title}
                  </span>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {item.progressBadge && (
                    <span className="px-1.5 py-0.5 rounded-full bg-black/[0.06] dark:bg-white/[0.12] text-[10.5px] font-bold tabular-nums">
                      {item.progressBadge}
                    </span>
                  )}
                  {item.primaryActionLabel && item.onPrimaryAction && (
                    <button
                      type="button"
                      onClick={item.onPrimaryAction}
                      className="h-6 px-2 rounded-full bg-black/[0.08] dark:bg-white/[0.15] text-[10.5px] font-bold ui-press"
                    >
                      {item.primaryActionLabel}
                    </button>
                  )}
                  {(item.onCancel || item.onDismiss) && (
                    <button
                      type="button"
                      onClick={item.onCancel || item.onDismiss}
                      aria-label="Close item"
                      className="w-6 h-6 rounded-full bg-black/[0.05] dark:bg-white/[0.1] flex items-center justify-center ui-press"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="h-[44px] shrink-0" aria-hidden="true" />
      {mounted && typeof document !== 'undefined'
        ? createPortal(pillNode, document.body)
        : null}
    </>
  );
};
