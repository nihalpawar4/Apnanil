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
  Layers,
  ShieldAlert,
  Gauge,
  GitCommitHorizontal,
  BookOpen,
  X,
  AlertTriangle,
  Flame,
  Zap,
} from 'lucide-react';
import {
  EliteModeKind,
  InstinctDrillCard,
  InstinctSessionRecord,
  Question,
  QuestionType,
  TestAttempt,
  TestConfig,
  TestDifficulty,
  TrapRecord,
} from '@/types';
import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import { fetchWithFirebaseAuth } from '@/lib/authHeaders';
import { loadGateRPyqs } from '@/lib/pyqLoader';
import { sampleInstinctPyqCards } from '@/lib/instinctHelper';
import { buildTestBlueprint } from '@/lib/testBlueprint';
import {
  formatTimerMMSS,
  isKeyPendingQuestion,
  isQuestionCorrect,
} from '@/lib/scoring';
import {
  COMPLETED_PYQS_UPDATED_EVENT,
  INSTINCT_SESSIONS_UPDATED_EVENT,
  TRAPS_UPDATED_EVENT,
  loadAndSyncTraps,
  loadInstinctSessions,
} from '@/lib/storageService';
import { buildCureTrapsTestConfig } from '@/lib/trapTracker';
import { useBackgroundJobs } from '@/context/BackgroundJobsContext';

interface TestsViewProps {
  initialSubTab?: 'create' | 'in_progress' | 'past' | 'bank' | 'review';
  onOpenReview: (testId: string) => void;
  onRetakeWrong: (attempt: TestAttempt) => void;
  onLaunchInstinctDrill?: (params: {
    subjectLabel: string;
    sourceKind: 'gater_pyqs' | 'ai_iitm';
    cards: InstinctDrillCard[];
  }) => void;
}

const PRESET_COUNTS = [5, 15, 30, 65] as const;
const ELITE_COUNTS = [1, 3, 5, 10, 15] as const;
const DIFFICULTIES: TestDifficulty[] = [
  'Fundamentals',
  'GATE Standard',
  'Hard / Tricky',
  'IIT Tough (AIR 1–10)',
  'Mixed',
];

const HYBRID_PRESETS = [
  {
    label: 'C + COA Cache',
    subA: 'Programming & Data Structures',
    subB: 'Computer Organization & Architecture',
  },
  {
    label: 'OS Paging + Digital',
    subA: 'Operating Systems',
    subB: 'Digital Logic',
  },
  {
    label: 'TOC + Discrete Math',
    subA: 'Theory of Computation',
    subB: 'Discrete Mathematics',
  },
  {
    label: 'DBMS B+ Tree + Disk',
    subA: 'Databases',
    subB: 'Computer Organization & Architecture',
  },
] as const;

