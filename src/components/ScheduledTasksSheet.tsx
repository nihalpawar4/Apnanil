'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Plus,
  CalendarClock,
  Play,
  Trash2,
  Loader2,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import { ScheduledTask, ScheduledTaskType } from '@/types';
import {
  formatScheduledTimeIst,
  useScheduledTasks,
} from '@/context/ScheduledTasksContext';
import { useToast } from '@/context/ToastContext';

interface ScheduledTasksSheetProps {
  open: boolean;
  onClose: () => void;
  onOpenTest?: (testId: string) => void;
}

function getDefaultIstDateTime(): { date: string; time: string } {
  const now = new Date();
  const istTomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return {
    date: dateFmt.format(istTomorrow),
    time: '08:00',
  };
}

export const ScheduledTasksSheet: React.FC<ScheduledTasksSheetProps> = ({
  open,
  onClose,
  onOpenTest,
}) => {
  const {
    tasks,
    runningTaskIds,
    openTaskReader,
    createManualTask,
    runTaskNow,
    removeScheduledTask,
  } = useScheduledTasks();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [composerOpen, setComposerOpen] = useState(false);

  const defaults = useMemo(() => getDefaultIstDateTime(), []);
  const [title, setTitle] = useState('');
  const [taskType, setTaskType] = useState<ScheduledTaskType>('revision_notes');
  const [subject, setSubject] = useState(
    GATE_CSE_2027_SUBJECTS[0]?.name || 'Operating Systems'
  );
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [dateStr, setDateStr] = useState(defaults.date);
  const [timeStr, setTimeStr] = useState(defaults.time);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const upcomingTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.status === 'pending' || t.status === 'running')
        .sort(
          (a, b) =>
            (Date.parse(a.scheduledFor) || 0) - (Date.parse(b.scheduledFor) || 0)
        ),
    [tasks]
  );

  const pastTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.status === 'completed' || t.status === 'failed')
        .sort(
          (a, b) =>
            (Date.parse(b.completedAt || b.createdAt) || 0) -
            (Date.parse(a.completedAt || a.createdAt) || 0)
        ),
    [tasks]
  );

  const visibleList: ScheduledTask[] =
    tab === 'upcoming' ? upcomingTasks : pastTasks;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || creating) return;
    setCreating(true);
    try {
      const cleanDate = dateStr || getDefaultIstDateTime().date;
      const cleanTime = timeStr || '08:00';
      const isoIst = `${cleanDate}T${cleanTime}:00+05:30`;
      const created = await createManualTask({
        title: title.trim(),
        taskType,
        subject,
        topic: title.trim(),
        scheduledFor: isoIst,
        questionCount: taskType === 'generate_test' ? questionCount : undefined,
      });
      if (created) {
        showToast(
          `Scheduled for ${formatScheduledTimeIst(created.scheduledFor)} IST`,
          'success'
        );
        setTitle('');
        setComposerOpen(false);
        setTab('upcoming');
        if (Date.parse(created.scheduledFor) <= Date.now()) {
          void runTaskNow(created.id, false);
        }
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/35 dark:bg-black/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[440px] glass-sheet rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-floating max-h-[86dvh] flex flex-col gap-3.5"
          >
            {/* Header */}
            <div className="shrink-0 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-full bg-blue-500/12 dark:bg-[#2997FF]/18 text-[#2563EB] dark:text-[#2997FF] flex items-center justify-center shrink-0">
                  <CalendarClock className="w-4 h-4" strokeWidth={1.75} />
                </span>
                <div className="min-w-0">
                  <h3 className="text-[17px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] truncate">
                    Scheduled Tasks
                  </h3>
                  <p className="text-[11px] text-[#7C849E] dark:text-[#A1A1A6]">
                    IST (+05:30) Auto-Prep Queue
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setComposerOpen((v) => !v)}
                  className={`h-8 px-3 rounded-full text-[12px] font-bold inline-flex items-center gap-1 ui-press ${
                    composerOpen
                      ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000]'
                      : 'glass-pill text-[#2563EB] dark:text-[#2997FF]'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Task
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close scheduled tasks"
                  className="w-8 h-8 rounded-full glass-pill text-[#0E0E12] dark:text-[#F5F5F7] flex items-center justify-center ui-press"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Collapsible + New Task Composer */}
            <AnimatePresence>
              {composerOpen && (
                <motion.form
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  onSubmit={handleCreate}
                  className="shrink-0 overflow-hidden"
                >
                  <div className="rounded-[20px] glass-card p-3.5 space-y-2.5">
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Topic or task title (e.g., Virtual Memory Notes)"
                      required
                      className="w-full h-9 px-3 rounded-xl glass-inset text-[12.5px] font-medium text-[#0E0E12] dark:text-[#F5F5F7] placeholder:text-[#7C849E] dark:placeholder:text-[#6E6E73] outline-none"
                    />

                    <div className="grid grid-cols-3 gap-1 glass-inset p-1 rounded-xl">
                      {(
                        [
                          { id: 'revision_notes', label: 'Notes' },
                          { id: 'generate_test', label: 'Test' },
                          { id: 'reminder', label: 'Reminder' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTaskType(opt.id)}
                          className={`h-7 rounded-lg text-[11.5px] font-bold transition-colors ${
                            taskType === opt.id
                              ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000]'
                              : 'text-[#4E5468] dark:text-[#A1A1A6]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        className="flex-1 min-w-0 h-9 px-2.5 rounded-xl glass-inset text-[12px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] outline-none bg-transparent"
                      >
                        <option value="Mixed GATE CSE">Mixed GATE CSE</option>
                        {GATE_CSE_2027_SUBJECTS.map((s) => (
                          <option key={s.id} value={s.name}>
                            {s.name}
                          </option>
                        ))}
                      </select>

                      {taskType === 'generate_test' && (
                        <select
                          value={questionCount}
                          onChange={(e) =>
                            setQuestionCount(Number(e.target.value))
                          }
                          className="w-20 h-9 px-2 rounded-xl glass-inset text-[12px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] outline-none bg-transparent shrink-0"
                        >
                          <option value={5}>5 Qs</option>
                          <option value={10}>10 Qs</option>
                          <option value={15}>15 Qs</option>
                        </select>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="date"
                        value={dateStr}
                        onChange={(e) => setDateStr(e.target.value)}
                        className="h-9 px-2.5 rounded-xl glass-inset text-[12px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] outline-none"
                      />
                      <input
                        type="time"
                        value={timeStr}
                        onChange={(e) => setTimeStr(e.target.value)}
                        className="h-9 px-2.5 rounded-xl glass-inset text-[12px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={creating || !title.trim()}
                      className="w-full h-9 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[12.5px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-45 ui-press"
                    >
                      {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Schedule Task (IST)
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>

            {/* 2-Tab Glass Pill Switch */}
            <div className="shrink-0 grid grid-cols-2 gap-1 glass-pill p-1 rounded-2xl">
              <button
                type="button"
                onClick={() => setTab('upcoming')}
                className={`h-8 rounded-xl text-[12px] font-bold flex items-center justify-center gap-1.5 transition-all ui-press ${
                  tab === 'upcoming'
                    ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] shadow-sm'
                    : 'text-[#4E5468] dark:text-[#A1A1A6]'
                }`}
              >
                <span>Upcoming</span>
                <span className="text-[11px] opacity-75 tabular-nums">
                  {upcomingTasks.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setTab('past')}
                className={`h-8 rounded-xl text-[12px] font-bold flex items-center justify-center gap-1.5 transition-all ui-press ${
                  tab === 'past'
                    ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] shadow-sm'
                    : 'text-[#4E5468] dark:text-[#A1A1A6]'
                }`}
              >
                <span>Ready &amp; Past</span>
                <span className="text-[11px] opacity-75 tabular-nums">
                  {pastTasks.length}
                </span>
              </button>
            </div>

            {/* Task List */}
            <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-0.5">
              {visibleList.length === 0 ? (
                <div className="rounded-[20px] glass-inset p-6 text-center space-y-2">
                  <p className="text-[13px] font-bold text-[#0E0E12] dark:text-[#F5F5F7]">
                    {tab === 'upcoming'
                      ? 'No upcoming scheduled tasks'
                      : 'No completed tasks yet'}
                  </p>
                  <p className="text-[11.5px] text-[#7C849E] dark:text-[#A1A1A6]">
                    {tab === 'upcoming'
                      ? 'Tap + New Task above or ask ApnaNil AI to prepare notes or a test at any time.'
                      : 'Completed revision notes and tests will stay saved right here.'}
                  </p>
                  {tab === 'upcoming' && !composerOpen && (
                    <button
                      type="button"
                      onClick={() => setComposerOpen(true)}
                      className="mt-1 h-8 px-3.5 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[12px] font-bold inline-flex items-center gap-1 ui-press"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Schedule First Task
                    </button>
                  )}
                </div>
              ) : (
                visibleList.map((task) => {
                  const isRunning =
                    task.status === 'running' || runningTaskIds.has(task.id);
                  const isCompleted = task.status === 'completed';
                  const isFailed = task.status === 'failed';
                  const timeLabel = formatScheduledTimeIst(task.scheduledFor);

                  return (
                    <div
                      key={task.id}
                      className="rounded-[20px] glass-inset p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-2 py-0.5 rounded-full glass-pill text-[10px] font-bold text-[#2563EB] dark:text-[#2997FF]">
                              {task.subject}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                isCompleted
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : isFailed
                                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                    : isRunning
                                      ? 'bg-blue-500/15 text-[#2563EB] dark:text-[#2997FF]'
                                      : 'glass-pill text-[#4E5468] dark:text-[#A1A1A6]'
                              }`}
                            >
                              {isRunning
                                ? 'Preparing'
                                : isCompleted
                                  ? 'Ready'
                                  : isFailed
                                    ? 'Failed'
                                    : 'Upcoming'}
                            </span>
                          </div>
                          <p className="text-[13.5px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] truncate">
                            {task.title}
                          </p>
                          <p className="text-[11px] font-medium text-[#7C849E] dark:text-[#A1A1A6]">
                            {timeLabel} IST
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => void removeScheduledTask(task.id)}
                          aria-label={`Delete ${task.title}`}
                          className="w-7 h-7 rounded-full glass-pill text-[#7C849E] dark:text-[#A1A1A6] hover:text-rose-600 dark:hover:text-rose-300 flex items-center justify-center shrink-0 ui-press"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        {isRunning ? (
                          <span className="h-8 px-3 rounded-full glass-pill text-[11.5px] font-semibold text-[#2563EB] dark:text-[#2997FF] inline-flex items-center gap-1.5">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Preparing now...
                          </span>
                        ) : isCompleted ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (task.resultTestId && onOpenTest) {
                                onClose();
                                onOpenTest(task.resultTestId);
                              } else {
                                onClose();
                                openTaskReader(task);
                              }
                            }}
                            className="h-8 px-3.5 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[12px] font-bold inline-flex items-center gap-1 ui-press"
                          >
                            {task.resultTestId || task.taskType === 'generate_test'
                              ? 'Start Test'
                              : 'Open Notes'}
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : isFailed ? (
                          <button
                            type="button"
                            onClick={() => void runTaskNow(task.id, true)}
                            className="h-8 px-3.5 rounded-full glass-pill text-[12px] font-bold text-[#2563EB] dark:text-[#2997FF] inline-flex items-center gap-1 ui-press"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Retry
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void runTaskNow(task.id, true)}
                            className="h-8 px-3.5 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[12px] font-bold inline-flex items-center gap-1 ui-press"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            Run Now
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
