'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Play,
  RefreshCw,
  Database,
  Check,
  Sparkles,
  Search,
  ExternalLink,
  Bookmark,
  MessageSquare,
  ChevronLeft,
  ChevronRight,
  Loader2,
  AlertTriangle,
  BookMarked,
  Clock,
  RotateCcw,
} from 'lucide-react';
import {
  PyqSolution,
  Question,
  QuestionType,
  SavedNote,
  TestAttempt,
  TestConfig,
  TestDifficulty,
} from '@/types';
import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import {
  GateRPyqItem,
  gaterItemToExamQuestion,
  loadGateRPyqs,
} from '@/lib/pyqLoader';
import { isKeyPendingQuestion, isQuestionCorrect } from '@/lib/scoring';
import { MathContent } from './MathContent';

interface TestsHubViewProps {
  questionBank: Question[];
  tests?: TestAttempt[];
  evaluatingTestIds?: Set<string>;
  pyqSolutions: Record<string, PyqSolution>;
  initialSubTab?: 'builder' | 'pyqs' | 'bank' | 'review';
  onStartAiTest: (config: TestConfig) => void;
  onStartPreloadedTest: (config: TestConfig, questions: Question[]) => void;
  onAskPyqInAi: (pyq: GateRPyqItem, cachedAnswer?: string) => void;
  onBookmarkPyq: (question: Question) => void;
  onSolvePyq: (pyq: GateRPyqItem, forceRegenerate?: boolean) => Promise<PyqSolution | null>;
  onSaveNote: (note: SavedNote) => void;
  onOpenReview?: (testId: string) => void;
  onRetakeWrong?: (attempt: TestAttempt) => void;
  onResumeEvaluation?: (attempt: TestAttempt) => void;
}

const PAGE_SIZE = 15;
const PRESET_COUNTS = [1, 2, 5, 10, 20, 30, 65] as const;
const DIFFICULTIES: TestDifficulty[] = [
  'Fundamentals',
  'GATE Standard',
  'Hard / Tricky',
  'IIT Tough (AIR 1–10)',
  'Mixed',
];

