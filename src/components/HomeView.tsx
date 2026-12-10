'use client';

import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutGrid,
  ChevronDown,
  ChevronUp,
  Play,
  RotateCcw,
  MessageSquare,
  CheckCircle2,
} from 'lucide-react';
import {
  CompletedPyqRecord,
  MASTERY_STAGES,
  MasteryStage,
  PyqSolution,
  TestAttempt,
  UserProfile,
} from '@/types';
import {
  COMPLETED_PYQS_UPDATED_EVENT,
  loadCompletedPyqs,
} from '@/lib/storageService';
import { GATE_CSE_2027_SUBJECTS, GateSubject } from '@/data/gateSyllabus';
import { ApnaNilLogo } from './ApnaNilLogo';
import { ApnaNilAvatar } from './ApnaNilAvatar';
import { SparklineChart } from './SparklineChart';
import { isKeyPendingQuestion, isQuestionCorrect } from '@/lib/scoring';

interface HomeViewProps {
  uid?: string;
  profile: UserProfile;
  googlePhotoUrl?: string | null;
  tests: TestAttempt[];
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
  onLaunchDailyTest: () => void;
  onResumeMistakes: () => void;
  onAskTopicInAi: (topicPrompt: string) => void;
  onStartSubjectTest: (subjectName: string) => void;
}

const STAGE_STYLE: Record<MasteryStage, string> = {
  'Not Started': 'bg-[#F4F5FA] text-[#84889C]',
  Fundamentals: 'bg-[#EBF4FF] text-[#2648B8]',
  Theory: 'bg-[#EBF4FF] text-[#3A42F8]',
  Examples: 'bg-[#ECECFD] text-[#3A42F8]',
  PYQs: 'bg-[#FCECF4] text-[#9F1764]',
  Advanced: 'bg-[#FCECF4] text-[#EA36A5]',
  Revision: 'bg-[#ECECFD] text-[#0E0E12]',
  Mastered: 'bg-[#0B0B0F] text-white',
};

