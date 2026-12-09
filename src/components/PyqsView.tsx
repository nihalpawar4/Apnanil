'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play,
  RefreshCw,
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
  CheckCircle2,
  SlidersHorizontal,
  X,
  GitBranch,
} from 'lucide-react';
import { Question, QuestionType } from '@/types';
import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import {
  GateRPyqItem,
  gaterItemToExamQuestion,
  loadGateRPyqs,
} from '@/lib/pyqLoader';
import { normalizeQuestionStem } from '@/lib/questionDedupe';
import { useBackgroundJobs } from '@/context/BackgroundJobsContext';
import { MathContent } from './MathContent';
import { MutatePyqSheet } from './MutatePyqSheet';

interface PyqsViewProps {
  onAskPyqInAi: (pyq: GateRPyqItem, cachedAnswer?: string) => void;
  onAskMutatedInAi?: (question: Question, userAnswer?: string | string[]) => void;
  onStartTimedPyqTest: (
    questions: Question[],
    subjectLabel: string,
    yearLabel: string
  ) => void;
}

const PAGE_SIZE = 15;

export const PyqsView: React.FC<PyqsViewProps> = ({
  onAskPyqInAi,
  onAskMutatedInAi,
  onStartTimedPyqTest,
}) => {
  const {
    profile,
    questionBank,
    pyqSolutions,
    pyqMutations,
    solvePyqFromTab,
    mutatePyq,
    bookmarkQuestion,
    toggleBookmarkQuestion,
    saveAndUpdateNote,
    markActivity,
  } = useBackgroundJobs();

  const [allPyqs, setAllPyqs] = useState<GateRPyqItem[]>([]);
  const [loadingPyqs, setLoadingPyqs] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [pyqSubject, setPyqSubject] = useState('ALL');
  const [pyqYear, setPyqYear] = useState('ALL');
  const [pyqType, setPyqType] = useState<'ALL' | QuestionType>('ALL');
  const [pyqMarks, setPyqMarks] = useState<'ALL' | '1' | '2'>('ALL');
  const [pyqTopicTag, setPyqTopicTag] = useState('ALL');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [page, setPage] = useState(1);

  const [solvingIds, setSolvingIds] = useState<Set<string>>(new Set());
  const [openSolutionIds, setOpenSolutionIds] = useState<Set<string>>(new Set());
  const [solveErrors, setSolveErrors] = useState<Record<string, string>>({});
  const [savedNoteIds, setSavedNoteIds] = useState<Set<string>>(new Set());
  const [pyqToast, setPyqToast] = useState<string | null>(null);
  const [mutatingPyq, setMutatingPyq] = useState<GateRPyqItem | null>(null);

  const bookmarkedIds = useMemo(
    () => new Set(questionBank.map((q) => q.id)),
    [questionBank]
  );

  const bookmarkedStems = useMemo(
    () =>
      new Set(
        questionBank
          .map((q) => normalizeQuestionStem(q.question))
          .filter(Boolean)
      ),
    [questionBank]
  );

  const solvedPyqSet = useMemo(
    () => new Set(profile.solvedPyqIds || []),
    [profile.solvedPyqIds]
  );

  const showPyqToast = (msg: string) => {
    setPyqToast(msg);
    window.setTimeout(() => setPyqToast(null), 2200);
  };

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

  const activeFilterCount = [
    pyqSubject !== 'ALL',
    pyqYear !== 'ALL',
    pyqType !== 'ALL',
    pyqMarks !== 'ALL',
    pyqTopicTag !== 'ALL',
  ].filter(Boolean).length;

  const resetAllFilters = () => {
    setPyqSubject('ALL');
    setPyqYear('ALL');
    setPyqType('ALL');
    setPyqMarks('ALL');
    setPyqTopicTag('ALL');
    setSearchQuery('');
  };

  const filteredPyqs = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return allPyqs.filter((item) => {
      if (pyqSubject !== 'ALL' && item.subject !== pyqSubject) return false;
      if (pyqYear !== 'ALL' && String(item.year) !== pyqYear) return false;
      if (pyqType !== 'ALL' && item.type !== pyqType) return false;
      if (pyqMarks !== 'ALL' && String(item.marks) !== pyqMarks) return false;
      if (pyqTopicTag !== 'ALL' && !item.topicTags.includes(pyqTopicTag)) return false;
      if (qLower) {
        const hay = `${item.title} ${item.subject} ${item.topicTags.join(' ')} ${item.stemHtml}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
  }, [allPyqs, pyqSubject, pyqYear, pyqType, pyqMarks, pyqTopicTag, searchQuery]);

  useEffect(() => {
    setPage(1);
  }, [pyqSubject, pyqYear, pyqType, pyqMarks, pyqTopicTag, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredPyqs.length / PAGE_SIZE));
  const pagedPyqs = filteredPyqs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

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
      const sol = await solvePyqFromTab(pyq, forceRegenerate);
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
    <div className="pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-10 space-y-3.5 max-w-full min-w-0">
      <header className="pt-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[22px] font-extrabold tracking-tight text-[#0E0E12]">
            PYQ Archive
          </h1>
          <p className="text-[12.5px] text-[#84889C] truncate">
            {allPyqs.length > 0
              ? `${allPyqs.length.toLocaleString()} GATE CSE PYQs · ${solvedPyqSet.size} practiced`
              : 'Loading official GateR PYQ archive...'}
          </p>
        </div>

        <button
          type="button"
          disabled={loadingPyqs}
          onClick={() => fetchPyqBank(true)}
          className="h-9 px-3 rounded-xl bg-white/90 border border-[#E6E8F2] text-[#2B2D38] text-[12px] font-semibold inline-flex items-center gap-1.5 shrink-0"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 text-[#3A42F8] ${loadingPyqs ? 'animate-spin' : ''}`}
          />
          Sync
        </button>
      </header>

      {/* Calm Search + Single Filters Button Card */}
      <div className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-3.5 space-y-2.5 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#84889C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search questions, year, formula..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#F4F5FA] text-[13px] text-[#0E0E12] placeholder:text-[#84889C] outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setFilterSheetOpen(true)}
            className={`h-10 px-3.5 rounded-xl border text-[12.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors ${
              activeFilterCount > 0
                ? 'bg-[#ECECFD] border-[#3A42F8]/25 text-[#3A42F8]'
                : 'bg-[#F4F5FA] border-transparent text-[#0E0E12]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>
              Filters{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ''}
            </span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-[12px] px-0.5">
          <span className="font-medium text-[#84889C] tabular-nums">
            {filteredPyqs.length.toLocaleString()} matching questions
          </span>
          {(activeFilterCount > 0 || searchQuery.trim() !== '') && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="font-semibold text-[#3A42F8] hover:underline"
            >
              Reset
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={filteredPyqs.length === 0}
          onClick={() => {
            const slice = filteredPyqs.slice(0, 25).map(gaterItemToExamQuestion);
            onStartTimedPyqTest(
              slice,
              pyqSubject === 'ALL' ? 'Mixed PYQs' : pyqSubject,
              pyqYear === 'ALL' ? 'GateR Filtered Archive' : `GATE ${pyqYear}`
            );
          }}
          className="w-full h-10 rounded-xl bg-[#0B0B0F] text-white text-[13px] font-semibold flex items-center justify-center gap-2 disabled:opacity-40"
        >
          <Play className="w-3.5 h-3.5 fill-white" />
          Start Timed PYQ Test ({Math.min(25, filteredPyqs.length)} Qs)
        </button>
      </div>

      {pyqToast && (
        <div className="rounded-2xl bg-[#E7F8EE] border border-[#177A48]/15 px-3.5 py-2 text-[#177A48] text-[12px] font-bold">
          {pyqToast}
        </div>
      )}

      {/* PYQ List */}
      {loadingPyqs ? (
        <div className="bg-white rounded-[24px] border border-black/[0.04] p-8 flex flex-col items-center justify-center text-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#3A42F8] mb-2" />
          <p className="text-[13px] font-semibold text-[#0E0E12]">
            Loading GateR PYQ Archive...
          </p>
        </div>
      ) : pagedPyqs.length === 0 ? (
        <div className="bg-white rounded-[24px] border border-black/[0.04] p-6 text-center text-[13px] text-[#84889C]">
          No PYQs match your current filter combination.
        </div>
      ) : (
        <div className="space-y-3 min-w-0">
          {pagedPyqs.map((pyq) => {
            const examQ = gaterItemToExamQuestion(pyq);
            const normStem = normalizeQuestionStem(examQ.question);
            const isSaved =
              bookmarkedIds.has(pyq.id) ||
              (Boolean(normStem) && bookmarkedStems.has(normStem));
            const isPracticed = solvedPyqSet.has(pyq.id);
            const cachedSolution = pyqSolutions[pyq.id];
            const isSolving = solvingIds.has(pyq.id);
            const isDrawerOpen = openSolutionIds.has(pyq.id);
            const solveErr = solveErrors[pyq.id];
            const noteSaved = savedNoteIds.has(pyq.id);

            return (
              <article
                key={pyq.id}
                className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-4 space-y-3 min-w-0"
              >
                {/* Calm Editorial Header */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#EA36A5] shrink-0" />
                    <span className="text-[11.5px] font-semibold text-[#84889C] truncate">
                      GATE {pyq.year}
                      {pyq.paperSet ? ` ${pyq.paperSet}` : ''} · {pyq.subject} ·{' '}
                      {pyq.type} (+{pyq.marks})
                    </span>
                    {isPracticed && (
                      <CheckCircle2
                        aria-label="Practiced"
                        className="w-3.5 h-3.5 text-[#177A48] shrink-0"
                      />
                    )}
                  </div>
                  <span className="text-[11px] font-medium text-[#84889C] shrink-0">
                    {pyq.title}
                  </span>
                </div>

                <MathContent content={pyq.stemHtml} isHtml />

                {pyq.optionsHtml && (
                  <div className="grid grid-cols-1 gap-2 pt-0.5">
                    {pyq.optionsHtml.map((optHtml, i) => {
                      const letter = String.fromCharCode(65 + i);
                      return (
                        <div
                          key={letter}
                          className="rounded-2xl bg-[#F6F7FB] px-3.5 py-2.5 flex items-start gap-2.5 min-w-0"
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
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#84889C]">
                    {pyq.topicTags.slice(0, 5).map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setPyqTopicTag(tag)}
                        className="hover:text-[#3A42F8] font-medium transition-colors"
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-black/[0.05]">
                  <button
                    type="button"
                    disabled={isSolving}
                    onClick={() => handleSolvePyqClick(pyq, false)}
                    className="h-9 px-3.5 rounded-xl bg-[#0B0B0F] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {isSolving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-[#FCECF4]" />
                    )}
                    {cachedSolution
                      ? isDrawerOpen
                        ? 'Hide Solution'
                        : 'AI Solution'
                      : 'Solve with AI'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setMutatingPyq(pyq)}
                    className="h-9 px-3.5 rounded-xl bg-[#ECECFD] hover:bg-[#3A42F8] hover:text-white text-[#3A42F8] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    Mutate PYQ
                  </button>

                  <a
                    href={pyq.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-3 rounded-xl bg-[#F4F5FA] hover:bg-[#ECECFD] text-[#3A42F8] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    GateOverflow ↗
                  </a>

                  <button
                    type="button"
                    onClick={() => {
                      markActivity(pyq.id);
                      onAskPyqInAi(pyq, cachedSolution?.finalAnswer);
                    }}
                    className="h-9 px-3 rounded-xl bg-[#F4F5FA] hover:bg-[#ECECFD] text-[#3A42F8] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Ask ApnaNil
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const removed = await toggleBookmarkQuestion(examQ);
                      if (!removed) await markActivity(pyq.id);
                      showPyqToast(
                        removed ? 'Removed from Question Bank' : 'Saved to Question Bank'
                      );
                    }}
                    aria-label={isSaved ? 'Remove saved PYQ' : 'Save PYQ'}
                    className={`h-9 px-3 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ml-auto ${
                      isSaved
                        ? 'bg-[#E7F8EE] text-[#177A48]'
                        : 'bg-[#F4F5FA] text-[#2B2D38]'
                    }`}
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                    {isSaved ? 'Saved' : 'Save'}
                  </button>
                </div>

                {isDrawerOpen && (
                  <div className="pt-2 space-y-3 border-t border-black/[0.05] min-w-0">
                    {isSolving && !cachedSolution && (
                      <div className="rounded-2xl bg-[#F4F5FA] p-4 flex items-center gap-2.5 text-[12.5px] text-[#2B2D38]">
                        <Loader2 className="w-4 h-4 animate-spin text-[#3A42F8]" />
                        ApnaNil AI is deriving the solution, traps &amp; shortcut...
                      </div>
                    )}

                    {solveErr && (
                      <div className="rounded-2xl bg-[#FCECF4] p-3 text-[12px] text-[#9F1764] font-medium">
                        {solveErr}
                      </div>
                    )}

                    {cachedSolution && (
                      <div className="space-y-2.5 min-w-0">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="px-3 py-1.5 rounded-xl bg-[#E7F8EE] text-[#177A48] text-[12px] font-extrabold">
                            AI-Solved Answer — Verify on GateOverflow:{' '}
                            {cachedSolution.finalAnswer}
                          </span>
                          <button
                            type="button"
                            disabled={isSolving}
                            onClick={() => handleSolvePyqClick(pyq, true)}
                            className="h-8 px-3 rounded-xl bg-[#F4F5FA] text-[11.5px] font-semibold text-[#2B2D38] inline-flex items-center gap-1"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${isSolving ? 'animate-spin' : ''}`}
                            />
                            Regenerate
                          </button>
                        </div>

                        <div className="rounded-2xl bg-[#FAF9FE] border border-black/[0.04] p-3.5">
                          <p className="text-[11.5px] font-bold text-[#0E0E12] mb-1">
                            Step-by-Step Solution
                          </p>
                          <MathContent
                            content={cachedSolution.stepByStepSolution}
                            className="text-[13px]"
                          />
                        </div>

                        <div className="rounded-2xl bg-[#F4F5FA] p-3.5 space-y-1.5">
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

                        <div className="hero-gradient rounded-2xl p-3.5 text-white">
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

                        <div className="rounded-2xl bg-[#EBF4FF] p-3.5">
                          <p className="text-[11.5px] font-bold text-[#3A42F8] mb-0.5">
                            Shortcut / Trick &amp; Formula
                          </p>
                          <MathContent
                            content={cachedSolution.shortcutTrickAndFormula}
                            className="text-[12.5px]"
                          />
                        </div>

                        <div className="rounded-2xl bg-[#ECECFD]/65 p-3.5 space-y-2">
                          <p className="text-[11.5px] font-bold text-[#0E0E12]">
                            Short Revision Note
                          </p>
                          <MathContent
                            content={cachedSolution.shortRevisionNote}
                            className="text-[12.5px]"
                          />

                          <div className="flex flex-wrap items-center gap-2 pt-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                saveAndUpdateNote({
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
                              className="h-9 px-3.5 rounded-xl bg-[#0B0B0F] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <BookMarked className="w-3.5 h-3.5" />
                              {noteSaved ? 'Saved to Notes' : 'Save to Notes'}
                            </button>

                            <a
                              href={pyq.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-9 px-3.5 rounded-xl bg-white text-[#3A42F8] text-[12px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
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

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => {
                setPage((p) => Math.max(1, p - 1));
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="h-10 px-4 rounded-xl bg-white border border-black/[0.06] text-[12.5px] font-semibold text-[#0E0E12] flex items-center gap-1 disabled:opacity-40"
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
              className="h-10 px-4 rounded-xl bg-white border border-black/[0.06] text-[12.5px] font-semibold text-[#0E0E12] flex items-center gap-1 disabled:opacity-40"
            >
              Next
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Clean Scrollable PYQ Filters Bottom Sheet */}
      <AnimatePresence>
        {filterSheetOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setFilterSheetOpen(false)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[430px] bg-white rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-floating space-y-4 max-h-[82dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[17px] font-bold text-[#0E0E12]">
                    Filter PYQ Archive
                  </h3>
                  <p className="text-[11.5px] text-[#84889C]">
                    {filteredPyqs.length.toLocaleString()} matching questions
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFilterSheetOpen(false)}
                  className="w-8 h-8 rounded-full bg-[#F4F5FA] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                    Subject
                  </label>
                  <select
                    aria-label="Filter by subject"
                    value={pyqSubject}
                    onChange={(e) => {
                      setPyqSubject(e.target.value);
                      setPyqTopicTag('ALL');
                    }}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                  >
                    <option value="ALL">All 12 Subjects</option>
                    {GATE_CSE_2027_SUBJECTS.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                      GATE Year
                    </label>
                    <select
                      aria-label="Filter by year"
                      value={pyqYear}
                      onChange={(e) => setPyqYear(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                    >
                      <option value="ALL">All Years</option>
                      {availableYears.map((y) => (
                        <option key={y} value={String(y)}>
                          GATE {y}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                      Marks Weight
                    </label>
                    <select
                      aria-label="Filter by marks"
                      value={pyqMarks}
                      onChange={(e) =>
                        setPyqMarks(e.target.value as 'ALL' | '1' | '2')
                      }
                      className="w-full h-11 px-3.5 rounded-xl bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                    >
                      <option value="ALL">1M &amp; 2M</option>
                      <option value="1">1-Mark Only</option>
                      <option value="2">2-Marks Only</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                    Question Type
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['ALL', 'MCQ', 'MSQ', 'NAT'] as const).map((qt) => (
                      <button
                        key={qt}
                        type="button"
                        onClick={() => setPyqType(qt)}
                        className={`h-10 rounded-xl text-[12px] font-bold transition-colors ${
                          pyqType === qt
                            ? 'bg-[#0E0E12] text-white'
                            : 'bg-[#F4F5FA] text-[#2B2D38]'
                        }`}
                      >
                        {qt === 'ALL' ? 'All' : qt}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                    Topic Tag
                  </label>
                  <select
                    aria-label="Filter by topic tag"
                    value={pyqTopicTag}
                    onChange={(e) => setPyqTopicTag(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                  >
                    <option value="ALL">All Topic Tags</option>
                    {availableTopicTags.map((t) => (
                      <option key={t.tag} value={t.tag}>
                        {t.tag} ({t.cnt})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    resetAllFilters();
                    setFilterSheetOpen(false);
                  }}
                  className="h-11 rounded-2xl bg-[#F4F5FA] text-[#0E0E12] text-[13px] font-semibold"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() => setFilterSheetOpen(false)}
                  className="h-11 rounded-2xl bg-[#0B0B0F] text-white text-[13px] font-semibold"
                >
                  Apply ({filteredPyqs.length})
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Mode 1: Interactive PYQ Mutation Drawer */}
      <MutatePyqSheet
        pyq={mutatingPyq}
        pyqMutations={pyqMutations}
        onClose={() => setMutatingPyq(null)}
        onGenerateMutation={mutatePyq}
        onSaveToBank={async (mutQ) => {
          await bookmarkQuestion(mutQ);
          showPyqToast('Mutated PYQ saved to Question Bank');
        }}
        onAskQuestionInAi={(mutQ, ans) => {
          onAskMutatedInAi?.(mutQ, ans);
        }}
      />
    </div>
  );
};
