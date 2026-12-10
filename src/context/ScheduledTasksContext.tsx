'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { ScheduledTask, ScheduledTaskType } from '@/types';
import { invalidateServerMemoryCacheClient } from '@/lib/aiMemoryClient';
import { fetchWithFirebaseAuth } from '@/lib/authHeaders';
import { sendAppNotification } from '@/lib/notifications';
import {
  deleteScheduledTask,
  emitNotesUpdated,
  loadScheduledTasks,
  saveScheduledTask,
  SCHEDULED_TASKS_UPDATED_EVENT,
} from '@/lib/storageService';
import { useActivityTracker } from '@/context/ActivityTrackerContext';
import { useBackgroundJobs } from '@/context/BackgroundJobsContext';
import { useToast } from '@/context/ToastContext';

interface ScheduledTasksContextValue {
  tasks: ScheduledTask[];
  activeReaderTask: ScheduledTask | null;
  drawerOpen: boolean;
  hasPendingOrUnreadTasks: boolean;
  runningTaskIds: Set<string>;
  openTaskReader: (task: ScheduledTask) => void;
  closeTaskReader: () => void;
  openTasksDrawer: () => void;
  closeTasksDrawer: () => void;
  createManualTask: (input: {
    title: string;
    taskType: ScheduledTaskType;
    subject: string;
    topic: string;
    scheduledFor: string;
    questionCount?: number;
    instructions?: string;
  }) => Promise<ScheduledTask | null>;
  runTaskNow: (taskId: string, force?: boolean) => Promise<void>;
  removeScheduledTask: (taskId: string) => Promise<void>;
  refreshScheduledTasks: () => Promise<void>;
}

const ScheduledTasksContext = createContext<ScheduledTasksContextValue | null>(
  null
);

export function formatScheduledTimeIst(iso?: string): string {
  if (!iso) return 'Scheduled';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'Scheduled';

  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const now = new Date();
  const todayStr = dateFmt.format(now);
  const tomorrowStr = dateFmt.format(new Date(now.getTime() + 86400000));
  const targetStr = dateFmt.format(new Date(ms));

  const timeStr = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(ms));

  if (targetStr === todayStr) return `Today · ${timeStr}`;
  if (targetStr === tomorrowStr) return `Tomorrow · ${timeStr}`;
  const dayStr = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  }).format(new Date(ms));
  return `${dayStr} · ${timeStr}`;
}

