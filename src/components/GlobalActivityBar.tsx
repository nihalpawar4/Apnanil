'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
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
  subtitle?: string;
  percent?: number;
  primaryActionLabel?: string;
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
      // Avoid duplicating test generation bar on Tests tab (TestsView shows detailed wave cards)
      if (activeTab === 'tests' && job.type === 'test_generation' && !reviewTestId) {
        continue;
      }
      // On AI tab actively viewing this thread, streaming UI is right in front of user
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

      const title =
        job.type === 'ai_chat'
          ? 'ApnaNil AI writing reply...'
          : job.completedCount === 0 && job.statusNotice
            ? job.statusNotice
            : job.statusNotice
              ? `${job.title} · ${job.statusNotice}`
              : job.title;

      out.push({
        id: `bg_${job.id}`,
        source: 'bg_job',
        status: 'running',
        title,
        subtitle:
          job.type === 'ai_chat'
            ? undefined
            : job.completedCount === 0
              ? `0/${job.totalCount}`
              : `${job.completedCount}/${job.totalCount} ready · ${job.progressPercent}%`,
        percent: job.type === 'ai_chat' ? undefined : job.progressPercent,
        primaryActionLabel: canStartNow ? 'Start Now' : undefined,
        onPrimaryAction: canStartNow
          ? () => {
              acknowledgeBgJob(job.id);
              openGeneratedTestNow(String(job.resultId));
            }
          : undefined,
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
            : job.title.toLowerCase().includes('ready')
              ? job.title
              : `${job.title} Ready`;
      out.push({
        id: `bg_${job.id}`,
        source: 'bg_job',
        status: 'completed',
        title: label,
        primaryActionLabel: job.type === 'test_generation' ? 'Start' : 'Open',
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
          ? `${job.completedCount}/${job.totalCount} ready (tap Start or Retry)`
          : humanizeActivityError(job.error || `${job.title} failed`),
        primaryActionLabel: isPartial
          ? `Start (${job.completedCount}Q)`
          : job.type === 'test_generation'
            ? 'Retry'
            : undefined,
        onPrimaryAction: isPartial
          ? () => {
              acknowledgeBgJob(job.id);
              openGeneratedTestNow(String(job.resultId));
            }
          : job.type === 'test_generation'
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

    // 4. Local UI Tool Activities (Double-Check Key, Trace Code, What-If, Twist PYQ, Why Options Fail, Solve PYQ)
    for (const act of activities) {
      out.push({
        id: `act_${act.id}`,
        source: 'activity',
        status: act.status,
        title:
          act.status === 'error'
            ? act.errorMsg || `${act.title} failed`
            : act.title,
        subtitle: act.status === 'running' ? act.progressText : undefined,
        primaryActionLabel:
          act.status === 'completed' && act.onOpen
            ? 'Open'
            : act.status === 'error' && act.onRetry
              ? 'Retry'
              : undefined,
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

  const renderPillStyle = (status: UnifiedBarItem['status']) => {
    if (status === 'completed') {
      return 'bg-emerald-50/95 text-emerald-900 border-emerald-200 dark:bg-emerald-950/90 dark:text-emerald-200 dark:border-emerald-500/30';
    }
    if (status === 'error') {
      return 'bg-rose-50/95 text-rose-900 border-rose-200 dark:bg-rose-950/90 dark:text-rose-200 dark:border-rose-500/30';
    }
    return 'bg-white/95 text-[#0E0E12] border-[#EAEBF4] dark:bg-[#14141E]/95 dark:text-[#F4F5FA] dark:border-white/10';
  };

  return (
    <div className="sticky top-[max(0.45rem,env(safe-area-inset-top))] z-40 mb-2.5 w-full">
      <div
        className={`ui-sheet-panel rounded-full border backdrop-blur-xl shadow-sm px-3 py-1.5 flex items-center justify-between gap-2 min-w-0 ${renderPillStyle(
          primary.status
        )}`}
      >
        <button
          type="button"
          onClick={primary.onTapBody || primary.onPrimaryAction}
          disabled={!primary.onTapBody && !primary.onPrimaryAction}
          className="flex items-center gap-2 min-w-0 flex-1 text-left py-0.5 disabled:cursor-default"
        >
          {primary.status === 'running' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3A42F8] dark:text-indigo-400 shrink-0" />
          ) : primary.status === 'completed' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          )}

          <span className="text-[12px] font-bold truncate">
            {primary.title}
            {primary.subtitle ? ` · ${primary.subtitle}` : ''}
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {primary.primaryActionLabel && primary.onPrimaryAction && (
            <button
              type="button"
              onClick={primary.onPrimaryAction}
              className={`h-7 px-2.5 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 whitespace-nowrap ui-press ${
                primary.status === 'error'
                  ? 'bg-rose-600 text-white dark:bg-rose-500'
                  : primary.status === 'completed'
                    ? 'bg-emerald-700 text-white dark:bg-emerald-400 dark:text-emerald-950'
                    : 'bg-[#0B0B0F] text-white dark:bg-[#F4F5FA] dark:text-[#08080C]'
              }`}
            >
              {primary.status === 'error' && (
                <RefreshCw className="w-3 h-3 shrink-0" />
              )}
              <span>{primary.primaryActionLabel}</span>
              {primary.status !== 'error' && (
                <ArrowRight className="w-3 h-3 shrink-0" />
              )}
            </button>
          )}

          {extraCount > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              aria-label={`Show ${extraCount} more activities`}
              aria-expanded={expanded}
              className="h-7 px-2 rounded-full bg-black/[0.06] dark:bg-white/[0.1] text-[11px] font-extrabold inline-flex items-center gap-0.5 tabular-nums ui-press"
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
              className="w-7 h-7 rounded-full bg-black/[0.05] dark:bg-white/[0.1] hover:bg-black/[0.1] dark:hover:bg-white/[0.18] flex items-center justify-center shrink-0 ui-press"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Expandable +N Queue List */}
      {expanded && extraCount > 0 && (
        <div className="ui-sheet-panel mt-1.5 rounded-[20px] bg-white/95 dark:bg-[#14141E]/95 border border-[#EAEBF4] dark:border-white/10 backdrop-blur-xl shadow-lg p-2 space-y-1.5">
          {barItems.slice(1).map((item) => (
            <div
              key={item.id}
              className={`rounded-2xl border px-3 py-2 flex items-center justify-between gap-2 ${renderPillStyle(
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
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3A42F8] dark:text-indigo-400 shrink-0" />
                ) : item.status === 'completed' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                )}
                <span className="text-[11.5px] font-bold truncate">
                  {item.title}
                  {item.subtitle ? ` · ${item.subtitle}` : ''}
                </span>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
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
  );
};
