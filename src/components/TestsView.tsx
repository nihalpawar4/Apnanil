'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Play,
  RefreshCw,
  Database,
  Check,
  Sparkles,
  Loader2,
  Clock,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { QuestionType, TestAttempt, TestConfig, TestDifficulty } from '@/types';
import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import {
  formatTimerMMSS,
  isKeyPendingQuestion,
  isQuestionCorrect,
} from '@/lib/scoring';
import { useBackgroundJobs } from '@/context/BackgroundJobsContext';

interface TestsViewProps {
  initialSubTab?: 'create' | 'bank' | 'review';
  onOpenReview: (testId: string) => void;
  onRetakeWrong: (attempt: TestAttempt) => void;
}

const PRESET_COUNTS = [1, 2, 5, 10, 20, 30, 65] as const;
const DIFFICULTIES: TestDifficulty[] = [
  'Fundamentals',
  'GATE Standard',
  'Hard / Tricky',
  'IIT Tough (AIR 1–10)',
  'Mixed',
];

export const TestsView: React.FC<TestsViewProps> = ({
  initialSubTab = 'create',
  onOpenReview,
  onRetakeWrong,
}) => {
  const {
    questionBank,
    tests,
    evaluatingTestIds,
    jobs,
    startTestGenerationJob,
    startPreloadedTest,
    resumeInProgressAttempt,
    discardTestAttempt,
    startPyqEvaluationJob,
    pyqSolutions,
  } = useBackgroundJobs();

  const [subTab, setSubTab] = useState<'create' | 'bank' | 'review'>(initialSubTab);

  // Create Test Builder State
  const [builderMode, setBuilderMode] = useState<
    'Full Mock' | 'Subject-Wise' | 'Topic-Wise'
  >('Topic-Wise');
  const [subject, setSubject] = useState('Operating Systems');
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [customTopic, setCustomTopic] = useState('');
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [countInput, setCountInput] = useState<string>('10');
  const [untimed, setUntimed] = useState(false);
  const [difficulty, setDifficulty] = useState<TestDifficulty>('GATE Standard');
  const [mix, setMix] = useState<QuestionType[]>(['MCQ', 'MSQ', 'NAT']);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const inProgressTests = useMemo(
    () => tests.filter((t) => t.status === 'in_progress'),
    [tests]
  );

  const submittedTests = useMemo(
    () => tests.filter((t) => t.status !== 'in_progress'),
    [tests]
  );

  const activeTestGenJobs = useMemo(
    () => jobs.filter((j) => j.type === 'test_generation' && j.status === 'running'),
    [jobs]
  );

  const subjectObj = GATE_CSE_2027_SUBJECTS.find((s) => s.name === subject);

  const setValidCount = (rawVal: number) => {
    const clamped = Math.min(65, Math.max(1, Math.round(rawVal) || 1));
    setQuestionCount(clamped);
    setCountInput(String(clamped));
  };

  const toggleTopic = (t: string) => {
    setSelectedTopics((prev) =>
      prev.includes(t) ? prev.filter((item) => item !== t) : [...prev, t]
    );
  };

  const toggleMix = (t: QuestionType) => {
    setMix((prev) =>
      prev.includes(t)
        ? prev.length > 1
          ? prev.filter((i) => i !== t)
          : prev
        : [...prev, t]
    );
  };

  const computedMinutes = Math.max(3, questionCount * 3);

  const handleLaunchAiTest = () => {
    const finalCount = Math.min(65, Math.max(1, Number(countInput) || questionCount));
    const resolvedSubject =
      builderMode === 'Full Mock' ? 'All Subjects (Full Mock)' : subject;
    const resolvedTopic =
      customTopic.trim() ||
      selectedTopics.join(', ') ||
      (builderMode === 'Full Mock'
        ? 'Official GATE CSE 2027 Pattern'
        : 'All Topics (High-Yield Mix)');

    const cfg: TestConfig = {
      mode: builderMode,
      title:
        builderMode === 'Full Mock'
          ? `GATE 2027 Mock (${finalCount}Q)`
          : `${resolvedSubject} (${finalCount}Q)`,
      subject: resolvedSubject,
      topic: resolvedTopic,
      selectedTopics,
      customTopic: customTopic.trim(),
      difficulty,
      questionCount: finalCount,
      questionMix: mix,
      durationMinutes: computedMinutes,
      untimed,
    };
    startTestGenerationJob(cfg, { openArena: true });
  };

  return (
    <div className="pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-10 space-y-4 max-w-full min-w-0">
      <header className="pt-2">
        <h1 className="text-[22px] font-extrabold tracking-tight text-[#0E0E12]">
          GATE Tests &amp; Evaluation
        </h1>
        <p className="text-[12.5px] text-[#84889C]">
          Build 1–65Q non-repeating tests, pause &amp; resume anytime, or review past scores
        </p>
      </header>

      {/* Active Background Test Generation Status */}
      {activeTestGenJobs.length > 0 && (
        <div className="space-y-2">
          {activeTestGenJobs.map((job) => (
            <div
              key={job.id}
              className="rounded-[22px] bg-[#ECECFD] border border-[#3A42F8]/20 px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Loader2 className="w-4 h-4 animate-spin text-[#3A42F8] shrink-0" />
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-[#0E0E12] truncate">
                    {job.title}
                  </p>
                  <p className="text-[11.5px] text-[#3A42F8] font-semibold tabular-nums">
                    Generating unique questions • {job.progressPercent}% ({job.completedCount}/
                    {job.totalCount})
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-white text-[#3A42F8] text-[11px] font-extrabold tabular-nums shrink-0">
                {job.progressPercent}%
              </span>
            </div>
          ))}
        </div>
      )}

      {/* In Progress — Resume Section (Always visible when paused tests exist) */}
      {inProgressTests.length > 0 && (
        <div className="space-y-2.5">
          {inProgressTests.map((attempt) => {
            const answeredCount = Object.keys(attempt.answers || {}).length;
            const totalQs = attempt.questions.length || attempt.totalQuestions;
            const remLabel = attempt.remainingSec
              ? `${formatTimerMMSS(attempt.remainingSec)} left`
              : 'Untimed';
            return (
              <div
                key={attempt.id}
                className="swiss-card p-4 border border-[#3A42F8]/15 bg-[#FAF9FE] flex items-center justify-between gap-3 flex-wrap"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[10.5px] font-extrabold">
                      In Progress — Paused
                    </span>
                    <p className="text-[14.5px] font-bold text-[#0E0E12] truncate">
                      {attempt.title}
                    </p>
                  </div>
                  <p className="text-[12px] text-[#84889C] mt-0.5 tabular-nums">
                    {answeredCount}/{totalQs} answered • {remLabel}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => resumeInProgressAttempt(attempt)}
                    className="h-9 px-4 rounded-full bg-[#0B0B0F] text-white text-[12px] font-bold flex items-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5 fill-white" />
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={() => discardTestAttempt(attempt.id)}
                    aria-label="Discard paused test"
                    className="w-9 h-9 rounded-full bg-[#FCECF4] text-[#9F1764] flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Sub-Tab Switcher (Pure Tests Controls Only) */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar flex-nowrap -mx-4 px-4 after:content-[''] after:w-2 after:shrink-0">
        {[
          { id: 'create', label: 'Create Test' },
          { id: 'review', label: `Past Tests & Review (${submittedTests.length})` },
          { id: 'bank', label: `Saved Bank (${questionBank.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as typeof subTab)}
            className={`h-9 px-3.5 rounded-full text-[12.5px] font-semibold shrink-0 whitespace-nowrap transition-colors ${
              subTab === t.id
                ? 'bg-[#0B0B0F] text-white'
                : 'bg-white text-[#2B2D38] border border-black/[0.06]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. Create Test Builder */}
      {subTab === 'create' && (
        <div className="swiss-card p-5 space-y-5 min-w-0">
          <div className="grid grid-cols-3 gap-2">
            {(['Full Mock', 'Subject-Wise', 'Topic-Wise'] as const).map((m) => {
              const active = builderMode === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setBuilderMode(m);
                    if (m === 'Full Mock') {
                      setSubject('All Subjects (Full Mock)');
                      setSelectedTopics([]);
                      setValidCount(65);
                    } else if (subject === 'All Subjects (Full Mock)') {
                      setSubject('Operating Systems');
                      setValidCount(10);
                    }
                  }}
                  className={`h-11 rounded-[18px] text-[12.5px] font-bold border transition-colors ${
                    active
                      ? 'bg-[#0B0B0F] text-white border-[#0B0B0F]'
                      : 'bg-[#F4F5FA] text-[#0E0E12] border-transparent hover:bg-[#ECECFD]'
                  }`}
                >
                  {m}
                </button>
              );
            })}
          </div>

          {/* Exact Number of Questions 1–65 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label
                htmlFor="custom-q-count"
                className="text-[12.5px] font-bold text-[#0E0E12]"
              >
                Number of Questions (1–65)
              </label>
              <button
                type="button"
                onClick={() => setUntimed(!untimed)}
                className={`h-7 px-3 rounded-full text-[11px] font-bold flex items-center gap-1 border ${
                  untimed
                    ? 'bg-[#FCECF4] text-[#9F1764] border-[#EA36A5]/25'
                    : 'bg-[#EBF4FF] text-[#2648B8] border-[#3A42F8]/20'
                }`}
              >
                <Clock className="w-3 h-3" />
                {untimed ? 'Untimed Practice' : `${computedMinutes} mins timer`}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                id="custom-q-count"
                type="number"
                min={1}
                max={65}
                value={countInput}
                onChange={(e) => {
                  setCountInput(e.target.value);
                  const parsed = Number(e.target.value);
                  if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 65) {
                    setQuestionCount(Math.round(parsed));
                  }
                }}
                onBlur={() => setValidCount(Number(countInput))}
                className="w-24 h-11 px-3.5 rounded-[16px] bg-[#F4F5FA] border border-black/[0.06] text-[16px] font-extrabold text-[#0E0E12] outline-none tabular-nums text-center shrink-0"
              />
              <div className="flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {PRESET_COUNTS.map((n) => {
                  const active = questionCount === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setValidCount(n)}
                      className={`h-9 min-w-[38px] px-2.5 rounded-full text-[12px] font-bold shrink-0 tabular-nums transition-colors ${
                        active
                          ? 'bg-[#ECECFD] text-[#3A42F8] ring-1 ring-[#3A42F8]'
                          : 'bg-[#F4F5FA] text-[#2B2D38] hover:bg-[#ECECFD]/60'
                      }`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {builderMode !== 'Full Mock' && (
            <div className="space-y-3">
              <div>
                <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                  GATE CSE 2027 Subject
                </label>
                <select
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    setSelectedTopics([]);
                  }}
                  className="w-full h-11 px-3.5 rounded-[16px] bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                >
                  {GATE_CSE_2027_SUBJECTS.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name} ({s.weightage})
                    </option>
                  ))}
                </select>
              </div>

              {builderMode === 'Topic-Wise' && subjectObj && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[12px] font-semibold text-[#84889C]">
                      Select Subtopics ({selectedTopics.length || 'All'} selected)
                    </label>
                    {selectedTopics.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedTopics([])}
                        className="text-[11px] font-bold text-[#3A42F8]"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {subjectObj.topics.map((t) => {
                      const active = selectedTopics.includes(t);
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => toggleTopic(t)}
                          className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold border text-left transition-colors ${
                            active
                              ? 'bg-[#0B0B0F] text-white border-[#0B0B0F]'
                              : 'bg-[#F4F5FA] text-[#2B2D38] border-transparent hover:bg-[#ECECFD]'
                          }`}
                        >
                          {t.split(':')[0]}
                        </button>
                      );
                    })}
                  </div>

                  <div>
                    <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                      Optional Custom Micro-Topic / Concept
                    </label>
                    <input
                      type="text"
                      value={customTopic}
                      onChange={(e) => setCustomTopic(e.target.value)}
                      placeholder="e.g., Belady's Anomaly & Thrashing or LL(1) Parsing Tables"
                      className="w-full h-11 px-3.5 rounded-[16px] bg-[#F4F5FA] text-[13px] text-[#0E0E12] placeholder:text-[#84889C] outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Difficulty Selector */}
          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-[#84889C] block">
              Difficulty Level
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DIFFICULTIES.map((lvl) => {
                const active = difficulty === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setDifficulty(lvl)}
                    className={`h-9 px-3 rounded-full text-[11.5px] font-bold border transition-colors ${
                      active
                        ? 'bg-[#FCECF4] text-[#9F1764] border-[#EA36A5]/30'
                        : 'bg-[#F4F5FA] text-[#2B2D38] border-transparent'
                    }`}
                  >
                    {lvl}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Question Format */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[12px] font-semibold text-[#84889C]">
                Question Format
              </label>
              <button
                type="button"
                onClick={() => setMix(['MCQ', 'MSQ', 'NAT'])}
                className="text-[11px] font-bold text-[#3A42F8]"
              >
                Mixed (All 3)
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(['MCQ', 'MSQ', 'NAT'] as QuestionType[]).map((t) => {
                const selected = mix.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => toggleMix(t)}
                    className={`h-10 rounded-full text-[13px] font-bold flex items-center justify-center gap-1.5 border ${
                      selected
                        ? 'bg-[#ECECFD] text-[#3A42F8] border-[#3A42F8]/25'
                        : 'bg-[#F4F5FA] text-[#84889C] border-transparent'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5" />}
                    {t}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={handleLaunchAiTest}
            className="w-full h-12 rounded-full bg-[#0B0B0F] text-white font-semibold text-[14px] flex items-center justify-center gap-2 active:scale-[0.99] transition-transform"
          >
            <Play className="w-4 h-4 fill-white" />
            Launch {questionCount}-Q CBT Exam ({untimed ? 'Untimed' : `${computedMinutes}m`})
          </button>
        </div>
      )}

      {/* 2. Past Tests / Review Live List */}
      {subTab === 'review' && (
        <div className="space-y-2.5 min-w-0">
          {submittedTests.length === 0 ? (
            <div className="swiss-card p-6 text-center text-[13px] text-[#84889C]">
              No completed tests yet. Create a test above or launch a timed PYQ drill from
              the PYQs tab.
            </div>
          ) : (
            submittedTests.map((attempt) => {
              const isEvaluating = attempt.evaluationStatus === 'evaluating';
              const isActivelyRunning = Boolean(evaluatingTestIds?.has(attempt.id));
              const evalDone = attempt.evaluatedCount ?? 0;
              const evalTotal = attempt.totalToEvaluate ?? attempt.totalQuestions;
              const pct =
                evalTotal > 0 ? Math.min(100, Math.round((evalDone / evalTotal) * 100)) : 0;
              const wrongCount = attempt.questions.filter(
                (q) => !isKeyPendingQuestion(q) && !isQuestionCorrect(q, attempt.answers[q.id])
              ).length;

              return (
                <div
                  key={attempt.id}
                  className="swiss-card p-4 flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => onOpenReview(attempt.id)}
                    className="text-left min-w-0 flex-1"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-[14.5px] font-bold text-[#0E0E12] truncate">
                        {attempt.title}
                      </p>
                      {isEvaluating ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[10.5px] font-bold flex items-center gap-1 animate-pulse">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Checking {pct}% ({evalDone}/{evalTotal})
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#E7F8EE] text-[#177A48] text-[10.5px] font-bold">
                          Result Ready • {attempt.score}/{attempt.maxScore}
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-[#84889C] mt-0.5 tabular-nums">
                      {isEvaluating
                        ? `Background grading active • ${attempt.totalQuestions} Qs`
                        : `Accuracy ${attempt.accuracy}% • ${attempt.totalQuestions} Qs`}
                    </p>
                  </button>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isEvaluating && !isActivelyRunning && (
                      <button
                        type="button"
                        onClick={() => startPyqEvaluationJob(attempt, pyqSolutions)}
                        className="h-9 px-3.5 rounded-full bg-[#0B0B0F] text-white text-[11.5px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Resume
                      </button>
                    )}
                    {!isEvaluating && wrongCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onRetakeWrong(attempt)}
                        className="h-9 px-3.5 rounded-full bg-[#FCECF4] text-[#9F1764] text-[11.5px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Retake ({wrongCount})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenReview(attempt.id)}
                      className="h-9 px-3.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[11.5px] font-bold whitespace-nowrap"
                    >
                      Review
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 3. Saved Bank Revision Test */}
      {subTab === 'bank' && (
        <div className="swiss-card p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-full bg-[#EBF4FF] text-[#3A42F8] flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-[#0E0E12]">
                Zero-API Saved Bank Revision Test
              </h2>
              <p className="text-[12px] text-[#84889C]">
                {questionBank.length} questions stored in your Question Bank
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={questionBank.length === 0}
            onClick={() => {
              const slice = questionBank.slice(0, 20);
              startPreloadedTest(
                {
                  mode: 'Saved Bank Revision',
                  title: `Saved Bank Revision (${slice.length}Q)`,
                  subject: 'Saved Bank',
                  topic: 'Bookmarked PYQs & AI Practice',
                  questionCount: slice.length,
                  questionMix: ['MCQ', 'MSQ', 'NAT'],
                  durationMinutes: Math.max(5, slice.length * 3),
                },
                slice
              );
            }}
            className="w-full h-11 rounded-full bg-[#0B0B0F] text-white text-[13.5px] font-semibold flex items-center justify-center gap-2 disabled:opacity-40"
          >
            <Sparkles className="w-4 h-4" />
            Start Zero-Cost Revision Test ({Math.min(20, questionBank.length)} Qs)
          </button>
        </div>
      )}
    </div>
  );
};