export const ScheduledTaskProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const { uid, startTestGenerationJob } = useBackgroundJobs();
  const { startActivity, completeActivity, failActivity } = useActivityTracker();
  const { showToast } = useToast();

  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeReaderTask, setActiveReaderTask] =
    useState<ScheduledTask | null>(null);
  const [runningTaskIds, setRunningTaskIds] = useState<Set<string>>(
    () => new Set()
  );

  const openTasksDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeTasksDrawer = useCallback(() => setDrawerOpen(false), []);

  const hasPendingOrUnreadTasks = tasks.some(
    (t) =>
      t.status === 'pending' ||
      t.status === 'running' ||
      (t.status === 'completed' && !t.notified)
  );

  const tasksRef = useRef<ScheduledTask[]>(tasks);
  tasksRef.current = tasks;
  const uidRef = useRef<string | undefined>(uid);
  uidRef.current = uid;
  const inFlightRef = useRef<Set<string>>(new Set());

  const refreshScheduledTasks = useCallback(async () => {
    const currentUid = uidRef.current;
    if (!currentUid) {
      setTasks([]);
      return;
    }
    const list = await loadScheduledTasks(currentUid);
    setTasks(list);
  }, []);

  useEffect(() => {
    void refreshScheduledTasks();
  }, [uid, refreshScheduledTasks]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<ScheduledTask[]>).detail;
      if (Array.isArray(detail)) {
        setTasks(detail);
      } else {
        void refreshScheduledTasks();
      }
    };
    window.addEventListener(SCHEDULED_TASKS_UPDATED_EVENT, onUpdated);
    return () => {
      window.removeEventListener(SCHEDULED_TASKS_UPDATED_EVENT, onUpdated);
    };
  }, [refreshScheduledTasks]);

  const openTaskReader = useCallback(
    async (task: ScheduledTask) => {
      setActiveReaderTask(task);
      if (!task.notified) {
        const updated: ScheduledTask = { ...task, notified: true };
        await saveScheduledTask(updated, uidRef.current);
      }
    },
    []
  );

  const closeTaskReader = useCallback(() => {
    setActiveReaderTask(null);
  }, []);

  const createManualTask = useCallback(
    async (input: {
      title: string;
      taskType: ScheduledTaskType;
      subject: string;
      topic: string;
      scheduledFor: string;
      questionCount?: number;
      instructions?: string;
    }): Promise<ScheduledTask | null> => {
      const currentUid = uidRef.current;
      if (!currentUid) return null;
      const cleanTitle = input.title.trim() || input.topic.trim() || 'GATE Prep';
      const newTask: ScheduledTask = {
        id: `sched-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: cleanTitle,
        taskType: input.taskType,
        subject: input.subject || 'Operating Systems',
        topic: input.topic.trim() || cleanTitle,
        scheduledFor: input.scheduledFor,
        instructions: input.instructions?.trim() || input.topic.trim() || cleanTitle,
        questionCount:
          input.taskType === 'generate_test'
            ? Math.min(65, Math.max(1, Math.round(input.questionCount || 5)))
            : undefined,
        status: 'pending',
        createdAt: new Date().toISOString(),
        notified: false,
      };
      const updatedList = await saveScheduledTask(newTask, currentUid);
      setTasks(updatedList);
      void invalidateServerMemoryCacheClient();
      return newTask;
    },
    []
  );

  const removeScheduledTask = useCallback(async (taskId: string) => {
    await deleteScheduledTask(taskId, uidRef.current);
    setActiveReaderTask((prev) => (prev?.id === taskId ? null : prev));
  }, []);

  const runTaskNow = useCallback(
    async (taskId: string, force = false) => {
      const currentUid = uidRef.current;
      if (!currentUid || inFlightRef.current.has(taskId)) return;

      const target = tasksRef.current.find((t) => t.id === taskId);
      if (!target) return;
      if (target.status === 'completed' && !force) return;

      inFlightRef.current.add(taskId);
      setRunningTaskIds(new Set(inFlightRef.current));

      const actId = startActivity({
        id: `sched_${taskId}`,
        kind: 'custom',
        title: `Preparing scheduled: ${target.title}`,
        progressText: 'Running',
      });

      try {
        const res = await fetchWithFirebaseAuth('/api/ai/run-task', {
          method: 'POST',
          body: JSON.stringify({ taskId, force }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          task?: ScheduledTask;
          delegateTest?: boolean;
          notDueYet?: boolean;
          alreadyRunning?: boolean;
          alreadyCompleted?: boolean;
          error?: string;
        };

        if (!res.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }

        if (data.notDueYet || data.alreadyRunning) {
          // Silently refresh; another tab or future trigger handles it
          await refreshScheduledTasks();
          return;
        }

        if (data.delegateTest && data.task) {
          const count = Math.min(65, Math.max(1, data.task.questionCount || 5));
          const testId = await startTestGenerationJob(
            {
              mode: 'Topic-Wise',
              title: data.task.title,
              subject: data.task.subject || 'Operating Systems',
              topic: data.task.topic || data.task.title,
              customTopic: data.task.instructions || data.task.topic,
              difficulty: 'GATE Standard',
              questionCount: count,
              questionMix: ['MCQ', 'MSQ', 'NAT'],
              durationMinutes: Math.max(5, count * 3),
            },
            { openArena: false }
          );
          const completedTestTask: ScheduledTask = {
            ...data.task,
            status: 'completed',
            resultTestId: testId,
            completedAt: new Date().toISOString(),
            notified: false,
          };
          await saveScheduledTask(completedTestTask, currentUid);
          completeActivity(actId, {
            title: `${completedTestTask.title} Ready`,
            onOpen: () => void openTaskReader(completedTestTask),
          });
          void sendAppNotification({
            title: `ApnaNil · ${completedTestTask.title} Ready`,
            body: 'Your scheduled GATE test is ready — Tap to open.',
            tag: `sched-${completedTestTask.id}`,
            url: '/?tab=tests',
          });
          return;
        }

        if (data.task) {
          const completed = data.task;
          await saveScheduledTask(completed, currentUid);
          if (completed.vaultItemId) {
            emitNotesUpdated();
          }

          const labelPrefix = formatScheduledTimeIst(completed.scheduledFor).split('·')[1]?.trim();
          const readyLabel = labelPrefix
            ? `${labelPrefix} ${completed.title} Ready`
            : `${completed.title} Ready`;

          completeActivity(actId, {
            title: readyLabel,
            onOpen: () => void openTaskReader(completed),
          });

          if (!completed.notified) {
            void sendAppNotification({
              title: `ApnaNil · ${readyLabel}`,
              body: `${completed.subject} notes saved to Vault — Tap to read.`,
              tag: `sched-${completed.id}`,
              url: '/',
            });
          }
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Scheduled task failed';
        failActivity(actId, msg, {
          title: `Scheduled: ${target.title}`,
          onRetry: () => void runTaskNow(taskId, true),
        });
        showToast(msg, 'error');
        await refreshScheduledTasks();
      } finally {
        inFlightRef.current.delete(taskId);
        setRunningTaskIds(new Set(inFlightRef.current));
      }
    },
    [
      completeActivity,
      failActivity,
      openTaskReader,
      refreshScheduledTasks,
      showToast,
      startActivity,
      startTestGenerationJob,
    ]
  );

  // Check due pending tasks on mount, tab visibility restore, and every 60s
  const checkDueTasks = useCallback(() => {
    if (!uidRef.current) return;
    const now = Date.now();
    for (const t of tasksRef.current) {
      if (t.status !== 'pending') continue;
      const dueMs = Date.parse(t.scheduledFor);
      if (!Number.isNaN(dueMs) && dueMs <= now) {
        void runTaskNow(t.id, false);
      }
    }
  }, [runTaskNow]);

  useEffect(() => {
    if (!uid) return;
    checkDueTasks();
    const timer = window.setInterval(checkDueTasks, 60000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshScheduledTasks().then(() => checkDueTasks());
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [uid, tasks.length, checkDueTasks, refreshScheduledTasks]);

  // Surface OS + Top-Bar alert if cron already completed an un-notified task while away
  useEffect(() => {
    if (!uid) return;
    for (const t of tasks) {
      if (t.status === 'completed' && !t.notified && !inFlightRef.current.has(t.id)) {
        const readyLabel = `${t.title} Ready`;
        const actId = startActivity({
          id: `sched_${t.id}`,
          kind: 'custom',
          title: readyLabel,
        });
        completeActivity(actId, {
          title: readyLabel,
          onOpen: () => void openTaskReader(t),
        });
        void sendAppNotification({
          title: `ApnaNil · ${readyLabel}`,
          body: `${t.subject} preparation complete — Tap to open.`,
          tag: `sched-${t.id}`,
          url: '/',
        });
        void saveScheduledTask({ ...t, notified: true }, uid);
      }
    }
  }, [uid, tasks, startActivity, completeActivity, openTaskReader]);

  return (
    <ScheduledTasksContext.Provider
      value={{
        tasks,
        activeReaderTask,
        drawerOpen,
        hasPendingOrUnreadTasks,
        runningTaskIds,
        openTaskReader,
        closeTaskReader,
        openTasksDrawer,
        closeTasksDrawer,
        createManualTask,
        runTaskNow,
        removeScheduledTask,
        refreshScheduledTasks,
      }}
    >
      {children}
    </ScheduledTasksContext.Provider>
  );
};

export function useScheduledTasks(): ScheduledTasksContextValue {
  const ctx = useContext(ScheduledTasksContext);
  if (!ctx) {
    return {
      tasks: [],
      activeReaderTask: null,
      drawerOpen: false,
      hasPendingOrUnreadTasks: false,
      runningTaskIds: new Set(),
      openTaskReader: () => {},
      closeTaskReader: () => {},
      openTasksDrawer: () => {},
      closeTasksDrawer: () => {},
      createManualTask: async () => null,
      runTaskNow: async () => {},
      removeScheduledTask: async () => {},
      refreshScheduledTasks: async () => {},
    };
  }
  return ctx;
}