const STEP_LOCK_DOMAINS = [
  'Mixed Dry-Run (All Core Domains)',
  'Programming & Data Structures',
  'Operating Systems',
  'Computer Organization & Architecture',
  'Computer Networks',
  'Algorithms',
] as const;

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
  onLaunchInstinctDrill,
}) => {
  const {
    uid,
    notes,
    questionBank,
    tests,
    evaluatingTestIds,
    jobs,
    startTestGenerationJob,
    startPreloadedTest,
    openGeneratedTestNow,
    cancelJob,
    dismissJob,
    clearFailedJobs,
    retryTestJob,
    resumeInProgressAttempt,
    discardTestAttempt,
    startPyqEvaluationJob,
    pyqSolutions,
  } = useBackgroundJobs();

  const [traps, setTraps] = useState<TrapRecord[]>([]);
  const [instinctSessions, setInstinctSessions] = useState<
    InstinctSessionRecord[]
  >([]);

  useEffect(() => {
    let active = true;
    const syncNow = async () => {
      const [syncedTraps, loadedInstinct] = await Promise.all([
        loadAndSyncTraps({ uid, tests, notes }),
        loadInstinctSessions(uid),
      ]);
      if (active) {
        setTraps(syncedTraps);
        setInstinctSessions(loadedInstinct);
      }
    };
    void syncNow();

    const onTrapsUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<TrapRecord[]>)?.detail;
      if (Array.isArray(detail)) setTraps(detail);
      else void syncNow();
    };
    const onPyqUpdated = () => {
      void syncNow();
    };
    const onInstinctUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<InstinctSessionRecord[]>)?.detail;
      if (Array.isArray(detail)) setInstinctSessions(detail);
      else void syncNow();
    };
    window.addEventListener(TRAPS_UPDATED_EVENT, onTrapsUpdated);
    window.addEventListener(COMPLETED_PYQS_UPDATED_EVENT, onPyqUpdated);
    window.addEventListener(INSTINCT_SESSIONS_UPDATED_EVENT, onInstinctUpdated);
    return () => {
      active = false;
      window.removeEventListener(TRAPS_UPDATED_EVENT, onTrapsUpdated);
      window.removeEventListener(COMPLETED_PYQS_UPDATED_EVENT, onPyqUpdated);
      window.removeEventListener(
        INSTINCT_SESSIONS_UPDATED_EVENT,
        onInstinctUpdated
      );
    };
  }, [uid, tests, notes]);

  const activeTraps = useMemo(
    () => traps.filter((t) => t.status === 'active'),
    [traps]
  );
  const curedTraps = useMemo(
    () => traps.filter((t) => t.status === 'cured'),
    [traps]
  );

  const [subTab, setSubTab] = useState<'create' | 'in_progress' | 'past'>(() =>
    mapSubTab(initialSubTab)
  );

  // Selected Mode across Standard, 4 Elite Drills, Cure My Traps, and 25s Instinct Trainer
  const [drillKind, setDrillKind] = useState<EliteModeKind | 'instinct_25s'>(
    'standard'
  );
  const [instinctSubject, setInstinctSubject] = useState('Mixed GATE CSE');
  const [instinctCount, setInstinctCount] = useState<5 | 10>(5);
  const [instinctSource, setInstinctSource] = useState<'gater_pyqs' | 'ai_iitm'>(
    'gater_pyqs'
  );
  const [launchingInstinct, setLaunchingInstinct] = useState(false);
  const [instinctError, setInstinctError] = useState<string | null>(null);

  // Standard / Topic / Subject builder state
  const [builderMode, setBuilderMode] = useState<
    'Full Mock' | 'Subject-Wise' | 'Topic-Wise'
  >('Topic-Wise');
  const [subject, setSubject] = useState('Operating Systems');
  const [secondarySubject, setSecondarySubject] = useState(
    'Computer Organization & Architecture'
  );
  const [crossoverTier, setCrossoverTier] = useState<
    'IIT 2-Mark Standard' | 'Oxford / Harvard Elite'
  >('IIT 2-Mark Standard');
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
    () =>
      jobs.filter(
        (j) =>
          j.type === 'test_generation' &&
          (j.status === 'running' || j.status === 'failed')
      ),
    [jobs]
  );
  const failedJobsCount = useMemo(
    () => activeTestGenJobs.filter((j) => j.status === 'failed').length,
    [activeTestGenJobs]
  );

  const subjectObj = GATE_CSE_2027_SUBJECTS.find((s) => s.name === subject);
  const maxQForMode =
    drillKind === 'standard'
      ? 65
      : drillKind === 'hybrid_crossover'
        ? 20
        : 15;

  const setValidCount = (rawVal: number) => {
    const clamped = Math.min(maxQForMode, Math.max(1, Math.round(rawVal) || 1));
    setQuestionCount(clamped);
    setCountInput(String(clamped));
  };

  const handleSelectDrillKind = (kind: EliteModeKind | 'instinct_25s') => {
    setDrillKind(kind);
    setInstinctError(null);
    if (kind === 'standard') {
      setValidCount(10);
      if (subject.includes('Mixed')) setSubject('Operating Systems');
    } else if (kind === 'hybrid_crossover') {
      setSubject('Programming & Data Structures');
      setSecondarySubject('Computer Organization & Architecture');
      setQuestionCount(5);
      setCountInput('5');
    } else if (kind === 'counterexample') {
      setSubject('Mixed All 12 Subjects');
      setMix(['MCQ', 'MSQ']);
      setQuestionCount(5);
      setCountInput('5');
    } else if (kind === 'nat_precision') {
      setSubject('Mixed NAT Killers');
      setMix(['NAT']);
      setQuestionCount(5);
      setCountInput('5');
    } else if (kind === 'step_lock') {
      setSubject('Mixed Dry-Run (All Core Domains)');
      setQuestionCount(5);
      setCountInput('5');
    } else if (kind === 'cure_traps') {
      setMix(['MCQ', 'MSQ', 'NAT']);
      setQuestionCount(5);
      setCountInput('5');
    }
  };

  const handleLaunchInstinctDrill = async () => {
    if (launchingInstinct) return;
    setLaunchingInstinct(true);
    setInstinctError(null);
    try {
      if (instinctSource === 'gater_pyqs') {
        const allPyqs = await loadGateRPyqs(false);
        const cards = sampleInstinctPyqCards({
          pyqs: allPyqs,
          subject: instinctSubject,
          count: instinctCount,
        });
        if (cards.length === 0) {
          setInstinctError('PYQ archive is still syncing — tap Sync in PYQs or try IITM AI Mix.');
          return;
        }
        onLaunchInstinctDrill?.({
          subjectLabel: instinctSubject,
          sourceKind: 'gater_pyqs',
          cards,
        });
        return;
      }

      const slots = buildTestBlueprint({
        mode: 'Subject-Wise',
        eliteMode: 'standard',
        title: `25s Instinct (${instinctCount}Q)`,
        subject:
          instinctSubject === 'Mixed GATE CSE'
            ? 'All Subjects (Full Mock)'
            : instinctSubject,
        topic: '2-Mark IIT Madras Analytical Mix',
        difficulty: 'IIT Tough (AIR 1–10)',
        questionCount: instinctCount,
        questionMix: ['MCQ', 'MSQ', 'NAT'],
        durationMinutes: 15,
      }).map((s) => ({ ...s, marks: 2 as const }));

      const chunks = [];
      for (let i = 0; i < slots.length; i += 3) {
        chunks.push(slots.slice(i, i + 3));
      }

      const gathered: Question[] = [];
      for (const batchSlots of chunks) {
        const res = await fetchWithFirebaseAuth('/api/ai/generate-batch', {
          method: 'POST',
          body: JSON.stringify({
            slots: batchSlots,
            testId: `instinct_ai_${Date.now()}`,
            difficulty: 'IIT Tough (AIR 1–10)',
            avoidStems: gathered.map((q) => q.question).slice(-8),
          }),
        });
        const data = (await res.json()) as {
          questions?: Question[];
          error?: string;
        };
        if (!res.ok || !Array.isArray(data.questions)) {
          throw new Error(data.error || `HTTP ${res.status} generating AI cards.`);
        }
        gathered.push(...data.questions);
      }

      const cards: InstinctDrillCard[] = gathered.slice(0, instinctCount).map((q, i) => ({
        id: q.id || `instinct_ai_${i}`,
        title: `IITM Mix Q${i + 1}`,
        subject: q.subject,
        marks: q.marks,
        questionType: q.type,
        questionContent: q.question,
        isHtml: false,
        options: q.options,
      }));
      if (cards.length === 0) {
        throw new Error('No AI drill cards generated — retry or use Instant PYQs.');
      }
      onLaunchInstinctDrill?.({
        subjectLabel: instinctSubject,
        sourceKind: 'ai_iitm',
        cards,
      });
    } catch (err) {
      setInstinctError(
        err instanceof Error ? err.message : 'Unable to start 25s drill right now.'
      );
    } finally {
      setLaunchingInstinct(false);
    }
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

  const computedMinutes =
    drillKind === 'standard' &&
    builderMode === 'Full Mock' &&
    questionCount === 65
      ? 180
      : Math.max(3, questionCount * 3);

  const launchOfficialFull65Mock = () => {
    setDrillKind('standard');
    setBuilderMode('Full Mock');
    setSubject('All Subjects (Full Mock)');
    setValidCount(65);
    setUntimed(false);
    void startTestGenerationJob(
      {
        mode: 'Full Mock',
        eliteMode: 'standard',
        title: 'Official GATE CSE 2027 Mock (65Q)',
        subject: 'All Subjects (Full Mock)',
        topic: '10 GA (15M) + 55 Core CS (85M) Official Pattern',
        difficulty: 'GATE Standard',
        questionCount: 65,
        questionMix: ['MCQ', 'MSQ', 'NAT'],
        durationMinutes: 180,
        untimed: false,
      },
      { openArena: false }
    );
  };

  const handleLaunchTest = () => {
    const finalCount = Math.min(
      maxQForMode,
      Math.max(1, Number(countInput) || questionCount)
    );

    if (drillKind === 'hybrid_crossover') {
      startTestGenerationJob(
        {
          mode: 'Hybrid Crossover',
          eliteMode: 'hybrid_crossover',
          title: `Crossover (${finalCount}Q): ${subject.split(' ')[0]} × ${secondarySubject.split(' ')[0]}`,
          subject,
          secondarySubject,
          crossoverTier,
          topic: `${subject} × ${secondarySubject}`,
          difficulty:
            crossoverTier === 'Oxford / Harvard Elite'
              ? 'IIT Tough (AIR 1–10)'
              : 'Hard / Tricky',
          questionCount: finalCount,
          questionMix: ['NAT', 'MSQ', 'MCQ'],
          durationMinutes: Math.max(5, finalCount * 4),
          untimed,
        },
        { openArena: false }
      );
      return;
    }

    if (drillKind === 'counterexample') {
      startTestGenerationJob(
        {
          mode: 'Break It (Counterexample)',
          eliteMode: 'counterexample',
          title: `Break It Counterexample (${finalCount}Q)`,
          subject,
          topic: 'MSQ Immunity & Edge-Case Refutation',
          difficulty: 'Hard / Tricky',
          questionCount: finalCount,
          questionMix: mix.filter((m) => m !== 'NAT').length
            ? mix.filter((m) => m !== 'NAT')
            : ['MCQ', 'MSQ'],
          durationMinutes: Math.max(5, finalCount * 3),
          untimed,
        },
        { openArena: false }
      );
      return;
    }

    if (drillKind === 'nat_precision') {
      startTestGenerationJob(
        {
          mode: 'NAT Precision Traps',
          eliteMode: 'nat_precision',
          title: `NAT Precision Traps (${finalCount}Q)`,
          subject,
          topic: 'Unit Conversions, Base-2 vs Base-10 & Rounding',
          difficulty: 'IIT Tough (AIR 1–10)',
          questionCount: finalCount,
          questionMix: ['NAT'],
          durationMinutes: Math.max(5, finalCount * 3),
          untimed,
        },
        { openArena: false }
      );
      return;
    }

    if (drillKind === 'step_lock') {
      startTestGenerationJob(
        {
          mode: 'Step-Lock Dry-Run',
          eliteMode: 'step_lock',
          title: `Step-Lock Dry-Run (${finalCount}Q)`,
          subject,
          topic: 'Checkpoint Execution Trace',
          difficulty: 'Hard / Tricky',
          questionCount: finalCount,
          questionMix: ['NAT', 'MCQ'],
          durationMinutes: Math.max(5, finalCount * 4),
          untimed,
        },
        { openArena: false }
      );
      return;
    }

    if (drillKind === 'cure_traps') {
      if (activeTraps.length === 0) return;
      const requested: 5 | 10 = finalCount >= 8 ? 10 : 5;
      const cfg = buildCureTrapsTestConfig({
        activeTraps,
        requestedCount: requested,
        questionMix: mix,
        untimed,
      });
      startTestGenerationJob(cfg, { openArena: false });
      return;
    }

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
      eliteMode: 'standard',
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
    startTestGenerationJob(cfg, { openArena: false });
  };

  return (
    <div className="pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-10 space-y-3.5 max-w-full min-w-0">
      <header className="pt-2">
        <h1 className="text-[22px] font-extrabold tracking-tight text-[#0E0E12]">
          GATE Tests &amp; Elite Drills
        </h1>
        <p className="text-[12.5px] text-[#84889C]">
          PYQ-anchored IIT / Harvard / Oxford rigor inside GATE 2027 syllabus
        </p>
      </header>

      {/* Active & Failed Wave Test Generation Cards */}
      {activeTestGenJobs.length > 0 && (
        <div className="space-y-2.5">
          {failedJobsCount >= 2 && (
            <div className="flex items-center justify-between px-1">
              <span className="text-[11.5px] font-bold text-[#84889C]">
                {failedJobsCount} failed test jobs
              </span>
              <button
                type="button"
                onClick={() => void clearFailedJobs()}
                className="h-7 px-3 rounded-xl bg-white border border-[#EA36A5]/25 text-[#9F1764] text-[11.5px] font-bold inline-flex items-center gap-1 shadow-sm"
              >
                <Trash2 className="w-3 h-3" />
                Clear Failed ({failedJobsCount})
              </button>
            </div>
          )}

          {activeTestGenJobs.map((job) => {
            if (job.status === 'failed') {
              return (
                <div
                  key={job.id}
                  className="rounded-[22px] bg-[#FCECF4] border border-[#EA36A5]/25 shadow-sm p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <AlertTriangle className="w-4 h-4 text-[#9F1764] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-bold text-[#0E0E12] truncate">
                          {job.title}
                        </p>
                        <p className="text-[11.5px] font-medium text-[#9F1764] break-words mt-0.5">
                          {job.error ||
                            'Test generation failed before completing all questions.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void dismissJob(job.id)}
                      aria-label="Dismiss failed job"
                      className="w-7 h-7 rounded-full bg-white/80 text-[#9F1764] flex items-center justify-center shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void retryTestJob(job)}
                      className="h-9 px-4 rounded-xl bg-[#0B0B0F] text-white text-[12px] font-bold inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry
                    </button>
                    <button
                      type="button"
                      onClick={() => void dismissJob(job.id)}
                      className="h-9 px-3.5 rounded-xl bg-white text-[#2B2D38] text-[12px] font-semibold"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              );
            }

            const readyThreshold = Math.min(3, Math.max(1, job.totalCount));
            const canInstantPlay =
              Boolean(job.resultId) && job.completedCount >= readyThreshold;
            return (
              <div
                key={job.id}
                className="rounded-[22px] bg-white border border-[#3A42F8]/20 shadow-sm p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Loader2 className="w-4 h-4 animate-spin text-[#3A42F8] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-bold text-[#0E0E12] truncate">
                        {job.title}
                      </p>
                      <p className="text-[11.5px] text-[#3A42F8] font-semibold tabular-nums">
                        Generating {job.completedCount}/{job.totalCount} · {job.progressPercent}%
                      </p>
                      {job.statusNotice && (
                        <p className="text-[10.5px] font-semibold text-[#2648B8] bg-[#EBF4FF] px-2 py-0.5 rounded-lg inline-block mt-1">
                          {job.statusNotice}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="px-2.5 py-1 rounded-xl bg-[#ECECFD] text-[#3A42F8] text-[11px] font-extrabold tabular-nums">
                      {job.progressPercent}%
                    </span>
                    <button
                      type="button"
                      onClick={() => void cancelJob(job.id)}
                      aria-label="Cancel test generation"
                      title="Cancel job"
                      className="w-7 h-7 rounded-xl bg-[#F4F5FA] hover:bg-[#FCECF4] text-[#62667A] hover:text-[#9F1764] flex items-center justify-center transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="h-1.5 w-full rounded-full bg-[#F4F5FA] overflow-hidden">
                  <div
                    className="h-full hero-gradient transition-all duration-300"
                    style={{ width: `${Math.max(4, job.progressPercent)}%` }}
                  />
                </div>

                {canInstantPlay ? (
                  <button
                    type="button"
                    onClick={() => openGeneratedTestNow(String(job.resultId))}
                    className="w-full h-10 rounded-xl bg-[#0B0B0F] text-white text-[12.5px] font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.99] transition-transform"
                  >
                    <Play className="w-3.5 h-3.5 fill-white" />
                    Start Test Now (Live: {job.completedCount}/{job.totalCount} Ready)
                  </button>
                ) : (
                  <p className="text-[11px] text-[#84889C] text-center font-medium">
                    Instant Play unlocks once first {readyThreshold}{' '}
                    {readyThreshold === 1 ? 'question finishes' : 'questions finish'}...
                  </p>
                )}
              </div>
            );
          })}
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

      {/* 1. Create Test & Elite Drills */}
      {subTab === 'create' && (
        <div className="space-y-3 min-w-0">
          {/* One-Tap Official 65-Q Full GATE Mock Card */}
          <div className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#3A42F8] shrink-0" />
                <p className="text-[11px] font-bold text-[#3A42F8] truncate">
                  Official Pattern · Instant Play
                </p>
              </div>
              <p className="text-[14.5px] font-extrabold text-[#0E0E12] tracking-tight truncate mt-0.5">
                Full 65-Q Official GATE CSE 2027 Mock
              </p>
              <p className="text-[11.5px] text-[#84889C] truncate">
                180 min · 100 Marks (15M GA + 85M CS)
              </p>
            </div>
            <button
              type="button"
              onClick={launchOfficialFull65Mock}
              className="h-10 px-3.5 rounded-xl bg-[#0B0B0F] text-white text-[12px] font-bold inline-flex items-center gap-1.5 shrink-0 active:scale-[0.98] transition-transform"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              Start 65Q
            </button>
          </div>

          {/* Calm 5-Mode Selector (Standard card + tidy 2x2 Elite Drills grid) */}
          <div className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-3.5 space-y-2">
            <button
              type="button"
              onClick={() => handleSelectDrillKind('standard')}
              className={`w-full p-3 rounded-2xl border text-left flex items-center justify-between gap-2 transition-all ${
                drillKind === 'standard'
                  ? 'bg-[#0E0E12] text-white border-[#0E0E12]'
                  : 'bg-[#F6F7FB] text-[#0E0E12] border-transparent hover:bg-[#ECECFD]/60'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <BookOpen
                  className={`w-4 h-4 shrink-0 ${
                    drillKind === 'standard' ? 'text-[#FCECF4]' : 'text-[#3A42F8]'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-[13px] font-bold truncate">
                    Standard / Custom Test
                  </p>
                  <p
                    className={`text-[11px] truncate ${
                      drillKind === 'standard' ? 'text-white/75' : 'text-[#84889C]'
                    }`}
                  >
                    Full Mock 65Q, Subject-Wise, or Topic-Wise (1–65 Qs)
                  </p>
                </div>
              </div>
              {drillKind === 'standard' && <Check className="w-4 h-4 shrink-0" />}
            </button>

            <p className="text-[11px] font-bold text-[#84889C] uppercase tracking-wider px-1 pt-0.5">
              Elite Drills (PYQ-Anchored)
            </p>

            <div className="grid grid-cols-2 gap-2">
              {[
                {
                  id: 'hybrid_crossover' as const,
                  title: 'Hybrid Crossover',
                  sub: '2-Mark Dual Subject',
                  icon: Layers,
                  tint: 'text-[#3A42F8]',
                },
                {
                  id: 'counterexample' as const,
                  title: 'Break It',
                  sub: 'Counterexample MSQ',
                  icon: ShieldAlert,
                  tint: 'text-[#EA36A5]',
                },
                {
                  id: 'nat_precision' as const,
                  title: 'NAT Precision',
                  sub: 'Unit & Slip Traps',
                  icon: Gauge,
                  tint: 'text-[#2648B8]',
                },
                {
                  id: 'step_lock' as const,
                  title: 'Step-Lock Dry-Run',
                  sub: 'Checkpoint Tracer',
                  icon: GitCommitHorizontal,
                  tint: 'text-[#177A48]',
                },
              ].map((tile) => {
                const Icon = tile.icon;
                const active = drillKind === tile.id;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={() => handleSelectDrillKind(tile.id)}
                    className={`p-3 rounded-2xl border text-left transition-all space-y-1 ${
                      active
                        ? 'bg-[#0E0E12] text-white border-[#0E0E12]'
                        : 'bg-[#F6F7FB] text-[#0E0E12] border-transparent hover:bg-[#ECECFD]/50'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 ${active ? 'text-[#FCECF4]' : tile.tint}`}
                    />
                    <p className="text-[12.5px] font-bold leading-tight">
                      {tile.title}
                    </p>
                    <p
                      className={`text-[11px] leading-tight ${
                        active ? 'text-white/75' : 'text-[#84889C]'
                      }`}
                    >
                      {tile.sub}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Cure My Traps Mode Option */}
            <button
              type="button"
              onClick={() => handleSelectDrillKind('cure_traps')}
              className={`w-full p-3 rounded-2xl border text-left flex items-center justify-between gap-2 transition-all ${
                drillKind === 'cure_traps'
                  ? 'bg-[#0E0E12] text-white border-[#0E0E12]'
                  : 'bg-[#F6F7FB] text-[#0E0E12] border-transparent hover:bg-[#FCECF4]/70'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Flame
                  className={`w-4 h-4 shrink-0 ${
                    drillKind === 'cure_traps' ? 'text-[#FCECF4]' : 'text-[#EA36A5]'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-[13px] font-bold truncate">
                    Cure My Traps (Auto-Mutated Retest)
                  </p>
                  <p
                    className={`text-[11px] truncate tabular-nums ${
                      drillKind === 'cure_traps'
                        ? 'text-white/75'
                        : 'text-[#84889C]'
                    }`}
                  >
                    {activeTraps.length} Active Traps · {curedTraps.length} Cured
                  </p>
                </div>
              </div>
              {drillKind === 'cure_traps' && <Check className="w-4 h-4 shrink-0" />}
            </button>

            {/* 25-Second Skip or Solve Exam Temperament Trainer */}
            <button
              type="button"
              onClick={() => handleSelectDrillKind('instinct_25s')}
              className={`w-full p-3 rounded-2xl border text-left flex items-center justify-between gap-2 transition-all ${
                drillKind === 'instinct_25s'
                  ? 'bg-[#0E0E12] text-white border-[#0E0E12]'
                  : 'bg-[#F6F7FB] text-[#0E0E12] border-transparent hover:bg-[#EBF4FF]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Zap
                  className={`w-4 h-4 shrink-0 ${
                    drillKind === 'instinct_25s' ? 'text-[#86EFAC]' : 'text-[#3A42F8]'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-[13px] font-bold truncate">
                    Skip or Solve (25s)
                  </p>
                  <p
                    className={`text-[11px] truncate tabular-nums ${
                      drillKind === 'instinct_25s'
                        ? 'text-white/75'
                        : 'text-[#84889C]'
                    }`}
                  >
                    Round-1 Temperament ·{' '}
                    {instinctSessions.length > 0
                      ? `${instinctSessions.length} drills · Latest ${instinctSessions[0].instinctAccuracyPct}%`
                      : 'Instant PYQs or IITM Mix'}
                  </p>
                </div>
              </div>
              {drillKind === 'instinct_25s' && (
                <Check className="w-4 h-4 shrink-0" />
              )}
            </button>
          </div>

          {/* Builder Form Card */}
          <div className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-4 sm:p-5 space-y-4 min-w-0">
            {/* STANDARD MODE CONTROLS */}
            {drillKind === 'standard' && (
              <>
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

                <div
                  className={`grid gap-2.5 ${
                    builderMode !== 'Full Mock'
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : 'grid-cols-1'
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
                      onChange={(e) =>
                        setDifficulty(e.target.value as TestDifficulty)
                      }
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

                {builderMode === 'Topic-Wise' && subjectObj && (
                  <div className="space-y-2.5">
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
              </>
            )}

            {/* MODE 3: HYBRID CROSSOVER CONTROLS */}
            {drillKind === 'hybrid_crossover' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1.5">
                  {HYBRID_PRESETS.map((preset) => {
                    const selected =
                      subject === preset.subA && secondarySubject === preset.subB;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setSubject(preset.subA);
                          setSecondarySubject(preset.subB);
                        }}
                        className={`px-3 py-2 rounded-xl text-[11.5px] font-semibold text-left border transition-colors ${
                          selected
                            ? 'bg-[#ECECFD] border-[#3A42F8]/25 text-[#3A42F8]'
                            : 'bg-[#F4F5FA] border-transparent text-[#2B2D38]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                      Subject A
                    </label>
                    <select
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                    >
                      {GATE_CSE_2027_SUBJECTS.map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                      Subject B
                    </label>
                    <select
                      value={secondarySubject}
                      onChange={(e) => setSecondarySubject(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                    >
                      {GATE_CSE_2027_SUBJECTS.map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="bg-[#F4F5FA] p-1 rounded-2xl grid grid-cols-2 gap-1">
                  {(
                    ['IIT 2-Mark Standard', 'Oxford / Harvard Elite'] as const
                  ).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setCrossoverTier(tier)}
                      className={`h-9 rounded-xl text-[12px] font-semibold transition-all ${
                        crossoverTier === tier
                          ? 'bg-white text-[#0E0E12] shadow-sm'
                          : 'text-[#62667A]'
                      }`}
                    >
                      {tier}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* MODES 2, 4, 5: DOMAIN / SUBJECT SELECTOR */}
            {(drillKind === 'counterexample' ||
              drillKind === 'nat_precision' ||
              drillKind === 'step_lock') && (
              <div className="space-y-2">
                <label className="text-[12px] font-semibold text-[#84889C] block">
                  {drillKind === 'step_lock'
                    ? 'Trace Domain'
                    : 'Subject Focus (Optional)'}
                </label>

                {drillKind === 'step_lock' ? (
                  <select
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                  >
                    {STEP_LOCK_DOMAINS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                  >
                    <option
                      value={
                        drillKind === 'nat_precision'
                          ? 'Mixed NAT Killers'
                          : 'Mixed All 12 Subjects'
                      }
                    >
                      Mixed (All 12 Subjects — PYQ Seeded)
                    </option>
                    {GATE_CSE_2027_SUBJECTS.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}

                {drillKind === 'nat_precision' && (
                  <p className="text-[11.5px] text-[#2648B8] bg-[#EBF4FF] rounded-xl px-3 py-2 font-medium">
                    NAT-Only Precision Mode: Instant diagnosis separates concept errors
                    from 1024/1000, Mbps/MBps, and rounding slips.
                  </p>
                )}
              </div>
            )}

            {/* CURE MY TRAPS CONTROLS */}
            {drillKind === 'cure_traps' && (
              <div className="space-y-3">
                {activeTraps.length === 0 ? (
                  <div className="rounded-2xl bg-[#F4F5FA] p-4 text-center space-y-1">
                    <p className="text-[13px] font-bold text-[#0E0E12]">
                      0 Active Traps · {curedTraps.length} Cured
                    </p>
                    <p className="text-[12px] text-[#84889C]">
                      No traps logged yet — solve PYQs or a test first.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-semibold text-[#84889C]">
                        Active Trap Queue ({activeTraps.length} active ·{' '}
                        {curedTraps.length} cured)
                      </span>
                    </div>
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {activeTraps.slice(0, 5).map((trap) => (
                        <div
                          key={trap.id}
                          className="rounded-xl bg-[#F7F8FC] px-3 py-2 flex items-center justify-between gap-2 text-[12px]"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-[#0E0E12] truncate">
                              {trap.subject} · {trap.topic}
                            </p>
                            <p className="text-[11px] text-[#84889C] truncate">
                              {trap.trapSummary}
                            </p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold shrink-0 whitespace-nowrap ${
                              trap.passedDates.length >= 1
                                ? 'bg-[#ECECFD] text-[#3A42F8]'
                                : 'bg-[#FCECF4] text-[#9F1764]'
                            }`}
                          >
                            {trap.passedDates.length}/2 days
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#84889C]">
                    Retest Questions
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 w-36">
                    {([5, 10] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setValidCount(cnt)}
                        className={`h-9 rounded-xl text-[12px] font-bold transition-colors ${
                          questionCount === cnt
                            ? 'bg-[#0E0E12] text-white'
                            : 'bg-[#F4F5FA] text-[#2B2D38]'
                        }`}
                      >
                        {cnt} Qs
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 25-SECOND SKIP OR SOLVE SETUP CONTROLS */}
            {drillKind === 'instinct_25s' && (
              <div className="space-y-3">
                <div>
                  <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                    Subject Pool
                  </label>
                  <select
                    value={instinctSubject}
                    onChange={(e) => setInstinctSubject(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                  >
                    <option value="Mixed GATE CSE">Mixed GATE CSE (All 12)</option>
                    {GATE_CSE_2027_SUBJECTS.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                    Question Source
                  </label>
                  <div className="bg-[#F4F5FA] p-1 rounded-2xl grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setInstinctSource('gater_pyqs')}
                      className={`h-9 rounded-xl text-[11.5px] font-semibold transition-all ${
                        instinctSource === 'gater_pyqs'
                          ? 'bg-white text-[#0E0E12] shadow-sm'
                          : 'text-[#62667A]'
                      }`}
                    >
                      Real GateR PYQs (&lt;1s)
                    </button>
                    <button
                      type="button"
                      onClick={() => setInstinctSource('ai_iitm')}
                      className={`h-9 rounded-xl text-[11.5px] font-semibold transition-all ${
                        instinctSource === 'ai_iitm'
                          ? 'bg-white text-[#0E0E12] shadow-sm'
                          : 'text-[#62667A]'
                      }`}
                    >
                      Fresh 2M IITM AI Mix
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#84889C]">
                    Round Cards
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 w-36">
                    {([5, 10] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setInstinctCount(cnt)}
                        className={`h-9 rounded-xl text-[12px] font-bold transition-colors ${
                          instinctCount === cnt
                            ? 'bg-[#0E0E12] text-white'
                            : 'bg-[#F4F5FA] text-[#2B2D38]'
                        }`}
                      >
                        {cnt} Cards
                      </button>
                    ))}
                  </div>
                </div>

                {instinctError && (
                  <p className="text-[12px] font-semibold text-[#9F1764] bg-[#FCECF4] rounded-xl px-3 py-2">
                    {instinctError}
                  </p>
                )}
              </div>
            )}

            {/* Shared Count & Timer Controls */}
            {drillKind !== 'cure_traps' && drillKind !== 'instinct_25s' && (
              <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="custom-q-count"
                  className="text-[12px] font-semibold text-[#84889C]"
                >
                  Questions (1–{maxQForMode})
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
                  max={maxQForMode}
                  value={countInput}
                  onChange={(e) => {
                    setCountInput(e.target.value);
                    const parsed = Number(e.target.value);
                    if (
                      !Number.isNaN(parsed) &&
                      parsed >= 1 &&
                      parsed <= maxQForMode
                    ) {
                      setQuestionCount(Math.round(parsed));
                    }
                  }}
                  onBlur={() => setValidCount(Number(countInput))}
                  className="w-20 h-10 px-2 rounded-xl bg-[#F4F5FA] border border-black/[0.06] text-[15px] font-extrabold text-[#0E0E12] outline-none tabular-nums text-center shrink-0"
                />
                <div
                  className={`flex-1 grid gap-1.5 ${
                    drillKind === 'standard' ? 'grid-cols-4' : 'grid-cols-5'
                  }`}
                >
                  {(drillKind === 'standard' ? PRESET_COUNTS : ELITE_COUNTS).map(
                    (n) => {
                      const active = questionCount === n;
                      const label =
                        drillKind === 'standard' && n === 65 ? '65 Full' : String(n);
                      return (
                        <button
                          key={n}
                          type="button"
                          onClick={() => {
                            if (drillKind === 'standard' && n === 65) {
                              setBuilderMode('Full Mock');
                              setSubject('All Subjects (Full Mock)');
                              setSelectedTopics([]);
                            }
                            setValidCount(n);
                          }}
                          className={`h-10 px-1 rounded-xl text-[11.5px] font-bold tabular-nums transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#ECECFD] text-[#3A42F8]'
                              : 'bg-[#F4F5FA] text-[#2B2D38]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    }
                  )}
                </div>
              </div>
              </div>
            )}

            {/* Format Controls (hidden in NAT-only, Step-Lock, or 25s Instinct mode) */}
            {drillKind !== 'nat_precision' &&
              drillKind !== 'step_lock' &&
              drillKind !== 'instinct_25s' && (
              <div className="space-y-1.5">
                <label className="text-[12px] font-semibold text-[#84889C] block">
                  Question Format
                </label>
                <div
                  className={`grid gap-2 ${
                    drillKind === 'counterexample' ? 'grid-cols-2' : 'grid-cols-3'
                  }`}
                >
                  {(drillKind === 'counterexample'
                    ? (['MCQ', 'MSQ'] as QuestionType[])
                    : (['MCQ', 'MSQ', 'NAT'] as QuestionType[])
                  ).map((t) => {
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
            )}

            {drillKind === 'instinct_25s' ? (
              <button
                type="button"
                disabled={launchingInstinct}
                onClick={handleLaunchInstinctDrill}
                className="w-full h-12 rounded-2xl bg-[#0B0B0F] text-white font-semibold text-[14px] flex items-center justify-center gap-2 active:scale-[0.99] transition-transform disabled:opacity-60"
              >
                {launchingInstinct ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Preparing {instinctCount} Cards...
                  </>
                ) : (
                  <>
                    <Zap className="w-4 h-4 text-[#86EFAC]" />
                    Start 25s Skip-or-Solve ({instinctCount} Cards)
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled={drillKind === 'cure_traps' && activeTraps.length === 0}
                onClick={handleLaunchTest}
                className="w-full h-12 rounded-2xl bg-[#0B0B0F] text-white font-semibold text-[14px] flex items-center justify-center gap-2 active:scale-[0.99] transition-transform disabled:opacity-40"
              >
                <Play className="w-4 h-4 fill-white" />
                {drillKind === 'cure_traps'
                  ? activeTraps.length === 0
                    ? 'No Traps Logged Yet'
                    : `Start Cure My Traps (${questionCount >= 8 ? 10 : 5}Q)`
                  : `Launch ${questionCount}-Q Exam (${untimed ? 'Untimed' : `${computedMinutes}m`})`}
              </button>
            )}
          </div>

          {drillKind === 'standard' && questionBank.length > 0 && (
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
