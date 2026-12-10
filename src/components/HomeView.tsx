'use client';

import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronDown,
  ChevronUp,
  Play,
  RotateCcw,
  MessageSquare,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  ArrowRight,
  Flame,
  X,
  CalendarClock,
  Loader2,
  Settings,
} from 'lucide-react';
import {
  CompletedPyqRecord,
  MASTERY_STAGES,
  MasteryStage,
  PyqSolution,
  SavedNote,
  TestAttempt,
  UserProfile,
} from '@/types';
import {
  COMPLETED_PYQS_UPDATED_EVENT,
  TRAPS_UPDATED_EVENT,
  loadAndSyncTraps,
  loadCompletedPyqs,
} from '@/lib/storageService';
import { GATE_CSE_2027_SUBJECTS, GateSubject } from '@/data/gateSyllabus';
import { ThemeToggleButton } from '@/context/ThemeContext';
import {
  formatScheduledTimeIst,
  useScheduledTasks,
} from '@/context/ScheduledTasksContext';
import { ApnaNilLogo } from './ApnaNilLogo';
import { ApnaNilAvatar } from './ApnaNilAvatar';
import { SparklineChart } from './SparklineChart';
import { isKeyPendingQuestion, isQuestionCorrect } from '@/lib/scoring';

const GUIDE_DISMISSED_KEY = 'apnanil_guide_dismissed';

interface HomeViewProps {
  uid?: string;
  profile: UserProfile;
  googlePhotoUrl?: string | null;
  tests: TestAttempt[];
  notes: SavedNote[];
  pyqSolutions: Record<string, PyqSolution>;
  syllabusMap: Record<string, Record<string, MasteryStage>>;
  weeklyAccuracy: Array<{ day: string; accuracy: number }>;
  onUpdateStage: (
    subjectId: string,
    subjectName: string,
    topic: string,
    stage: MasteryStage
  ) => void;
  onOpenSettings: () => void;
  onOpenAvatarPicker: () => void;
  onOpenPersonalization: () => void;
  onOpenQuickGuide: () => void;
  onOpenFixMistakes: () => void;
  onResumeTest: (testId: string) => void;
  onLaunchDailyTest: () => void;
  onResumeMistakes: () => void;
  onAskTopicInAi: (topicPrompt: string) => void;
  onStartSubjectTest: (subjectName: string) => void;
}

const STAGE_STYLE: Record<MasteryStage, string> = {
  'Not Started': 'glass-inset text-[#7C849E] dark:text-[#A1A1A6]',
  Fundamentals: 'bg-sky-500/12 text-[#2563EB] dark:text-[#2997FF]',
  Theory: 'bg-blue-500/15 text-[#2563EB] dark:text-[#2997FF]',
  Examples: 'bg-indigo-500/15 text-[#3A42F8] dark:text-indigo-300',
  PYQs: 'bg-rose-500/12 text-[#9F1764] dark:text-rose-300',
  Advanced: 'bg-fuchsia-500/15 text-[#C026D3] dark:text-fuchsia-300',
  Revision: 'bg-emerald-500/12 text-[#047857] dark:text-emerald-300',
  Mastered: 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000]',
};