export const TestsHubView: React.FC<TestsHubViewProps> = ({
  questionBank,
  tests = [],
  evaluatingTestIds,
  pyqSolutions,
  initialSubTab = 'pyqs',
  onStartAiTest,
  onStartPreloadedTest,
  onAskPyqInAi,
  onBookmarkPyq,
  onSolvePyq,
  onSaveNote,
  onOpenReview,
  onRetakeWrong,
  onResumeEvaluation,
}) => {
  const [subTab, setSubTab] = useState<'builder' | 'pyqs' | 'bank' | 'review'>(
    initialSubTab
  );

  // Upgraded Test Builder State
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

  // GateR PYQs state
  const [allPyqs, setAllPyqs] = useState<GateRPyqItem[]>([]);
  const [loadingPyqs, setLoadingPyqs] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [pyqSubject, setPyqSubject] = useState('ALL');
  const [pyqYear, setPyqYear] = useState('ALL');
  const [pyqMarks, setPyqMarks] = useState<'ALL' | '1' | '2'>('ALL');
  const [pyqTopicTag, setPyqTopicTag] = useState('ALL');
  const [page, setPage] = useState(1);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());

  // Inline PYQ AI Solve states
  const [solvingIds, setSolvingIds] = useState<Set<string>>(new Set());
  const [openSolutionIds, setOpenSolutionIds] = useState<Set<string>>(new Set());
  const [solveErrors, setSolveErrors] = useState<Record<string, string>>({});
  const [savedNoteIds, setSavedNoteIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    setBookmarkedIds(new Set(questionBank.map((q) => q.id)));
  }, [questionBank]);

  const fetchPyqBank = async (force = false) => {
    setLoadingPyqs(true);
    try {
      const loaded = await loadGateRPyqs(force);
      setAllPyqs(loaded);
    } finally {
      setLoadingPyqs(false);
    }
  };

  useEffect(() => {
    fetchPyqBank(false);
  }, []);

  const availableYears = useMemo(() => {
    const years = Array.from(new Set(allPyqs.map((q) => q.year).filter(Boolean)));
    return years.sort((a, b) => b - a);
  }, [allPyqs]);

  const availableTopicTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of allPyqs) {
      if (pyqSubject !== 'ALL' && q.subject !== pyqSubject) continue;
      for (const t of q.topicTags) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 80)
      .map(([tag, cnt]) => ({ tag, cnt }));
  }, [allPyqs, pyqSubject]);

  const filteredPyqs = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return allPyqs.filter((item) => {
      if (pyqSubject !== 'ALL' && item.subject !== pyqSubject) return false;
      if (pyqYear !== 'ALL' && String(item.year) !== pyqYear) return false;
      if (pyqMarks !== 'ALL' && String(item.marks) !== pyqMarks) return false;
      if (pyqTopicTag !== 'ALL' && !item.topicTags.includes(pyqTopicTag)) return false;
      if (qLower) {
        const hay = `${item.title} ${item.subject} ${item.topicTags.join(' ')} ${item.stemHtml}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
  }, [allPyqs, pyqSubject, pyqYear, pyqMarks, pyqTopicTag, searchQuery]);

  useEffect(() => {
    setPage(1);
  }, [pyqSubject, pyqYear, pyqMarks, pyqTopicTag, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredPyqs.length / PAGE_SIZE));
  const pagedPyqs = filteredPyqs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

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

  const handleSolvePyqClick = async (
    pyq: GateRPyqItem,
    forceRegenerate = false
  ) => {
    const cached = pyqSolutions[pyq.id];
    if (cached && !forceRegenerate) {
      setOpenSolutionIds((prev) => {
        const next = new Set(prev);
        if (next.has(pyq.id)) next.delete(pyq.id);
        else next.add(pyq.id);
        return next;
      });
      return;
    }

    setSolveErrors((prev) => {
      const next = { ...prev };
      delete next[pyq.id];
      return next;
    });
    setSolvingIds((prev) => new Set(prev).add(pyq.id));
    setOpenSolutionIds((prev) => new Set(prev).add(pyq.id));

    try {
      const sol = await onSolvePyq(pyq, forceRegenerate);
      if (!sol) {
        setSolveErrors((prev) => ({
          ...prev,
          [pyq.id]: 'Failed to solve PYQ via SubQ API.',
        }));
      }
    } catch (err) {
      setSolveErrors((prev) => ({
        ...prev,
        [pyq.id]: err instanceof Error ? err.message : 'Unable to reach SubQ solver.',
      }));
    } finally {
      setSolvingIds((prev) => {
        const next = new Set(prev);
        next.delete(pyq.id);
        return next;
      });
    }
  };

  return (
    <div className="pb-28 md:pb-10 space-y-4 max-w-full min-w-0">
      <header className="pt-2">
        <h1 className="text-[22px] font-extrabold tracking-tight text-[#0E0E12]">
          PYQs &amp; Create GATE Test
        </h1>
        <p className="text-[12.5px] text-[#84889C]">
          {allPyqs.length > 0
            ? `${allPyqs.length.toLocaleString()} GateR / GateOverflow PYQs + Custom 1–65Q AI CBT Engine`
            : 'Loading official GateR PYQ archive...'}
        </p>
      </header>

      {/* Sub-Tab Switcher */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        {[
          { id: 'pyqs', label: `PYQ Archive (${allPyqs.length || '...'})` },
          { id: 'builder', label: 'Create Test' },
          { id: 'bank', label: `Saved Bank (${questionBank.length})` },
          { id: 'review', label: `Review (${tests.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as typeof subTab)}
            className={`h-9 px-3.5 rounded-full text-[12.5px] font-semibold shrink-0 transition-colors ${
              subTab === t.id
                ? 'bg-[#0B0B0F] text-white'
                : 'bg-white text-[#2B2D38] border border-black/[0.06]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. Complete GateR PYQ Browser + On-Demand AI Solver */}
      {subTab === 'pyqs' && (
        <div className="space-y-3 min-w-0">
          <div className="swiss-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p className="text-[14px] font-bold text-[#0E0E12]">
                  GateR PYQ Explorer ({filteredPyqs.length.toLocaleString()} matching)
                </p>
                <p className="text-[11.5px] text-[#84889C]">
                  IndexedDB cached • AI answers saved to Firestore
                </p>
              </div>
              <button
                type="button"
                disabled={loadingPyqs}
                onClick={() => fetchPyqBank(true)}
                className="h-9 px-3.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[12px] font-bold flex items-center gap-1.5"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingPyqs ? 'animate-spin' : ''}`}
                />
                Sync Open-Source PYQs
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[#84889C] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search keywords, formulas, year, or topic tag..."
                className="w-full h-10 pl-10 pr-3.5 rounded-[14px] bg-[#F4F5FA] text-[13px] text-[#0E0E12] placeholder:text-[#84889C] outline-none"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <select
                aria-label="Filter by subject"
                value={pyqSubject}
                onChange={(e) => {
                  setPyqSubject(e.target.value);
                  setPyqTopicTag('ALL');
                }}
                className="h-10 px-3 rounded-[14px] bg-[#F4F5FA] text-[12px] font-semibold text-[#0E0E12] outline-none"
              >
                <option value="ALL">All 12 Subjects</option>
                {GATE_CSE_2027_SUBJECTS.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by year"
                value={pyqYear}
                onChange={(e) => setPyqYear(e.target.value)}
                className="h-10 px-3 rounded-[14px] bg-[#F4F5FA] text-[12px] font-semibold text-[#0E0E12] outline-none"
              >
                <option value="ALL">All Years</option>
                {availableYears.map((y) => (
                  <option key={y} value={String(y)}>
                    GATE {y}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by marks"
                value={pyqMarks}
                onChange={(e) => setPyqMarks(e.target.value as 'ALL' | '1' | '2')}
                className="h-10 px-3 rounded-[14px] bg-[#F4F5FA] text-[12px] font-semibold text-[#0E0E12] outline-none"
              >
                <option value="ALL">1M &amp; 2M</option>
                <option value="1">1-Mark Only</option>
                <option value="2">2-Marks Only</option>
              </select>

              <select
                aria-label="Filter by topic tag"
                value={pyqTopicTag}
                onChange={(e) => setPyqTopicTag(e.target.value)}
                className="h-10 px-3 rounded-[14px] bg-[#F4F5FA] text-[12px] font-semibold text-[#0E0E12] outline-none"
              >
                <option value="ALL">All Topic Tags</option>
                {availableTopicTags.map((t) => (
                  <option key={t.tag} value={t.tag}>
                    {t.tag} ({t.cnt})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={filteredPyqs.length === 0}
              onClick={() => {
                const slice = filteredPyqs.slice(0, 25).map(gaterItemToExamQuestion);
                onStartPreloadedTest(
                  {
                    mode: 'Verified PYQ Test',
                    title:
                      pyqSubject === 'ALL'
                        ? `GATE PYQ Timed Test (${slice.length}Q)`
                        : `${pyqSubject} PYQs (${slice.length}Q)`,
                    subject: pyqSubject === 'ALL' ? 'Mixed PYQs' : pyqSubject,
                    topic:
                      pyqYear === 'ALL' ? 'GateR Filtered Archive' : `GATE ${pyqYear}`,
                    questionCount: slice.length,
                    questionMix: ['MCQ', 'MSQ', 'NAT'],
                    durationMinutes: Math.max(5, slice.length * 3),
                  },
                  slice
                );
              }}
              className="w-full h-11 rounded-full bg-[#0B0B0F] text-white text-[13px] font-semibold flex items-center justify-center gap-2 disabled:opacity-40"
            >
              <Play className="w-4 h-4 fill-white" />
              Start Timed PYQ Test ({Math.min(25, filteredPyqs.length)} Qs from filter)
            </button>
          </div>

          {loadingPyqs ? (
            <div className="swiss-card p-8 flex flex-col items-center justify-center text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#3A42F8] mb-2" />
              <p className="text-[13px] font-semibold text-[#0E0E12]">
                Loading 3,158 GateR PYQs...
              </p>
            </div>
          ) : pagedPyqs.length === 0 ? (
            <div className="swiss-card p-6 text-center text-[13px] text-[#84889C]">
              No PYQs match your current filter combination.
            </div>
          ) : (
            <div className="space-y-3 min-w-0">
              {pagedPyqs.map((pyq) => {
                const isSaved = bookmarkedIds.has(pyq.id);
                const cachedSolution = pyqSolutions[pyq.id];
                const isSolving = solvingIds.has(pyq.id);
                const isDrawerOpen = openSolutionIds.has(pyq.id);
                const solveErr = solveErrors[pyq.id];
                const noteSaved = savedNoteIds.has(pyq.id);

                return (
                  <article
                    key={pyq.id}
                    className="swiss-card p-4 sm:p-5 space-y-3 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#FCECF4] text-[#9F1764] text-[11px] font-bold">
                          GATE {pyq.year}
                          {pyq.paperSet ? ` • ${pyq.paperSet}` : ''}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[11px] font-bold">
                          {pyq.subject}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[#EBF4FF] text-[#2648B8] text-[11px] font-bold">
                          {pyq.type} • {pyq.marks}M
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold text-[#84889C]">
                        {pyq.title}
                      </span>
                    </div>

                    <MathContent content={pyq.stemHtml} isHtml />

                    {pyq.optionsHtml && (
                      <div className="grid grid-cols-1 gap-2 pt-1">
                        {pyq.optionsHtml.map((optHtml, i) => {
                          const letter = String.fromCharCode(65 + i);
                          return (
                            <div
                              key={letter}
                              className="rounded-[16px] bg-[#F4F5FA] px-3.5 py-2.5 flex items-start gap-2.5 min-w-0"
                            >
                              <span className="w-6 h-6 rounded-full bg-white text-[11.5px] font-bold text-[#0E0E12] flex items-center justify-center shrink-0 mt-0.5 border border-black/[0.06]">
                                {letter}
                              </span>
                              <div className="flex-1 min-w-0">
                                <MathContent
                                  content={optHtml}
                                  isHtml
                                  className="text-[13px]"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {pyq.topicTags.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {pyq.topicTags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setPyqTopicTag(tag)}
                            className="px-2 py-0.5 rounded-full bg-[#F4F5FA] hover:bg-[#ECECFD] text-[10.5px] font-semibold text-[#84889C] hover:text-[#3A42F8]"
                          >
                            #{tag}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Action Bar */}
                    <div className="flex items-center gap-2 flex-wrap pt-1.5 border-t border-black/[0.05]">
                      <button
                        type="button"
                        disabled={isSolving}
                        onClick={() => handleSolvePyqClick(pyq, false)}
                        className="h-8 px-3.5 rounded-full bg-[#0B0B0F] text-white text-[11.5px] font-semibold flex items-center gap-1.5"
                      >
                        {isSolving ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-[#FCECF4]" />
                        )}
                        {cachedSolution
                          ? isDrawerOpen
                            ? 'Hide AI Solution'
                            : 'Show Cached AI Solution'
                          : 'Solve with ApnaNil AI'}
                      </button>

                      <a
                        href={pyq.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 px-3 rounded-full bg-[#ECECFD] hover:bg-[#3A42F8] hover:text-white text-[#3A42F8] text-[11.5px] font-bold flex items-center gap-1.5 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        GateOverflow Discussion ↗
                      </a>

                      <button
                        type="button"
                        onClick={() => onAskPyqInAi(pyq, cachedSolution?.finalAnswer)}
                        className="h-8 px-3 rounded-full bg-[#ECECFD] text-[11.5px] font-bold text-[#3A42F8] flex items-center gap-1"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Ask ApnaNil
                      </button>

                      <button
                        type="button"
                        onClick={() => onBookmarkPyq(gaterItemToExamQuestion(pyq))}
                        className={`h-8 px-3 rounded-full text-[11.5px] font-semibold flex items-center gap-1 ml-auto ${
                          isSaved
                            ? 'bg-[#E7F8EE] text-[#177A48]'
                            : 'bg-[#F4F5FA] text-[#2B2D38]'
                        }`}
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                        {isSaved ? 'Saved' : 'Bookmark'}
                      </button>
                    </div>

                    {/* Inline Structured AI Solution Drawer */}
                    {isDrawerOpen && (
                      <div className="pt-2 space-y-3 border-t border-black/[0.05] min-w-0">
                        {isSolving && !cachedSolution && (
                          <div className="rounded-[18px] bg-[#F4F5FA] p-4 flex items-center gap-2.5 text-[12.5px] text-[#2B2D38]">
                            <Loader2 className="w-4 h-4 animate-spin text-[#3A42F8]" />
                            ApnaNil AI is deriving the solution, traps &amp; shortcut...
                          </div>
                        )}

                        {solveErr && (
                          <div className="rounded-[16px] bg-[#FCECF4] p-3 text-[12px] text-[#9F1764] font-medium">
                            {solveErr}
                          </div>
                        )}

                        {cachedSolution && (
                          <div className="space-y-2.5 min-w-0">
                            {/* 1. Final Answer Badge + Regenerate */}
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="px-3 py-1.5 rounded-full bg-[#E7F8EE] text-[#177A48] text-[12px] font-extrabold">
                                AI-Solved Answer — Verify on GateOverflow:{' '}
                                {cachedSolution.finalAnswer}
                              </span>
                              <button
                                type="button"
                                disabled={isSolving}
                                onClick={() => handleSolvePyqClick(pyq, true)}
                                className="h-7 px-2.5 rounded-full bg-[#F4F5FA] text-[11px] font-semibold text-[#2B2D38] flex items-center gap-1"
                              >
                                <RefreshCw
                                  className={`w-3 h-3 ${isSolving ? 'animate-spin' : ''}`}
                                />
                                Regenerate
                              </button>
                            </div>

                            {/* 2. Step-by-Step Solution */}
                            <div className="rounded-[18px] bg-[#FAF9FE] border border-black/[0.04] p-3.5">
                              <p className="text-[11.5px] font-bold text-[#0E0E12] mb-1">
                                Step-by-Step Solution
                              </p>
                              <MathContent
                                content={cachedSolution.stepByStepSolution}
                                className="text-[13px]"
                              />
                            </div>

                            {/* 3. Why Wrong Options Fail */}
                            <div className="rounded-[18px] bg-[#F4F5FA] p-3.5 space-y-1.5">
                              <p className="text-[11.5px] font-bold text-[#0E0E12]">
                                Why Wrong Options Fail
                              </p>
                              {typeof cachedSolution.wrongOptionReasons === 'object' &&
                              cachedSolution.wrongOptionReasons !== null ? (
                                <div className="space-y-1">
                                  {Object.entries(cachedSolution.wrongOptionReasons).map(
                                    ([optKey, reason]) => (
                                      <div
                                        key={optKey}
                                        className="flex items-start gap-1.5 text-[12.5px] min-w-0"
                                      >
                                        <span className="font-bold text-[#0E0E12] shrink-0">
                                          {optKey}:
                                        </span>
                                        <div className="min-w-0 flex-1">
                                          <MathContent
                                            content={String(reason)}
                                            className="text-[12.5px]"
                                          />
                                        </div>
                                      </div>
                                    )
                                  )}
                                </div>
                              ) : (
                                <MathContent
                                  content={String(cachedSolution.wrongOptionReasons)}
                                  className="text-[12.5px]"
                                />
                              )}
                            </div>

                            {/* 4. GATE Trap Alert Card */}
                            <div className="hero-gradient rounded-[20px] p-3.5 text-white">
                              <p className="text-[12px] font-bold flex items-center gap-1.5 mb-0.5">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                GATE Trap Alert
                              </p>
                              <MathContent
                                content={cachedSolution.gateTrapAlert}
                                inverse
                                className="text-[12.5px]"
                              />
                            </div>

                            {/* 5. Shortcut / Trick & Formula Tile */}
                            <div className="rounded-[18px] bg-[#EBF4FF] p-3.5">
                              <p className="text-[11.5px] font-bold text-[#3A42F8] mb-0.5">
                                Shortcut / Trick &amp; Formula
                              </p>
                              <MathContent
                                content={cachedSolution.shortcutTrickAndFormula}
                                className="text-[12.5px]"
                              />
                            </div>

                            {/* 6. 2-Line Short Revision Note + Save to Vault Notes + GateOverflow Pill */}
                            <div className="rounded-[18px] bg-[#ECECFD]/65 p-3.5 space-y-2">
                              <p className="text-[11.5px] font-bold text-[#0E0E12]">
                                Short Revision Note
                              </p>
                              <MathContent
                                content={cachedSolution.shortRevisionNote}
                                className="text-[12.5px]"
                              />

                              <div className="flex items-center gap-2 flex-wrap pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSaveNote({
                                      id: `pyq-note-${pyq.id}`,
                                      title: `${pyq.title} • ${pyq.subject}`,
                                      category: 'Note',
                                      subject: pyq.subject,
                                      topic: pyq.topicTags[0] || pyq.subject,
                                      content: `${cachedSolution.shortRevisionNote}\n\n**Shortcut:** ${cachedSolution.shortcutTrickAndFormula}\n\n**Trap:** ${cachedSolution.gateTrapAlert}`,
                                      createdAt: new Date().toISOString(),
                                      updatedAt: new Date().toISOString(),
                                    });
                                    setSavedNoteIds((prev) => new Set(prev).add(pyq.id));
                                  }}
                                  className="h-8 px-3 rounded-full bg-[#0B0B0F] text-white text-[11.5px] font-semibold flex items-center gap-1.5"
                                >
                                  <BookMarked className="w-3.5 h-3.5" />
                                  {noteSaved ? 'Saved to Vault Notes' : 'Save to Vault Notes'}
                                </button>

                                <a
                                  href={pyq.link}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="h-8 px-3 rounded-full bg-white text-[#3A42F8] text-[11.5px] font-bold flex items-center gap-1"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  GateOverflow Discussion ↗
                                </a>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}

              {/* Pagination */}
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1));
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="h-10 px-4 rounded-full bg-white border border-black/[0.06] text-[12.5px] font-semibold text-[#0E0E12] flex items-center gap-1 disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Prev
                </button>
                <span className="text-[12px] font-bold text-[#84889C] tabular-nums">
                  Page {page} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => {
                    setPage((p) => Math.min(totalPages, p + 1));
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="h-10 px-4 rounded-full bg-white border border-black/[0.06] text-[12.5px] font-semibold text-[#0E0E12] flex items-center gap-1 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. Upgraded Create Test UI (1–65 Exact Count, Multi-Topic, Custom Topic, Difficulty) */}
      {subTab === 'builder' && (
        <div className="swiss-card p-5 space-y-5">
          {/* 3 Mode Pill Tabs */}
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

          {/* Custom Number of Questions (1–65) + Preset Chips */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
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
                className="w-24 h-11 px-3.5 rounded-[16px] bg-[#F4F5FA] border border-black/[0.06] text-[16px] font-extrabold text-[#0E0E12] outline-none tabular-nums text-center"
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

          {/* Subject & Multi-Topic + Custom Micro-Topic Controls */}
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

          {/* Difficulty Level Selector */}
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

          {/* Question Format Controls */}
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
            onClick={() => {
              const finalCount = Math.min(65, Math.max(1, Number(countInput) || questionCount));
              const resolvedSubject =
                builderMode === 'Full Mock'
                  ? 'All Subjects (Full Mock)'
                  : subject;
              const resolvedTopic =
                customTopic.trim() ||
                selectedTopics.join(', ') ||
                (builderMode === 'Full Mock'
                  ? 'Official GATE CSE 2027 Pattern'
                  : 'All Topics (High-Yield Mix)');

              onStartAiTest({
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
                durationMinutes: Math.max(3, finalCount * 3),
                untimed,
              });
            }}
            className="w-full h-12 rounded-full bg-[#0B0B0F] text-white font-semibold text-[14px] flex items-center justify-center gap-2 active:scale-[0.99] transition-transform"
          >
            <Play className="w-4 h-4 fill-white" />
            Launch {questionCount}-Q CBT Exam ({untimed ? 'Untimed' : `${computedMinutes}m`})
          </button>
        </div>
      )}

      {/* 3. Saved Bank */}
      {subTab === 'bank' && (
        <div className="swiss-card p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-full bg-[#EBF4FF] text-[#3A42F8] flex items-center justify-center">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-[#0E0E12]">
                Zero-API Saved Bank Revision Test
              </h2>
              <p className="text-[12px] text-[#84889C]">
                {questionBank.length} questions stored in Firestore Question Bank
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={questionBank.length === 0}
            onClick={() => {
              const slice = questionBank.slice(0, 20);
              onStartPreloadedTest(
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

      {/* 4. Review / Past Tests Live List */}
      {subTab === 'review' && (
        <div className="space-y-2.5 min-w-0">
          {tests.length === 0 ? (
            <div className="swiss-card p-6 text-center text-[13px] text-[#84889C]">
              No completed or submitted tests yet. Launch a mock or timed PYQ test above.
            </div>
          ) : (
            tests.map((attempt) => {
              const isEvaluating = attempt.evaluationStatus === 'evaluating';
              const isActivelyRunning = Boolean(evaluatingTestIds?.has(attempt.id));
              const evalDone = attempt.evaluatedCount ?? 0;
              const evalTotal = attempt.totalToEvaluate ?? attempt.totalQuestions;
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
                    onClick={() => onOpenReview?.(attempt.id)}
                    className="text-left min-w-0 flex-1"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-[14.5px] font-bold text-[#0E0E12] truncate">
                        {attempt.title}
                      </p>
                      {isEvaluating ? (
                        <span className="px-2 py-0.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[10.5px] font-bold flex items-center gap-1 animate-pulse">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Checking {evalDone}/{evalTotal}...
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-[#E7F8EE] text-[#177A48] text-[10.5px] font-bold">
                          Result Ready • Score {attempt.score}/{attempt.maxScore}
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-[#84889C] mt-0.5 tabular-nums">
                      {isEvaluating
                        ? `Evaluating answers in background • ${attempt.totalQuestions} Qs`
                        : `Accuracy ${attempt.accuracy}% • ${attempt.totalQuestions} Qs`}
                    </p>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isEvaluating && !isActivelyRunning && onResumeEvaluation && (
                      <button
                        type="button"
                        onClick={() => onResumeEvaluation(attempt)}
                        className="h-8 px-3 rounded-full bg-[#0B0B0F] text-white text-[11.5px] font-bold flex items-center gap-1"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Resume
                      </button>
                    )}
                    {!isEvaluating && wrongCount > 0 && onRetakeWrong && (
                      <button
                        type="button"
                        onClick={() => onRetakeWrong(attempt)}
                        className="h-8 px-3 rounded-full bg-[#FCECF4] text-[#9F1764] text-[11.5px] font-bold flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Retake ({wrongCount})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenReview?.(attempt.id)}
                      className="h-8 px-3 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[11.5px] font-bold"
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