export const HomeView: React.FC<HomeViewProps> = ({
  uid,
  profile,
  googlePhotoUrl,
  tests,
  pyqSolutions,
  syllabusMap,
  weeklyAccuracy,
  onUpdateStage,
  onOpenSettings,
  onOpenAvatarPicker,
  onOpenPersonalization,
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

  useEffect(() => {
    let active = true;
    void loadCompletedPyqs(uid).then((items) => {
      if (active) setCompletedPyqIds(items.map((item) => item.pyqId));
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
    window.addEventListener(COMPLETED_PYQS_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(COMPLETED_PYQS_UPDATED_EVENT, onUpdated);
    };
  }, [uid]);

  const completedTests = tests.filter((t) => t.status === 'completed');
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
              className="active:scale-95 transition-transform shrink-0"
            >
              <ApnaNilLogo size={40} />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-[20px] sm:text-[22px] font-extrabold tracking-tight text-[#0E0E12] leading-tight truncate">
              ApnaNil: GATE 2027
            </h1>
            <p className="text-[12px] text-[#84889C] font-medium truncate">
              {profile.targetRank} • {syllabusPct}% ({masteredCount}/{totalSubtopics}) ready
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open Settings"
          className="h-10 pl-3 pr-2 rounded-full bg-white border border-black/[0.05] shadow-pill flex items-center gap-2 active:scale-95 transition-transform shrink-0"
        >
          <LayoutGrid className="w-4 h-4 text-[#2B2D38]" strokeWidth={1.75} />
          <span className="min-w-[24px] h-6 px-1.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[12px] font-bold flex items-center justify-center tabular-nums">
            {completedTests.length}
          </span>
        </button>
      </header>

      {/* Soft Pill Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar flex-nowrap -mx-4 px-4 after:content-[''] after:w-2 after:shrink-0">
        <button
          type="button"
          onClick={() => setPillTab('sprint')}
          className={`h-9 px-3.5 rounded-full text-[13px] font-semibold flex items-center gap-2 shrink-0 whitespace-nowrap transition-colors ${
            pillTab === 'sprint'
              ? 'bg-[#FCECF4] text-[#0E0E12] border border-[#EA36A5]/20'
              : 'bg-white text-[#2B2D38] border border-black/[0.05]'
          }`}
        >
          {pillTab === 'sprint' && (
            <span className="w-1.5 h-1.5 rounded-full bg-[#EA36A5]" />
          )}
          50-Day Sprint
        </button>

        <button
          type="button"
          onClick={() => setPillTab('checklist')}
          className={`h-9 pl-3.5 pr-2.5 rounded-full text-[13px] font-semibold flex items-center gap-2 shrink-0 whitespace-nowrap transition-colors ${
            pillTab === 'checklist'
              ? 'bg-[#ECECFD] text-[#0E0E12] border border-[#3A42F8]/20'
              : 'bg-white text-[#2B2D38] border border-black/[0.05]'
          }`}
        >
          12-Subject Mastery
          <span className="px-1.5 py-0.5 rounded-full bg-[#F4F5FA] text-[11px] font-bold text-[#84889C] tabular-nums">
            12
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenPersonalization}
          className="h-9 px-3.5 rounded-full bg-white text-[#2B2D38] border border-black/[0.05] text-[12.5px] font-semibold shrink-0 whitespace-nowrap hover:bg-[#F4F5FA]"
        >
          {profile.focusSubject}
        </button>
      </div>

      {pillTab === 'sprint' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left / Top Bento + Actions */}
          <div className="lg:col-span-6 space-y-4">
            {/* 2x2 Pastel Bento Cards (100% Real-Time Data Only) */}
            <div className="swiss-card p-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div className="bento-tile bg-[#FCECF4] p-3.5">
                  <p className="text-[12px] font-semibold text-[#2B2D38]">Day</p>
                  <p className="text-[22px] font-extrabold tracking-tight text-[#0E0E12] mt-1 tabular-nums">
                    {profile.sprintDay} / 50
                  </p>
                  <p className="text-[11px] text-[#84889C] mt-1">Sprint tracker</p>
                </div>

                <div className="bento-tile bg-[#ECECFD] p-3.5">
                  <p className="text-[12px] font-semibold text-[#2B2D38]">
                    Accuracy
                  </p>
                  <p className="text-[22px] font-extrabold tracking-tight text-[#0E0E12] mt-1 tabular-nums">
                    {avgAccuracy !== null ? `${avgAccuracy}%` : '—'}
                  </p>
                  <p className="text-[11px] text-[#84889C] mt-1 tabular-nums">
                    {completedTests.length} tests attempted
                  </p>
                </div>

                <div className="bento-tile bg-[#EBF4FF] p-3.5">
                  <p className="text-[12px] font-semibold text-[#2B2D38]">
                    PYQ Streak
                  </p>
                  <p className="text-[22px] font-extrabold tracking-tight text-[#0E0E12] mt-1 tabular-nums">
                    {profile.streakCount}
                  </p>
                  <p className="text-[11px] text-[#84889C] mt-1">
                    {profile.streakCount > 0 ? 'Active streak' : 'Start today'}
                  </p>
                </div>

                <div className="bento-tile bg-[#F4F5FA] p-3.5">
                  <p className="text-[12px] font-semibold text-[#2B2D38]">
                    Solved PYQs
                  </p>
                  <p className="text-[22px] font-extrabold tracking-tight text-[#0E0E12] mt-1 tabular-nums">
                    {solvedPyqsCount}
                  </p>
                  <p className="text-[11px] text-[#84889C] mt-1">
                    Verified archive
                  </p>
                </div>
              </div>
            </div>

            {/* Pitch-black Launch Daily GATE Test Card */}
            <button
              type="button"
              onClick={onLaunchDailyTest}
              className="w-full rounded-[26px] bg-[#0B0B0F] text-white p-5 text-left flex items-end justify-between active:scale-[0.99] transition-transform shadow-soft"
            >
              <div>
                <p className="text-[11.5px] font-medium text-white/65">
                  IIT Madras CBT Arena:
                </p>
                <p className="text-[17px] font-bold tracking-tight mt-0.5">
                  Launch Daily GATE Test
                </p>
                <p className="text-[11.5px] text-white/65 mt-1">
                  {profile.weakSubjects[0] || profile.focusSubject || 'Operating Systems'} • 5Q fast CBT
                </p>
              </div>
              <span className="w-9 h-9 rounded-full bg-[#FCECF4] text-[#0E0E12] text-[12px] font-extrabold flex items-center justify-center tabular-nums shrink-0">
                5Q
              </span>
            </button>

            {/* Lavender Resume Revision / Mistake Bucket Card */}
            <button
              type="button"
              onClick={onResumeMistakes}
              className="w-full rounded-[26px] bg-[#ECECFD] p-5 text-left flex items-end justify-between active:scale-[0.99] transition-transform"
            >
              <div>
                <p className="text-[11.5px] font-medium text-[#2B2D38]/75">
                  Active Recall:
                </p>
                <p className="text-[16px] font-bold tracking-tight text-[#0E0E12] mt-0.5">
                  Resume Revision / Mistake Bucket
                </p>
                <p className="text-[11.5px] text-[#84889C] mt-1 flex items-center gap-1.5">
                  <RotateCcw className="w-3.5 h-3.5 text-[#3A42F8]" />
                  {wrongBankCount > 0
                    ? `${wrongBankCount} flagged mistakes ready for retake`
                    : 'No mistakes logged yet — solve PYQs or a test'}
                </p>
              </div>
              <span className="w-9 h-9 rounded-full bg-white text-[#0E0E12] text-[12px] font-extrabold flex items-center justify-center tabular-nums shrink-0 shadow-sm">
                {wrongBankCount}
              </span>
            </button>
          </div>

          {/* Right / Bottom Accuracy Timeline + Quick Mastery Preview */}
          <div className="lg:col-span-6 space-y-4">
            <div className="swiss-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[19px] font-extrabold tracking-tight text-[#0E0E12]">
                  Accuracy Timeline
                </h2>
                <span className="text-[11.5px] font-semibold text-[#84889C]">
                  {completedTests.length > 0 ? 'Real Mon–Sun' : '0 tests yet'}
                </span>
              </div>
              <SparklineChart data={weeklyAccuracy} />
            </div>

            {/* Interactive 12-Subject Quick Preview */}
            <div className="swiss-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-[16px] font-bold tracking-tight text-[#0E0E12]">
                    12-Subject 8-Stage Mastery
                  </h2>
                  <p className="text-[12px] text-[#84889C]">
                    Tap any stage badge to advance: Not Started → Mastered
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPillTab('checklist')}
                  className="px-3 py-1 rounded-full bg-[#F4F5FA] text-[11.5px] font-bold text-[#3A42F8] shrink-0"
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
        <div className="swiss-card p-4 space-y-2.5">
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
    <div className="rounded-[20px] bg-[#F4F5FA]/75 border border-black/[0.04] overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        className="w-full px-3.5 py-3 flex items-center justify-between text-left"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="px-2.5 py-1 rounded-full bg-white text-[11px] font-bold text-[#0E0E12] border border-black/[0.04] shrink-0">
            {subject.weightage}
          </span>
          <div className="min-w-0">
            <p className="text-[13.5px] font-bold text-[#0E0E12] truncate">
              {subject.name}
            </p>
            <p className="text-[11px] text-[#84889C] tabular-nums">
              {mastered}/{subject.topics.length} mastered/revision • {subject.pyqTargetCount}Q blueprint
            </p>
          </div>
        </div>
        {isOpen ? (
          <ChevronUp className="w-4 h-4 text-[#84889C] shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-[#84889C] shrink-0" />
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
                    className="rounded-[14px] bg-white p-2.5 border border-black/[0.04] flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onAskAi(topic)}
                      className="text-left min-w-0 flex-1 hover:text-[#3A42F8] transition-colors"
                    >
                      <p className="text-[12.5px] font-semibold text-[#0E0E12] truncate">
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
                          <option
                            key={st}
                            value={st}
                            className="bg-white text-[#0E0E12]"
                          >
                            {st}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => onCycleStage(topic, currentStage)}
                        title="Advance stage"
                        className="w-7 h-7 rounded-full bg-[#F4F5FA] hover:bg-[#ECECFD] flex items-center justify-center text-[#0E0E12]"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#3A42F8]" />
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
                className="flex-1 h-9 rounded-full bg-[#0B0B0F] text-white text-[12px] font-semibold flex items-center justify-center gap-1.5"
              >
                <Play className="w-3 h-3 fill-white" />
                Test {subject.shortName}
              </button>
              <button
                type="button"
                onClick={() => onAskAi(subject.topics[0])}
                className="flex-1 h-9 rounded-full bg-white border border-black/[0.06] text-[#0E0E12] text-[12px] font-semibold flex items-center justify-center gap-1.5"
              >
                <MessageSquare className="w-3 h-3 text-[#3A42F8]" />
                Study with Nil
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