export const HomeView: React.FC<HomeViewProps> = ({
  uid,
  profile,
  googlePhotoUrl,
  tests,
  notes,
  pyqSolutions,
  syllabusMap,
  weeklyAccuracy,
  onUpdateStage,
  onOpenSettings,
  onOpenAvatarPicker,
  onOpenPersonalization,
  onOpenQuickGuide,
  onOpenFixMistakes,
  onResumeTest,
  onLaunchDailyTest,
  onResumeMistakes,
  onAskTopicInAi,
  onStartSubjectTest,
}) => {
  const [expandedSubject, setExpandedSubject] = useState<string | null>(
    'operating-systems'
  );
  const [pillTab, setPillTab] = useState<'sprint' | 'checklist'>('sprint');
  const [completedPyqIds, setCompletedPyqIds] = useState<string[]>([]);
  const [activeTrapsCount, setActiveTrapsCount] = useState<number>(0);
  const [guideDismissed, setGuideDismissed] = useState<boolean>(true);
  const {
    tasks: scheduledTasks,
    hasPendingOrUnreadTasks,
    runningTaskIds,
    openTaskReader,
    openTasksDrawer,
    runTaskNow,
    removeScheduledTask,
  } = useScheduledTasks();
  const visibleScheduledTasks = scheduledTasks
    .filter((t) => t.status === 'pending' || t.status === 'running' || t.status === 'completed')
    .slice(0, 4);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setGuideDismissed(localStorage.getItem(GUIDE_DISMISSED_KEY) === '1');
  }, []);

  useEffect(() => {
    let active = true;
    void loadCompletedPyqs(uid).then((items) => {
      if (active) setCompletedPyqIds(items.map((item) => item.pyqId));
    });
    void loadAndSyncTraps({ uid, tests, notes }).then((list) => {
      if (active) {
        setActiveTrapsCount(list.filter((t) => t.status === 'active').length);
      }
    });

    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<CompletedPyqRecord[]>)?.detail;
      if (Array.isArray(detail)) {
        setCompletedPyqIds(detail.map((item) => item.pyqId));
      } else {
        void loadCompletedPyqs(uid).then((items) => {
          if (active) setCompletedPyqIds(items.map((item) => item.pyqId));
        });
      }
    };
    const onTrapsUpdated = () => {
      void loadAndSyncTraps({ uid, tests, notes }).then((list) => {
        if (active) {
          setActiveTrapsCount(list.filter((t) => t.status === 'active').length);
        }
      });
    };
    window.addEventListener(COMPLETED_PYQS_UPDATED_EVENT, onUpdated);
    window.addEventListener(TRAPS_UPDATED_EVENT, onTrapsUpdated);
    return () => {
      active = false;
      window.removeEventListener(COMPLETED_PYQS_UPDATED_EVENT, onUpdated);
      window.removeEventListener(TRAPS_UPDATED_EVENT, onTrapsUpdated);
    };
  }, [uid, tests, notes]);

  const dismissGuideBanner = () => {
    setGuideDismissed(true);
    try {
      localStorage.setItem(GUIDE_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  const completedTests = tests.filter((t) => t.status === 'completed');
  const inProgressTest = tests.find((t) => t.status === 'in_progress');
  const avgAccuracy =
    completedTests.length > 0
      ? Math.round(
          completedTests.reduce((acc, t) => acc + t.accuracy, 0) /
            completedTests.length
        )
      : null;

  const wrongBankCount = completedTests.reduce(
    (sum, t) =>
      sum +
      t.questions.filter(
        (q) => !isKeyPendingQuestion(q) && !isQuestionCorrect(q, t.answers[q.id])
      ).length,
    0
  );

  const solvedPyqSet = new Set<string>([
    ...(profile.solvedPyqIds || []),
    ...Object.keys(pyqSolutions || {}),
    ...completedPyqIds,
  ]);
  const solvedPyqsCount = solvedPyqSet.size;
  const focusLabel =
    profile.weakSubjects[0] || profile.focusSubject || 'Operating Systems';

  const recommendedStep = inProgressTest
    ? {
        eyebrow: 'Recommended Next Step · Paused Test',
        title: 'Resume Your Paused Test',
        subtitle: `${inProgressTest.title} · continue right where you left off`,
        badge: 'Resume',
        onClick: () => onResumeTest(inProgressTest.id),
      }
    : activeTrapsCount > 0
      ? {
          eyebrow: 'Recommended Next Step · Weak Spot Drill',
          title: `Fix Your ${activeTrapsCount} Active Mistake${
            activeTrapsCount === 1 ? '' : 's'
          }`,
          subtitle: 'Practice fresh twisted versions of your wrong answers',
          badge: `${activeTrapsCount}`,
          onClick: onOpenFixMistakes,
        }
      : completedTests.length === 0 && solvedPyqsCount === 0
        ? {
            eyebrow: 'Recommended Next Step · First Sprint',
            title: 'Start Your First 5-Q Quick Test',
            subtitle: `${focusLabel} · takes ~5 mins with instant solutions`,
            badge: '5Q',
            onClick: onLaunchDailyTest,
          }
        : {
            eyebrow: 'Recommended Next Step · Daily Mentor',
            title: "Start Today's AI Study Session",
            subtitle: `Focused revision on ${focusLabel} & exam traps`,
            badge: 'AI',
            onClick: () =>
              onAskTopicInAi(
                `Let's start today's focused GATE CSE session on ${focusLabel}, covering my recent weak spots and traps.`
              ),
          };

  const totalSubtopics = GATE_CSE_2027_SUBJECTS.reduce(
    (acc, s) => acc + s.topics.length,
    0
  );
  const masteredCount = GATE_CSE_2027_SUBJECTS.reduce((acc, s) => {
    const subMap = syllabusMap[s.id] || {};
    return (
      acc +
      s.topics.filter(
        (t) => subMap[t] === 'Mastered' || subMap[t] === 'Revision'
      ).length
    );
  }, 0);

  const syllabusPct =
    totalSubtopics > 0 ? Math.round((masteredCount / totalSubtopics) * 100) : 0;

  const cycleStage = (
    sub: GateSubject,
    topic: string,
    current: MasteryStage
  ) => {
    const idx = MASTERY_STAGES.indexOf(current);
    const next = MASTERY_STAGES[(idx + 1) % MASTERY_STAGES.length];
    onUpdateStage(sub.id, sub.name, topic, next);
  };

  return (
    <div className="pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-10 space-y-4">
      {/* Top Bar */}
      <header className="flex items-center justify-between pt-2 pb-1 gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {profile.userPhotoUrl || googlePhotoUrl ? (
            <ApnaNilAvatar
              src={profile.userPhotoUrl || googlePhotoUrl || undefined}
              fallbackLabel={profile.displayName}
              size={44}
              onClick={onOpenAvatarPicker}
            />
          ) : (
            <button
              type="button"
              onClick={onOpenAvatarPicker}
              aria-label="Customize avatar"
              className="ui-press shrink-0"
            >
              <ApnaNilLogo size={40} />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-[20px] sm:text-[22px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F4F5FA] leading-tight truncate">
              ApnaNil: GATE 2027
            </h1>
            <p className="text-[11.5px] text-[#84889C] dark:text-[#A1A6BE] font-medium truncate">
              {profile.targetRank} • Day {profile.sprintDay}/50 • {syllabusPct}% ready
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenQuickGuide}
            aria-label="How ApnaNil Works"
            title="How ApnaNil Works"
            className="w-9 h-9 rounded-full glass-pill flex items-center justify-center text-[#4E5468] dark:text-[#A1A1A6] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7] ui-press"
          >
            <HelpCircle className="w-4 h-4" strokeWidth={1.75} />
          </button>

          <button
            type="button"
            onClick={openTasksDrawer}
            aria-label="Scheduled Tasks"
            title="Scheduled Tasks"
            className="relative w-9 h-9 rounded-full glass-pill flex items-center justify-center text-[#4E5468] dark:text-[#A1A1A6] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7] ui-press"
          >
            <CalendarClock className="w-4 h-4" strokeWidth={1.75} />
            {hasPendingOrUnreadTasks && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#2563EB] dark:bg-[#2997FF] ring-2 ring-white/90 dark:ring-[#121218]" />
            )}
          </button>

          <ThemeToggleButton className="w-9 h-9" />

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Settings"
            title="App Settings"
            className="w-9 h-9 rounded-full glass-pill flex items-center justify-center text-[#4E5468] dark:text-[#A1A1A6] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7] ui-press shrink-0"
          >
            <Settings className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      </header>

      {/* Dismissible First-Time Welcome Strip */}
      {!guideDismissed && (
        <div className="glass-card !rounded-[20px] px-3.5 py-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenQuickGuide}
            className="flex-1 min-w-0 flex items-center gap-2 text-left"
          >
            <span className="w-6 h-6 rounded-full bg-blue-500/12 dark:bg-[#2997FF]/20 text-[#2563EB] dark:text-[#2997FF] flex items-center justify-center shrink-0">
              <Sparkles className="w-3.5 h-3.5" />
            </span>
            <span className="text-[12px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] truncate">
              New to ApnaNil? Tap for a quick 30s tour
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#2997FF] shrink-0" />
          </button>
          <button
            type="button"
            onClick={dismissGuideBanner}
            aria-label="Dismiss welcome guide"
            className="w-6 h-6 rounded-full glass-inset flex items-center justify-center text-[#7C849E] dark:text-[#A1A1A6] shrink-0 ui-press"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Soft Liquid-Glass Pill Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar flex-nowrap -mx-4 px-4 after:content-[''] after:w-2 after:shrink-0">
        <button
          type="button"
          onClick={() => setPillTab('sprint')}
          className={`h-9 px-3.5 rounded-full text-[13px] font-semibold flex items-center gap-2 shrink-0 whitespace-nowrap transition-colors glass-pill ui-press ${
            pillTab === 'sprint'
              ? '!border-blue-500/35 dark:!border-[#2997FF]/45 text-[#2563EB] dark:text-[#2997FF]'
              : 'text-[#4E5468] dark:text-[#A1A1A6]'
          }`}
        >
          {pillTab === 'sprint' && (
            <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] dark:bg-[#2997FF]" />
          )}
          50-Day Sprint
        </button>

        <button
          type="button"
          onClick={() => setPillTab('checklist')}
          className={`h-9 pl-3.5 pr-2.5 rounded-full text-[13px] font-semibold flex items-center gap-2 shrink-0 whitespace-nowrap transition-colors glass-pill ui-press ${
            pillTab === 'checklist'
              ? '!border-blue-500/35 dark:!border-[#2997FF]/45 text-[#2563EB] dark:text-[#2997FF]'
              : 'text-[#4E5468] dark:text-[#A1A1A6]'
          }`}
        >
          12-Subject Mastery
          <span className="px-1.5 py-0.5 rounded-full glass-inset text-[11px] font-bold text-[#7C849E] dark:text-[#A1A1A6] tabular-nums">
            12
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenPersonalization}
          className="h-9 px-3.5 rounded-full glass-pill text-[#4E5468] dark:text-[#A1A1A6] text-[12.5px] font-semibold shrink-0 whitespace-nowrap ui-press"
        >
          {profile.focusSubject}
        </button>
      </div>

      {pillTab === 'sprint' ? (
        <div key="sprint" className="ui-tab-enter grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left / Top Bento + Actions */}
          <div className="lg:col-span-6 space-y-4">
            {/* Dynamic Recommended Next Step Hero Liquid-Glass Card (Matches Blueprint Order/Focus) */}
            <div className="glass-card p-5 space-y-3.5 bg-gradient-to-br from-white/80 via-[#F0F7FF]/75 to-[#E5EEFF]/75 dark:from-[#16181E]/85 dark:via-[#141416]/85 dark:to-[#12151C]/85">
              <div className="space-y-1">
                <p className="text-[11.5px] font-semibold text-[#4E5468] dark:text-[#A1A1A6]">
                  {recommendedStep.eyebrow}
                </p>
                <p className="text-[19px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F5F5F7] leading-snug">
                  {recommendedStep.title}
                </p>
                <p className="text-[12.5px] text-[#4E5468] dark:text-[#A1A1A6] leading-relaxed">
                  {recommendedStep.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={recommendedStep.onClick}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[13px] font-bold shadow-sm ui-press"
              >
                <span>
                  {inProgressTest
                    ? 'Resume Test'
                    : activeTrapsCount > 0
                      ? `Start ${recommendedStep.badge}-Q Drill`
                      : completedTests.length === 0 && solvedPyqsCount === 0
                        ? 'Start 5-Q Quick Test'
                        : "Start Today's Session"}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Scheduled & Ready Section (Visible ONLY when user has pending or ready tasks) */}
            {visibleScheduledTasks.length > 0 && (
              <div className="glass-card !rounded-[24px] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-[#2563EB] dark:text-[#2997FF]" />
                    <span className="text-[13.5px] font-extrabold text-[#0E0E12] dark:text-[#F5F5F7]">
                      Scheduled &amp; Ready
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full glass-inset text-[11px] font-bold text-[#2563EB] dark:text-[#2997FF] tabular-nums">
                    {visibleScheduledTasks.length}
                  </span>
                </div>

                <div className="space-y-2">
                  {visibleScheduledTasks.map((task) => {
                    const isRunning =
                      task.status === 'running' || runningTaskIds.has(task.id);
                    const isReady = task.status === 'completed';
                    return (
                      <div
                        key={task.id}
                        className="rounded-[18px] glass-inset px-3 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-[12.5px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] truncate">
                            {task.title}
                          </p>
                          <p className="text-[11px] font-semibold text-[#4E5468] dark:text-[#A1A1A6] truncate">
                            {isRunning
                              ? 'Preparing now...'
                              : isReady
                                ? `Ready ✓ · ${task.subject}`
                                : `${formatScheduledTimeIst(task.scheduledFor)} IST · ${task.subject}`}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isRunning ? (
                            <span className="h-7 px-2.5 rounded-full glass-pill text-[11px] font-semibold text-[#2563EB] dark:text-[#2997FF] inline-flex items-center gap-1">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Running
                            </span>
                          ) : isReady ? (
                            <button
                              type="button"
                              onClick={() => openTaskReader(task)}
                              className="h-7 px-2.5 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[11px] font-bold ui-press"
                            >
                              Open →
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void runTaskNow(task.id, true)}
                              className="h-7 px-2.5 rounded-full glass-pill text-[11px] font-bold text-[#2563EB] dark:text-[#2997FF] ui-press"
                            >
                              Run Now
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => void removeScheduledTask(task.id)}
                            aria-label={`Dismiss ${task.title}`}
                            className="w-7 h-7 rounded-full glass-pill flex items-center justify-center text-[#7C849E] dark:text-[#A1A1A6] hover:text-rose-600 dark:hover:text-rose-300 ui-press"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 2x2 Glass Bento Cards (100% Real-Time Data Only) */}
            <div className="grid grid-cols-2 gap-3">
              <div className="glass-card !rounded-[22px] p-4">
                <p className="text-[12px] font-semibold text-[#4E5468] dark:text-[#A1A1A6]">
                  Day
                </p>
                <p className="text-[24px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F5F5F7] mt-1 tabular-nums">
                  {profile.sprintDay} / 50
                </p>
                <p className="text-[11px] text-[#7C849E] dark:text-[#6E6E73] mt-1">
                  Sprint tracker
                </p>
              </div>

              <div className="glass-card !rounded-[22px] p-4">
                <p className="text-[12px] font-semibold text-[#4E5468] dark:text-[#A1A1A6]">
                  Accuracy
                </p>
                <p className="text-[24px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F5F5F7] mt-1 tabular-nums">
                  {avgAccuracy !== null ? `${avgAccuracy}%` : '—'}
                </p>
                <p className="text-[11px] text-[#7C849E] dark:text-[#6E6E73] mt-1 tabular-nums">
                  {completedTests.length} tests attempted
                </p>
              </div>

              <div className="glass-card !rounded-[22px] p-4">
                <p className="text-[12px] font-semibold text-[#4E5468] dark:text-[#A1A1A6]">
                  PYQ Streak
                </p>
                <p className="text-[24px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F5F5F7] mt-1 tabular-nums">
                  {profile.streakCount}
                </p>
                <p className="text-[11px] text-[#7C849E] dark:text-[#6E6E73] mt-1">
                  {profile.streakCount > 0 ? 'Active streak' : 'Start today'}
                </p>
              </div>

              <div className="glass-card !rounded-[22px] p-4">
                <p className="text-[12px] font-semibold text-[#4E5468] dark:text-[#A1A1A6]">
                  Solved PYQs
                </p>
                <p className="text-[24px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F5F5F7] mt-1 tabular-nums">
                  {solvedPyqsCount}
                </p>
                <p className="text-[11px] text-[#7C849E] dark:text-[#6E6E73] mt-1">
                  Verified archive
                </p>
              </div>
            </div>

            {/* Quick Split Actions: Daily GATE Test + Fix Mistakes / Review */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={onLaunchDailyTest}
                className="glass-card !rounded-[22px] p-3.5 text-left ui-press"
              >
                <div className="flex items-center justify-between">
                  <span className="w-7 h-7 rounded-xl bg-rose-500/12 dark:bg-rose-500/15 text-[#9F1764] dark:text-rose-300 flex items-center justify-center">
                    <Play className="w-3.5 h-3.5 fill-current" />
                  </span>
                  <span className="text-[10.5px] font-bold text-[#7C849E] dark:text-[#A1A1A6]">
                    5Q CBT
                  </span>
                </div>
                <p className="text-[13px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] mt-2">
                  Daily Quick Test
                </p>
                <p className="text-[11px] text-[#7C849E] dark:text-[#A1A1A6] truncate">
                  {focusLabel}
                </p>
              </button>

              <button
                type="button"
                onClick={
                  activeTrapsCount > 0 ? onOpenFixMistakes : onResumeMistakes
                }
                className="glass-card !rounded-[22px] p-3.5 text-left ui-press"
              >
                <div className="flex items-center justify-between">
                  <span className="w-7 h-7 rounded-xl bg-blue-500/12 dark:bg-[#2997FF]/18 text-[#2563EB] dark:text-[#2997FF] flex items-center justify-center">
                    {activeTrapsCount > 0 ? (
                      <Flame className="w-3.5 h-3.5" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                  </span>
                  <span className="text-[11px] font-extrabold text-[#2563EB] dark:text-[#2997FF] tabular-nums">
                    {activeTrapsCount > 0 ? activeTrapsCount : wrongBankCount}
                  </span>
                </div>
                <p className="text-[13px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] mt-2">
                  {activeTrapsCount > 0 ? 'Fix My Mistakes' : 'Past Reports'}
                </p>
                <p className="text-[11px] text-[#4E5468] dark:text-[#A1A1A6] truncate">
                  {activeTrapsCount > 0
                    ? `${activeTrapsCount} active wrong Qs`
                    : wrongBankCount > 0
                      ? `${wrongBankCount} wrong to review`
                      : 'Review tests & bank'}
                </p>
              </button>
            </div>
          </div>

          {/* Right / Bottom Accuracy Timeline + Quick Mastery Preview */}
          <div className="lg:col-span-6 space-y-4">
            <div className="glass-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[19px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F5F5F7]">
                  Accuracy Timeline
                </h2>
                <span className="text-[11.5px] font-semibold text-[#7C849E] dark:text-[#A1A1A6]">
                  {completedTests.length > 0 ? 'Real Mon–Sun' : '0 tests yet'}
                </span>
              </div>
              <SparklineChart data={weeklyAccuracy} />
            </div>

            {/* Interactive 12-Subject Quick Preview */}
            <div className="glass-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-[16px] font-bold tracking-tight text-[#0E0E12] dark:text-[#F5F5F7]">
                    12-Subject 8-Stage Mastery
                  </h2>
                  <p className="text-[12px] text-[#7C849E] dark:text-[#A1A1A6]">
                    Tap any stage badge to advance: Not Started → Mastered
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPillTab('checklist')}
                  className="px-3 py-1 rounded-full glass-inset text-[11.5px] font-bold text-[#2563EB] dark:text-[#2997FF] shrink-0"
                >
                  All 12
                </button>
              </div>

              <div className="space-y-2">
                {GATE_CSE_2027_SUBJECTS.slice(0, 4).map((sub) => (
                  <SubjectChecklistItem
                    key={sub.id}
                    subject={sub}
                    isOpen={expandedSubject === sub.id}
                    onToggle={() =>
                      setExpandedSubject(expandedSubject === sub.id ? null : sub.id)
                    }
                    stageMap={syllabusMap[sub.id] || {}}
                    onCycleStage={(topic, cur) => cycleStage(sub, topic, cur)}
                    onSelectStage={(topic, stage) =>
                      onUpdateStage(sub.id, sub.name, topic, stage)
                    }
                    onAskAi={(topic) =>
                      onAskTopicInAi(
                        `Teach me "${topic}" in ${sub.name} from zero to IIT Madras GATE mastery with derivations and traps.`
                      )
                    }
                    onStartTest={() => onStartSubjectTest(sub.name)}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div key="checklist" className="ui-tab-enter swiss-card p-4 space-y-2.5">
          <div className="flex items-center justify-between px-1 pb-1">
            <div>
              <h2 className="text-[18px] font-extrabold tracking-tight text-[#0E0E12]">
                GATE CSE 2027 (IIT Madras) Checklist
              </h2>
              <p className="text-[12px] text-[#84889C]">
                8 Stages: Not Started → Fundamentals → Theory → Examples → PYQs → Advanced → Revision → Mastered
              </p>
            </div>
          </div>
          {GATE_CSE_2027_SUBJECTS.map((sub) => (
            <SubjectChecklistItem
              key={sub.id}
              subject={sub}
              isOpen={expandedSubject === sub.id}
              onToggle={() =>
                setExpandedSubject(expandedSubject === sub.id ? null : sub.id)
              }
              stageMap={syllabusMap[sub.id] || {}}
              onCycleStage={(topic, cur) => cycleStage(sub, topic, cur)}
              onSelectStage={(topic, stage) =>
                onUpdateStage(sub.id, sub.name, topic, stage)
              }
              onAskAi={(topic) =>
                onAskTopicInAi(
                  `Teach me "${topic}" in ${sub.name} from zero to IIT Madras GATE mastery with derivations and traps.`
                )
              }
              onStartTest={() => onStartSubjectTest(sub.name)}
            />
          ))}
        </div>
      )}
    </div>
  );
};

interface SubjectChecklistItemProps {
  subject: GateSubject;
  isOpen: boolean;
  onToggle: () => void;
  stageMap: Record<string, MasteryStage>;
  onCycleStage: (topic: string, current: MasteryStage) => void;
  onSelectStage: (topic: string, stage: MasteryStage) => void;
  onAskAi: (topic: string) => void;
  onStartTest: () => void;
}

const SubjectChecklistItem: React.FC<SubjectChecklistItemProps> = ({
  subject,
  isOpen,
  onToggle,
  stageMap,
  onCycleStage,
  onSelectStage,
  onAskAi,
  onStartTest,
}) => {
  const mastered = subject.topics.filter(
    (t) => stageMap[t] === 'Mastered' || stageMap[t] === 'Revision'
  ).length;

  return (
    <div className="rounded-[20px] glass-inset overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        className="w-full px-3.5 py-3 flex items-center justify-between text-left"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="px-2.5 py-1 rounded-full glass-pill text-[11px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] shrink-0">
            {subject.weightage}
          </span>
          <div className="min-w-0">
            <p className="text-[13.5px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] truncate">
              {subject.name}
            </p>
            <p className="text-[11px] text-[#7C849E] dark:text-[#A1A1A6] tabular-nums">
              {mastered}/{subject.topics.length} mastered/revision • {subject.pyqTargetCount}Q blueprint
            </p>
          </div>
        </div>
        {isOpen ? (
          <ChevronUp className="w-4 h-4 text-[#7C849E] dark:text-[#A1A1A6] shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-[#7C849E] dark:text-[#A1A1A6] shrink-0" />
        )}
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="px-3.5 pb-3.5 space-y-2 overflow-hidden"
          >
            <div className="space-y-1.5">
              {subject.topics.map((topic) => {
                const currentStage = stageMap[topic] || 'Not Started';
                return (
                  <div
                    key={topic}
                    className="rounded-[14px] glass-card !rounded-[14px] p-2.5 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onAskAi(topic)}
                      className="text-left min-w-0 flex-1 hover:text-[#2563EB] dark:hover:text-[#2997FF] transition-colors"
                    >
                      <p className="text-[12.5px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] truncate">
                        {topic}
                      </p>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        aria-label={`Mastery stage for ${topic}`}
                        value={currentStage}
                        onChange={(e) =>
                          onSelectStage(topic, e.target.value as MasteryStage)
                        }
                        className={`h-7 px-2 rounded-full text-[11px] font-bold outline-none cursor-pointer ${
                          STAGE_STYLE[currentStage]
                        }`}
                      >
                        {MASTERY_STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => onCycleStage(topic, currentStage)}
                        title="Advance stage"
                        className="w-7 h-7 rounded-full glass-inset flex items-center justify-center text-[#0E0E12] dark:text-[#F5F5F7]"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#2997FF]" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onStartTest}
                className="flex-1 h-9 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[12px] font-semibold flex items-center justify-center gap-1.5 ui-press"
              >
                <Play className="w-3 h-3 fill-current" />
                Test {subject.shortName}
              </button>
              <button
                type="button"
                onClick={() => onAskAi(subject.topics[0])}
                className="flex-1 h-9 rounded-full glass-pill text-[#0E0E12] dark:text-[#F5F5F7] text-[12px] font-semibold flex items-center justify-center gap-1.5 ui-press"
              >
                <MessageSquare className="w-3 h-3 text-[#2563EB] dark:text-[#2997FF]" />
                Study with Nil
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
