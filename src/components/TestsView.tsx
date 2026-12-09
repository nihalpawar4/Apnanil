'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Play,
  RefreshCw,
  Database,
  Check,
  Loader2,
  Clock,
  RotateCcw,
  Trash2,
  ChevronDown,
  ChevronUp,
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
  initialSubTab?: 'create' | 'in_progress' | 'past' | 'bank' | 'review';
  onOpenReview: (testId: string) => void;
  onRetakeWrong: (attempt: TestAttempt) => void;
}

const PRESET_COUNTS = [1, 5, 10, 20, 30, 65] as const;
const DIFFICULTIES: TestDifficulty[] = [
  'Fundamentals',
  'GATE Standard',
  'Hard / Tricky',
  'IIT Tough (AIR 1–10)',
  'Mixed',
];

function mapSubTab(
  raw?: 'create' | 'in_progress' | 'past' | 'bank' | 'review'
): 'create' | 'in_progress' | 'past' {
  if (raw === 'review' || raw === 'past') return 'past';
  if (raw === 'in_progress') return 'in_progress';
  return 'create';
}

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

  const [subTab, setSubTab] = useState<'create' | 'in_progress' | 'past'>(() =>
    mapSubTab(initialSubTab)
  );

  // Create Test Builder State
  const [builderMode, setBuilderMode] = useState<
    'Full Mock' | 'Subject-Wise' | 'Topic-Wise'
  >('Topic-Wise');
  const [subject, setSubject] = useState('Operating Systems');
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [topicsExpanded, setTopicsExpanded] = useState(false);
  const [customTopic, setCustomTopic] = useState('');
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [countInput, setCountInput] = useState<string>('10');
  const [untimed, setUntimed] = useState(false);
  const [difficulty, setDifficulty] = useState<TestDifficulty>('GATE Standard');
  const [mix, setMix] = useState<QuestionType[]>(['MCQ', 'MSQ', 'NAT']);

  useEffect(() => {
    setSubTab(mapSubTab(initialSubTab));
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
    <div className="pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-10 space-y-3.5 max-w-full min-w-0">
      <header className="pt-2">
        <h1 className="text-[22px] font-extrabold tracking-tight text-[#0E0E12]">
          GATE Tests
        </h1>
        <p className="text-[12.5px] text-[#84889C]">
          Custom 1–65Q CBT mocks, pause &amp; resume, and post-test analysis
        </p>
      </header>

      {/* Active Background Test Generation Banner */}
      {activeTestGenJobs.length > 0 && (
        <div className="space-y-2">
          {activeTestGenJobs.map((job) => (
            <div
              key={job.id}
              className="rounded-2xl bg-[#ECECFD] border border-[#3A42F8]/20 px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Loader2 className="w-4 h-4 animate-spin text-[#3A42F8] shrink-0" />
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-[#0E0E12] truncate">
                    {job.title}
                  </p>
                  <p className="text-[11.5px] text-[#3A42F8] font-semibold tabular-nums">
                    Creating unique questions · {job.completedCount}/{job.totalCount}
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-xl bg-white text-[#3A42F8] text-[11px] font-extrabold tabular-nums shrink-0">
                {job.progressPercent}%
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Clean 3-Tab Segmented Control (Create | In Progress | Past) */}
      <div className="bg-white/80 p-1 rounded-2xl border border-[#EAEBF4] grid grid-cols-3 gap-1">
        {(
          [
            { id: 'create', label: 'Create', count: null },
            { id: 'in_progress', label: 'In Progress', count: inProgressTests.length },
            { id: 'past', label: 'Past', count: submittedTests.length },
          ] as const
        ).map((t) => {
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`h-9 px-2 rounded-xl text-[12px] sm:text-[12.5px] font-semibold flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
                active
                  ? 'bg-[#0E0E12] text-white shadow-sm'
                  : 'text-[#62667A] hover:text-[#0E0E12]'
              }`}
            >
              <span>{t.label}</span>
              {t.count !== null && (
                <span
                  className={`text-[11px] font-bold tabular-nums ${
                    active ? 'text-white/70' : 'text-[#84889C]'
                  }`}
                >
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 1. Create Test Builder */}
      {subTab === 'create' && (
        <div className="space-y-3 min-w-0">
          <div className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-4 sm:p-5 space-y-4 min-w-0">
            {/* Mode Segmented Grid */}
            <div className="bg-[#F4F5FA] p-1 rounded-2xl grid grid-cols-3 gap-1">
              {(['Full Mock', 'Subject-Wise', 'Topic-Wise'] as const).map((m) => {
                const active = builderMode === m;
                const shortLabel =
                  m === 'Full Mock'
                    ? 'Full Mock'
                    : m === 'Subject-Wise'
                      ? 'Subject'
                      : 'Topic';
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
                    className={`h-9 rounded-xl text-[12px] font-semibold transition-all ${
                      active
                        ? 'bg-white text-[#0E0E12] shadow-sm'
                        : 'text-[#62667A]'
                    }`}
                  >
                    {shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Question Count + Timer + Clean Preset Grid */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="custom-q-count"
                  className="text-[12px] font-semibold text-[#84889C]"
                >
                  Questions (1–65)
                </label>
                <button
                  type="button"
                  onClick={() => setUntimed(!untimed)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${
                    untimed
                      ? 'bg-[#FCECF4] text-[#9F1764]'
                      : 'bg-[#F4F5FA] text-[#2B2D38]'
                  }`}
                >
                  <Clock className="w-3 h-3" />
                  {untimed ? 'Untimed' : `${computedMinutes}m Timer`}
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
                  className="w-20 h-10 px-2 rounded-xl bg-[#F4F5FA] border border-black/[0.06] text-[15px] font-extrabold text-[#0E0E12] outline-none tabular-nums text-center shrink-0"
                />
                <div className="flex-1 grid grid-cols-6 gap-1">
                  {PRESET_COUNTS.map((n) => {
                    const active = questionCount === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setValidCount(n)}
                        className={`h-10 rounded-xl text-[12px] font-bold tabular-nums transition-colors ${
                          active
                            ? 'bg-[#ECECFD] text-[#3A42F8]'
                            : 'bg-[#F4F5FA] text-[#2B2D38]'
                        }`}
                      >
                        {n}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Clean Dropdown Grid for Subject & Difficulty */}
            <div
              className={`grid gap-2.5 ${
                builderMode !== 'Full Mock' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {builderMode !== 'Full Mock' && (
                <div>
                  <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                    Subject
                  </label>
                  <select
                    value={subject}
                    onChange={(e) => {
                      setSubject(e.target.value);
                      setSelectedTopics([]);
                    }}
                    className="w-full h-10 px-3 rounded-xl bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                  >
                    {GATE_CSE_2027_SUBJECTS.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name} ({s.weightage})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                  Difficulty
                </label>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as TestDifficulty)}
                  className="w-full h-10 px-3 rounded-xl bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                >
                  {DIFFICULTIES.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Collapsible Subtopic Picker + Custom Topic (Topic-Wise Mode) */}
            {builderMode === 'Topic-Wise' && subjectObj && (
              <div className="space-y-2.5 pt-0.5">
                <div className="rounded-xl bg-[#F4F5FA] p-2.5 space-y-2">
                  <button
                    type="button"
                    onClick={() => setTopicsExpanded((v) => !v)}
                    className="w-full flex items-center justify-between text-[12.5px] font-semibold text-[#0E0E12] px-1"
                  >
                    <span>
                      Syllabus Subtopics (
                      {selectedTopics.length > 0
                        ? `${selectedTopics.length} selected`
                        : 'All topics'}
                      )
                    </span>
                    {topicsExpanded ? (
                      <ChevronUp className="w-4 h-4 text-[#84889C]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#84889C]" />
                    )}
                  </button>

                  {topicsExpanded && (
                    <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                      {subjectObj.topics.map((t) => {
                        const active = selectedTopics.includes(t);
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => toggleTopic(t)}
                            className={`px-3 py-2 rounded-lg text-[11.5px] font-semibold text-left flex items-center justify-between gap-2 transition-colors ${
                              active
                                ? 'bg-[#0E0E12] text-white'
                                : 'bg-white text-[#2B2D38]'
                            }`}
                          >
                            <span className="truncate">{t.split(':')[0]}</span>
                            {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                    Custom Micro-Topic (Optional)
                  </label>
                  <input
                    type="text"
                    value={customTopic}
                    onChange={(e) => setCustomTopic(e.target.value)}
                    placeholder="e.g., Belady's Anomaly or LL(1) Parsing"
                    className="w-full h-10 px-3 rounded-xl bg-[#F4F5FA] text-[13px] text-[#0E0E12] placeholder:text-[#84889C] outline-none"
                  />
                </div>
              </div>
            )}

            {/* Question Format 3-Tile Grid */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[12px] font-semibold text-[#84889C]">
                  Question Format
                </label>
                <button
                  type="button"
                  onClick={() => setMix(['MCQ', 'MSQ', 'NAT'])}
                  className="text-[11px] font-semibold text-[#3A42F8]"
                >
                  Select All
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
                      className={`h-10 rounded-xl text-[12.5px] font-bold flex items-center justify-center gap-1.5 border ${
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
              className="w-full h-12 rounded-2xl bg-[#0B0B0F] text-white font-semibold text-[14px] flex items-center justify-center gap-2 active:scale-[0.99] transition-transform"
            >
              <Play className="w-4 h-4 fill-white" />
              Launch {questionCount}-Q Exam ({untimed ? 'Untimed' : `${computedMinutes}m`})
            </button>
          </div>

          {/* Compact Zero-Cost Saved Bank Drill Bar */}
          {questionBank.length > 0 && (
            <div className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#EBF4FF] text-[#3A42F8] flex items-center justify-center shrink-0">
                  <Database className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[13.5px] font-bold text-[#0E0E12] truncate">
                    Saved Bank Drill
                  </p>
                  <p className="text-[11.5px] text-[#84889C] truncate">
                    {questionBank.length} saved questions ready offline
                  </p>
                </div>
              </div>

              <button
                type="button"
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
                className="h-9 px-3.5 rounded-xl bg-[#F4F5FA] hover:bg-[#ECECFD] text-[#3A42F8] text-[12px] font-semibold shrink-0"
              >
                Start ({Math.min(20, questionBank.length)}Q)
              </button>
            </div>
          )}
        </div>
      )}

      {/* 2. In Progress Tests */}
      {subTab === 'in_progress' && (
        <div className="space-y-3 min-w-0">
          {inProgressTests.length === 0 ? (
            <div className="bg-white rounded-[24px] border border-black/[0.04] p-6 text-center text-[13px] text-[#84889C]">
              No paused tests right now. Use Save &amp; Exit inside an active exam to
              pause and resume anytime.
            </div>
          ) : (
            inProgressTests.map((attempt) => {
              const answeredCount = Object.keys(attempt.answers || {}).length;
              const totalQs = attempt.questions.length || attempt.totalQuestions;
              const remLabel = attempt.remainingSec
                ? `${formatTimerMMSS(attempt.remainingSec)} left`
                : 'Untimed';
              return (
                <div
                  key={attempt.id}
                  className="bg-white rounded-[24px] border border-[#3A42F8]/15 shadow-sm p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11.5px] font-semibold text-[#3A42F8]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#3A42F8]" />
                        <span>
                          Paused · {answeredCount}/{totalQs} answered · {remLabel}
                        </span>
                      </div>
                      <p className="text-[14.5px] font-bold text-[#0E0E12] truncate mt-0.5">
                        {attempt.title}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => discardTestAttempt(attempt.id)}
                      aria-label="Discard paused test"
                      className="w-8 h-8 rounded-xl bg-[#F4F5FA] hover:bg-[#FCECF4] text-[#84889C] hover:text-[#9F1764] flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => resumeInProgressAttempt(attempt)}
                      className="h-9 px-4 rounded-xl bg-[#0B0B0F] text-white text-[12px] font-semibold inline-flex items-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-white" />
                      Resume Test
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 3. Past Tests / Review */}
      {subTab === 'past' && (
        <div className="space-y-3 min-w-0">
          {submittedTests.length === 0 ? (
            <div className="bg-white rounded-[24px] border border-black/[0.04] p-6 text-center text-[13px] text-[#84889C]">
              No completed tests yet. Create a test or launch a timed PYQ drill from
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
                (q) =>
                  !isKeyPendingQuestion(q) &&
                  !isQuestionCorrect(q, attempt.answers[q.id])
              ).length;

              return (
                <div
                  key={attempt.id}
                  className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-4 space-y-2.5 min-w-0"
                >
                  <button
                    type="button"
                    onClick={() => onOpenReview(attempt.id)}
                    className="w-full text-left space-y-1"
                  >
                    <div className="flex items-center gap-2 text-[11.5px] font-semibold text-[#84889C]">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          isEvaluating ? 'bg-[#3A42F8] animate-pulse' : 'bg-[#177A48]'
                        }`}
                      />
                      <span className="truncate tabular-nums">
                        {isEvaluating
                          ? `Checking ${pct}% (${evalDone}/${evalTotal})`
                          : `Score ${attempt.score}/${attempt.maxScore} · ${attempt.accuracy}% Accuracy · ${attempt.totalQuestions} Qs`}
                      </span>
                    </div>
                    <p className="text-[14.5px] font-bold text-[#0E0E12] truncate">
                      {attempt.title}
                    </p>
                  </button>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {isEvaluating && !isActivelyRunning && (
                      <button
                        type="button"
                        onClick={() => startPyqEvaluationJob(attempt, pyqSolutions)}
                        className="h-9 px-3.5 rounded-xl bg-[#0B0B0F] text-white text-[12px] font-semibold inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Resume Check
                      </button>
                    )}
                    {!isEvaluating && wrongCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onRetakeWrong(attempt)}
                        className="h-9 px-3.5 rounded-xl bg-[#FCECF4] text-[#9F1764] text-[12px] font-semibold inline-flex items-center gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Retake ({wrongCount})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenReview(attempt.id)}
                      className="h-9 px-3.5 rounded-xl bg-[#F4F5FA] hover:bg-[#ECECFD] text-[#3A42F8] text-[12px] font-semibold"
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
    </div>
  );
};
