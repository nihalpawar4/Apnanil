'use client';

import React, { createContext, useCallback, useContext, useRef, useState } from 'react';

export type TrackedActivityStatus = 'running' | 'completed' | 'error';

export type TrackedActivityKind =
  | 'verify_key'
  | 'trace_code'
  | 'what_if'
  | 'twist_pyq'
  | 'why_fail'
  | 'solve_pyq'
  | 'ai_chat'
  | 'custom';

export interface TrackedActivity {
  id: string;
  kind: TrackedActivityKind;
  title: string;
  completedTitle?: string;
  status: TrackedActivityStatus;
  progressText?: string;
  errorMsg?: string;
  onOpen?: () => void;
  onRetry?: () => void;
  onCancel?: () => void;
  updatedAt: number;
}

interface StartActivityInput {
  id?: string;
  kind: TrackedActivityKind;
  title: string;
  progressText?: string;
  onOpen?: () => void;
  onRetry?: () => void;
  onCancel?: () => void;
}

interface ActivityTrackerContextValue {
  activities: TrackedActivity[];
  startActivity: (input: StartActivityInput) => string;
  updateActivity: (id: string, patch: Partial<TrackedActivity>) => void;
  completeActivity: (
    id: string,
    opts?: { title?: string; onOpen?: () => void }
  ) => void;
  failActivity: (
    id: string,
    errorMsg: string,
    opts?: { title?: string; onRetry?: () => void }
  ) => void;
  dismissActivity: (id: string) => void;
  dismissByKind: (kind: TrackedActivityKind) => void;
}

const ActivityTrackerContext = createContext<
  ActivityTrackerContextValue | undefined
>(undefined);

export function humanizeActivityError(raw: string): string {
  const clean = String(raw || '')
    .replace(/[{}"[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'Task failed — tap Retry';
  if (/429|concurrent|busy|limit/i.test(clean)) return 'SubQ busy — tap Retry';
  if (/timeout|timed out|504/i.test(clean)) return 'Request timed out — tap Retry';
  if (/401|auth|token/i.test(clean)) return 'Session refreshing — tap Retry';
  return clean.length > 56 ? `${clean.slice(0, 53)}...` : clean;
}

export const ActivityTrackerProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const [activities, setActivities] = useState<TrackedActivity[]>([]);
  const seqRef = useRef(0);

  const triggerHaptic = (pattern: number | number[]) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(pattern);
      }
    } catch {
      // ignore unsupported environments
    }
  };

  const startActivity = useCallback((input: StartActivityInput): string => {
    const id = input.id || `act_${Date.now()}_${++seqRef.current}`;
    const entry: TrackedActivity = {
      id,
      kind: input.kind,
      title: input.title,
      progressText: input.progressText,
      status: 'running',
      onOpen: input.onOpen,
      onRetry: input.onRetry,
      onCancel: input.onCancel,
      updatedAt: Date.now(),
    };
    setActivities((prev) => [
      entry,
      ...prev.filter((item) => item.id !== id),
    ]);
    return id;
  }, []);

  const updateActivity = useCallback(
    (id: string, patch: Partial<TrackedActivity>) => {
      setActivities((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, ...patch, updatedAt: Date.now() } : item
        )
      );
    },
    []
  );

  const completeActivity = useCallback(
    (id: string, opts?: { title?: string; onOpen?: () => void }) => {
      triggerHaptic([12, 40, 12]);
      setActivities((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                status: 'completed',
                title: opts?.title || item.completedTitle || item.title,
                onOpen: opts?.onOpen ?? item.onOpen,
                errorMsg: undefined,
                updatedAt: Date.now(),
              }
            : item
        )
      );
    },
    []
  );

  const failActivity = useCallback(
    (
      id: string,
      errorMsg: string,
      opts?: { title?: string; onRetry?: () => void }
    ) => {
      setActivities((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                status: 'error',
                title: opts?.title || item.title,
                errorMsg: humanizeActivityError(errorMsg),
                onRetry: opts?.onRetry ?? item.onRetry,
                updatedAt: Date.now(),
              }
            : item
        )
      );
    },
    []
  );

  const dismissActivity = useCallback((id: string) => {
    setActivities((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const dismissByKind = useCallback((kind: TrackedActivityKind) => {
    setActivities((prev) =>
      prev.filter((item) => !(item.kind === kind && item.status !== 'running'))
    );
  }, []);

  return (
    <ActivityTrackerContext.Provider
      value={{
        activities,
        startActivity,
        updateActivity,
        completeActivity,
        failActivity,
        dismissActivity,
        dismissByKind,
      }}
    >
      {children}
    </ActivityTrackerContext.Provider>
  );
};

export function useActivityTracker(): ActivityTrackerContextValue {
  const ctx = useContext(ActivityTrackerContext);
  if (!ctx) {
    return {
      activities: [],
      startActivity: () => '',
      updateActivity: () => {},
      completeActivity: () => {},
      failActivity: () => {},
      dismissActivity: () => {},
      dismissByKind: () => {},
    };
  }
  return ctx;
}
