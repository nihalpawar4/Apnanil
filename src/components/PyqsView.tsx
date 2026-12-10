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
  Check,
  RotateCcw,
  GitCompareArrows,
  ChevronDown,
  ChevronUp,
  Terminal,
} from 'lucide-react';
import { CompletedPyqRecord, PyqSolution, Question, QuestionType } from '@/types';
import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import {
  GateRPyqItem,
  gaterItemToExamQuestion,
  loadGateRPyqs,
} from '@/lib/pyqLoader';
import { normalizeQuestionStem } from '@/lib/questionDedupe';
import {
  COMPLETED_PYQS_UPDATED_EVENT,
  deleteCompletedPyq,
  loadCompletedPyqs,
  loadTraps,
  saveCompletedPyq,
  saveTrapsBatch,
} from '@/lib/storageService';
import { buildTrapFromPyqRecord } from '@/lib/trapTracker';
import {
  CompletedPyqFilter,
  PyqStatusTab,
  evaluatePyqAnswer,
  filterAndOrderPyqs,
  formatCompletedShortDate,
} from '@/lib/pyqCompletion';
import { hasAttemptedQuestion, normalizeAnswerText } from '@/lib/scoring';
import { useBackgroundJobs } from '@/context/BackgroundJobsContext';
import { useActivityTracker } from '@/context/ActivityTrackerContext';
import { useToast } from '@/context/ToastContext';
import { MathContent } from './MathContent';
import { MutatePyqSheet } from './MutatePyqSheet';
import {
  DistractorAnatomySheet,
  DistractorTargetQuestion,
} from './DistractorAnatomySheet';
import { hasCodeSnippet } from '@/lib/codeDetect';
import { TraceCodeSheet, TraceCodeTarget } from './TraceCodeSheet';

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
    uid,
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
  const [pyqStatusTab, setPyqStatusTab] = useState<PyqStatusTab>('unsolved');
  const [completedFilter, setCompletedFilter] = useState<CompletedPyqFilter>('ALL');
  const [completedMap, setCompletedMap] = useState<Record<string, CompletedPyqRecord>>({});
  const [justCompletedIds, setJustCompletedIds] = useState<Set<string>>(new Set());
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string | string[]>>({});
  const [localAttemptStatus, setLocalAttemptStatus] = useState<
    Record<string, { checked: boolean; isCorrect: boolean | null }>
  >({});
  const [checkingPyqId, setCheckingPyqId] = useState<string | null>(null);
  const [reattemptingIds, setReattemptingIds] = useState<Set<string>>(new Set());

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
  const [mutatingPyq, setMutatingPyq] = useState<GateRPyqItem | null>(null);
  const { startActivity, completeActivity, failActivity } = useActivityTracker();
  const { showToast: pushGlobalToast } = useToast();
  const [distractorTarget, setDistractorTarget] =
    useState<DistractorTargetQuestion | null>(null);
  const [traceTarget, setTraceTarget] = useState<TraceCodeTarget | null>(null);
  const [expandedStudyToolsIds, setExpandedStudyToolsIds] = useState<Set<string>>(
    new Set()
  );

  const toggleStudyTools = (pyqId: string) => {
    setExpandedStudyToolsIds((prev) => {
      const next = new Set(prev);
      if (next.has(pyqId)) next.delete(pyqId);
      else next.add(pyqId);
      return next;
    });
  };

  const syncCompletedListToMap = (list: CompletedPyqRecord[]) => {
    const map: Record<string, CompletedPyqRecord> = {};
    for (const item of list) {
      if (item.pyqId) map[item.pyqId] = item;
    }
    setCompletedMap(map);
  };

  useEffect(() => {
    let active = true;
    void loadCompletedPyqs(uid).then((items) => {
      if (active) syncCompletedListToMap(items);
    });
    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<CompletedPyqRecord[]>)?.detail;
      if (Array.isArray(detail)) {
        syncCompletedListToMap(detail);
        if (detail.length === 0) {
          setJustCompletedIds(new Set());
          setLocalAttemptStatus({});
          setSelectedAnswers({});
        }
      } else {
        void loadCompletedPyqs(uid).then((items) => {
          if (active) syncCompletedListToMap(items);
        });
      }
    };
    window.addEventListener(COMPLETED_PYQS_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(COMPLETED_PYQS_UPDATED_EVENT, onUpdated);
    };
  }, [uid]);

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
    () =>
      new Set([
        ...(profile.solvedPyqIds || []),
        ...Object.keys(completedMap),
      ]),
    [profile.solvedPyqIds, completedMap]
  );

  const showPyqToast = (msg: string) => {
    pushGlobalToast(msg, 'success');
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
    setCompletedFilter('ALL');
    setJustCompletedIds(new Set());
  };

  const baseFilteredPyqs = useMemo(() => {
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

  const completedTotalCount = useMemo(() => {
    if (allPyqs.length === 0) return Object.keys(completedMap).length;
    return allPyqs.filter((p) => Boolean(completedMap[p.id])).length;
  }, [allPyqs, completedMap]);

  const unsolvedTotalCount = useMemo(() => {
    return Math.max(0, allPyqs.length - completedTotalCount);
  }, [allPyqs.length, completedTotalCount]);

  const filteredPyqs = useMemo(
    () =>
      filterAndOrderPyqs({
        baseFilteredPyqs,
        completedMap,
        statusTab: pyqStatusTab,
        completedFilter,
        justCompletedIds,
      }),
    [baseFilteredPyqs, completedMap, pyqStatusTab, completedFilter, justCompletedIds]
  );

  useEffect(() => {
    setPage(1);
    setJustCompletedIds(new Set());
  }, [
    pyqSubject,
    pyqYear,
    pyqType,
    pyqMarks,
    pyqTopicTag,
    searchQuery,
    pyqStatusTab,
    completedFilter,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredPyqs.length / PAGE_SIZE));
  const pagedPyqs = filteredPyqs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleSelectMcqOption = (pyqId: string, letter: string) => {
    if (localAttemptStatus[pyqId]?.checked) return;
    setSelectedAnswers((prev) => ({ ...prev, [pyqId]: letter }));
  };

  const handleToggleMsqOption = (pyqId: string, letter: string) => {
    if (localAttemptStatus[pyqId]?.checked) return;
    setSelectedAnswers((prev) => {
      const existing = Array.isArray(prev[pyqId]) ? (prev[pyqId] as string[]) : [];
      const next = existing.includes(letter)
        ? existing.filter((l) => l !== letter)
        : [...existing, letter].sort();
      return { ...prev, [pyqId]: next };
    });
  };

  const handleChangeNatAnswer = (pyqId: string, val: string) => {
    if (localAttemptStatus[pyqId]?.checked) return;
    setSelectedAnswers((prev) => ({ ...prev, [pyqId]: val }));
  };

  const handleCheckAndCompletePyq = async (pyq: GateRPyqItem) => {
    const userAns = selectedAnswers[pyq.id];
    if (!hasAttemptedQuestion(userAns)) return;

    setCheckingPyqId(pyq.id);
    try {
      let sol: PyqSolution | null = pyqSolutions[pyq.id] || null;
      if (!sol) {
        sol = await solvePyqFromTab(pyq, false);
      }

      const isCorrect = evaluatePyqAnswer(pyq, userAns, sol);
      const prevRec = completedMap[pyq.id];
      const nextRecord: CompletedPyqRecord = {
        pyqId: pyq.id,
        subject: pyq.subject,
        year: pyq.year,
        questionType: pyq.type,
        isCorrect,
        userAnswer: userAns,
        completedAt: new Date().toISOString(),
        attempts: (prevRec?.attempts || 0) + 1,
      };

      const updatedList = await saveCompletedPyq(nextRecord, uid);
      syncCompletedListToMap(updatedList);
      await markActivity(pyq.id);

      if (isCorrect === false) {
        const existingTraps = await loadTraps(uid);
        const candidateTrap = buildTrapFromPyqRecord(nextRecord, pyq.stemHtml);
        if (!existingTraps.some((t) => t.id === candidateTrap.id)) {
          await saveTrapsBatch([candidateTrap], uid);
        }
      }

      setLocalAttemptStatus((prev) => ({
        ...prev,
        [pyq.id]: { checked: true, isCorrect },
      }));
      setReattemptingIds((prev) => {
        const next = new Set(prev);
        next.delete(pyq.id);
        return next;
      });
      if (pyqStatusTab === 'unsolved') {
        setJustCompletedIds((prev) => new Set(prev).add(pyq.id));
      }
      if (sol) {
        setOpenSolutionIds((prev) => new Set(prev).add(pyq.id));
      }
      showPyqToast('Moved to Completed PYQs');
    } finally {
      setCheckingPyqId(null);
    }
  };

  const handleManualMarkDone = async (pyq: GateRPyqItem) => {
    const prevRec = completedMap[pyq.id];
    const nextRecord: CompletedPyqRecord = {
      pyqId: pyq.id,
      subject: pyq.subject,
      year: pyq.year,
      questionType: pyq.type,
      isCorrect: prevRec?.isCorrect ?? null,
      ...(selectedAnswers[pyq.id] !== undefined
        ? { userAnswer: selectedAnswers[pyq.id] }
        : prevRec?.userAnswer !== undefined
          ? { userAnswer: prevRec.userAnswer }
          : {}),
      completedAt: new Date().toISOString(),
      attempts: Math.max(1, prevRec?.attempts || 1),
    };
    const updatedList = await saveCompletedPyq(nextRecord, uid);
    syncCompletedListToMap(updatedList);
    await markActivity(pyq.id);
    if (pyqStatusTab === 'unsolved') {
      setJustCompletedIds((prev) => new Set(prev).add(pyq.id));
    }
    showPyqToast('Moved to Completed PYQs');
  };

  const handleUndoCompleted = async (pyqId: string) => {
    const updatedList = await deleteCompletedPyq(pyqId, uid);
    syncCompletedListToMap(updatedList);
    setJustCompletedIds((prev) => {
      const next = new Set(prev);
      next.delete(pyqId);
      return next;
    });
    setLocalAttemptStatus((prev) => {
      const next = { ...prev };
      delete next[pyqId];
      return next;
    });
    showPyqToast('Moved back to Unsolved');
  };

  const handleReAttemptPyq = (pyqId: string) => {
    setReattemptingIds((prev) => new Set(prev).add(pyqId));
    setSelectedAnswers((prev) => {
      const next = { ...prev };
      delete next[pyqId];
      return next;
    });
    setLocalAttemptStatus((prev) => {
      const next = { ...prev };
      delete next[pyqId];
      return next;
    });
  };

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
    const actId = startActivity({
      kind: 'solve_pyq',
      title: `Solving GATE ${pyq.year} PYQ...`,
    });

    try {
      const sol = await solvePyqFromTab(pyq, forceRegenerate);
      if (!sol) {
        const msg = 'Failed to solve PYQ via SubQ API.';
        setSolveErrors((prev) => ({
          ...prev,
          [pyq.id]: msg,
        }));
        failActivity(actId, msg, {
          onRetry: () => void handleSolvePyqClick(pyq, forceRegenerate),
        });
      } else {
        completeActivity(actId, {
          title: `GATE ${pyq.year} Solution Ready ✓`,
          onOpen: () =>
            setOpenSolutionIds((prev) => new Set(prev).add(pyq.id)),
        });
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to reach SubQ solver.';
      setSolveErrors((prev) => ({
        ...prev,
        [pyq.id]: msg,
      }));
      failActivity(actId, msg, {
        onRetry: () => void handleSolvePyqClick(pyq, forceRegenerate),
      });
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
              ? `${allPyqs.length.toLocaleString()} GATE CSE PYQs · ${completedTotalCount} completed`
              : 'Loading official GateR PYQ archive...'}
          </p>
        </div>

        <button
          type="button"
          disabled={loadingPyqs}
          onClick={() => void fetchPyqBank(true)}
          className="h-9 px-3 rounded-xl glass-pill text-[#0E0E12] dark:text-[#F5F5F7] text-[12px] font-semibold inline-flex items-center gap-1.5 shrink-0 ui-press"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 text-[#2563EB] dark:text-[#2997FF] ${loadingPyqs ? 'animate-spin' : ''}`}
          />
          {loadingPyqs ? 'Syncing...' : 'Sync'}
        </button>
      </header>

      {/* Clean 2-Segment Unsolved / Completed Switcher */}
      <div
        role="tablist"
        aria-label="PYQ completion status"
        className="glass-pill p-1 rounded-2xl grid grid-cols-2 gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={pyqStatusTab === 'unsolved'}
          onClick={() => {
            setJustCompletedIds(new Set());
            setPyqStatusTab('unsolved');
          }}
          className={`h-9 px-3 rounded-xl text-[12.5px] font-bold flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
            pyqStatusTab === 'unsolved'
              ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] shadow-sm'
              : 'text-[#4E5468] dark:text-[#A1A1A6] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7]'
          }`}
        >
          <span>Unsolved</span>
          <span
            className={`text-[11px] font-semibold tabular-nums ${
              pyqStatusTab === 'unsolved' ? 'text-white/75 dark:text-[#000000]/70' : 'text-[#7C849E] dark:text-[#6E6E73]'
            }`}
          >
            {unsolvedTotalCount.toLocaleString()}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pyqStatusTab === 'completed'}
          onClick={() => {
            setJustCompletedIds(new Set());
            setPyqStatusTab('completed');
          }}
          className={`h-9 px-3 rounded-xl text-[12.5px] font-bold flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
            pyqStatusTab === 'completed'
              ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] shadow-sm'
              : 'text-[#4E5468] dark:text-[#A1A1A6] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7]'
          }`}
        >
          <span>Completed</span>
          <span
            className={`text-[11px] font-semibold tabular-nums ${
              pyqStatusTab === 'completed' ? 'text-white/75 dark:text-[#000000]/70' : 'text-[#7C849E] dark:text-[#6E6E73]'
            }`}
          >
            {completedTotalCount.toLocaleString()}
          </span>
        </button>
      </div>

      {/* Calm Search + Single Filters Button Card */}
      <div className="glass-card !rounded-[24px] p-3.5 space-y-2.5 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#7C849E] dark:text-[#A1A1A6] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search questions, year, formula..."
              className="w-full h-10 pl-9 pr-3 rounded-xl glass-inset text-[13px] text-[#0E0E12] dark:text-[#F5F5F7] placeholder:text-[#7C849E] dark:placeholder:text-[#6E6E73] outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setFilterSheetOpen(true)}
            className={`h-10 px-3.5 rounded-xl border text-[12.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors ${
              activeFilterCount > 0
                ? 'bg-blue-500/12 dark:bg-[#2997FF]/18 border-blue-500/25 dark:border-[#2997FF]/35 text-[#2563EB] dark:text-[#2997FF]'
                : 'glass-inset text-[#0E0E12] dark:text-[#F5F5F7]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>
              Filters{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ''}
            </span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-[12px] px-0.5 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-medium text-[#84889C] tabular-nums">
              {filteredPyqs.length.toLocaleString()}{' '}
              {pyqStatusTab === 'completed' ? 'completed' : 'matching'} questions
            </span>
            {(activeFilterCount > 0 ||
              searchQuery.trim() !== '' ||
              (pyqStatusTab === 'completed' && completedFilter !== 'ALL')) && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="font-semibold text-[#3A42F8] hover:underline"
              >
                Reset
              </button>
            )}
          </div>

          {pyqStatusTab === 'completed' && (
            <select
              aria-label="Filter completed attempts"
              value={completedFilter}
              onChange={(e) =>
                setCompletedFilter(e.target.value as CompletedPyqFilter)
              }
              className="h-8 px-2.5 rounded-xl bg-[#F4F5FA] border border-[#E6E8F2] text-[11.5px] font-semibold text-[#0E0E12] outline-none shrink-0"
            >
              <option value="ALL">All Completed</option>
              <option value="CORRECT">Solved Correctly</option>
              <option value="WRONG">Wrong Attempts</option>
            </select>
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

      {/* PYQ List */}
      {loadingPyqs ? (
        <div className="glass-card !rounded-[24px] p-8 flex flex-col items-center justify-center text-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#2563EB] dark:text-[#2997FF] mb-2" />
          <p className="text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]">
            Loading GateR PYQ Archive...
          </p>
        </div>
      ) : pagedPyqs.length === 0 ? (
        <div className="glass-card !rounded-[24px] p-6 text-center space-y-3">
          <div className="space-y-1">
            <p className="text-[14px] font-bold text-[#0E0E12] dark:text-[#F5F5F7]">
              {pyqStatusTab === 'completed'
                ? completedTotalCount === 0
                  ? 'No completed PYQs yet'
                  : 'No completed PYQs match this filter'
                : 'No unsolved PYQs match this filter'}
            </p>
            <p className="text-[12.5px] text-[#7C849E] dark:text-[#A1A1A6]">
              {pyqStatusTab === 'completed'
                ? completedTotalCount === 0
                  ? 'Check an answer or tap Done on any PYQ card to track your solved history here.'
                  : 'Try resetting Subject, Year, or Result filters to view all solved PYQs.'
                : 'Try adjusting your search or resetting active filters.'}
            </p>
          </div>
          {pyqStatusTab === 'completed' && completedTotalCount === 0 && (
            <button
              type="button"
              onClick={() => setPyqStatusTab('unsolved')}
              className="h-9 px-4 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[12px] font-bold ui-press"
            >
              Browse Unsolved PYQs
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3 min-w-0">
          {pagedPyqs.map((pyq) => {
            const examQ = gaterItemToExamQuestion(pyq);
            const normStem = normalizeQuestionStem(examQ.question);
            const isSaved =
              bookmarkedIds.has(pyq.id) ||
              (Boolean(normStem) && bookmarkedStems.has(normStem));
            const completedRec = completedMap[pyq.id];
            const isCompleted = Boolean(completedRec);
            const isJustCompleted = justCompletedIds.has(pyq.id);
            const isReattempting = reattemptingIds.has(pyq.id);
            const showCompletedBanner = isCompleted && !isReattempting;
            const attemptState = localAttemptStatus[pyq.id];
            const currentAns = selectedAnswers[pyq.id];
            const displayAns =
              currentAns !== undefined
                ? currentAns
                : !isReattempting
                  ? completedRec?.userAnswer
                  : undefined;
            const checkedResult =
              attemptState?.checked
                ? attemptState.isCorrect
                : showCompletedBanner && completedRec
                  ? completedRec.isCorrect
                  : undefined;
            const isCheckingAns = checkingPyqId === pyq.id;
            const isPracticed = isCompleted || solvedPyqSet.has(pyq.id);
            const cachedSolution = pyqSolutions[pyq.id];
            const isSolving = solvingIds.has(pyq.id);
            const isDrawerOpen = openSolutionIds.has(pyq.id);
            const solveErr = solveErrors[pyq.id];
            const noteSaved = savedNoteIds.has(pyq.id);
            const cardHasCode = hasCodeSnippet(pyq.stemHtml);
            const toolsAutoExpanded =
              isCompleted ||
              showCompletedBanner ||
              Boolean(attemptState?.checked) ||
              isDrawerOpen;
            const isStudyToolsOpen =
              toolsAutoExpanded || expandedStudyToolsIds.has(pyq.id);

            return (
              <article
                key={pyq.id}
                className="glass-card !rounded-[24px] p-4 space-y-3 min-w-0"
              >
                {/* Calm Editorial Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          completedRec?.isCorrect === true
                            ? 'bg-[#177A48]'
                            : completedRec?.isCorrect === false
                              ? 'bg-[#EA36A5]'
                              : isCompleted
                                ? 'bg-[#3A42F8]'
                                : 'bg-[#EA36A5]'
                        }`}
                      />
                      <span className="text-[11.5px] font-semibold text-[#84889C] truncate">
                        {pyqStatusTab === 'completed' ? `PYQ ${pyq.year}` : `GATE ${pyq.year}`}
                        {pyq.paperSet ? ` ${pyq.paperSet}` : ''} · {pyq.subject} ·{' '}
                        {pyq.type} (+{pyq.marks})
                      </span>
                      {!isCompleted && isPracticed && (
                        <CheckCircle2
                          aria-label="Practiced"
                          className="w-3.5 h-3.5 text-[#177A48] shrink-0"
                        />
                      )}
                    </div>

                    {showCompletedBanner && completedRec && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                        {completedRec.isCorrect === true ? (
                          <span className="font-semibold text-[#177A48]">
                            ● Solved · Correct ✓
                          </span>
                        ) : completedRec.isCorrect === false ? (
                          <span className="font-semibold text-[#9F1764]">
                            ● Attempted · Wrong ✗
                          </span>
                        ) : (
                          <span className="font-semibold text-[#3A42F8]">
                            ● Marked Done ✓
                          </span>
                        )}
                        <span className="text-[#84889C]">
                          · {formatCompletedShortDate(completedRec.completedAt)}
                        </span>
                        {completedRec.userAnswer !== undefined && (
                          <span className="text-[#84889C]">
                            · Ans: {normalizeAnswerText(completedRec.userAnswer)}
                          </span>
                        )}
                        {isJustCompleted && pyqStatusTab === 'unsolved' && (
                          <span className="px-2 py-0.5 rounded-lg bg-[#E7F8EE] text-[#177A48] text-[10.5px] font-bold">
                            Marked Completed ✓
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="hidden sm:inline text-[11px] font-medium text-[#84889C]">
                      {pyq.title}
                    </span>
                    {!isCompleted ? (
                      <button
                        type="button"
                        onClick={() => handleManualMarkDone(pyq)}
                        aria-label="Mark Done"
                        title="Mark Done"
                        className="h-7 px-2 rounded-lg bg-[#F4F5FA] hover:bg-[#E7F8EE] text-[#2B2D38] hover:text-[#177A48] text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                      >
                        <Check className="w-3 h-3" />
                        Done
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleUndoCompleted(pyq.id)}
                        aria-label="Move back to Unsolved"
                        title="Move back to Unsolved"
                        className="h-7 px-2 rounded-lg bg-[#F4F5FA] hover:bg-[#FCECF4] text-[#84889C] hover:text-[#9F1764] text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Undo
                      </button>
                    )}
                  </div>
                </div>

                <MathContent content={pyq.stemHtml} isHtml />

                {pyq.optionsHtml && pyq.optionsHtml.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2 pt-0.5">
                    {pyq.optionsHtml.map((optHtml, i) => {
                      const letter = String.fromCharCode(65 + i);
                      const isSelected =
                        pyq.type === 'MSQ'
                          ? Array.isArray(displayAns) && displayAns.includes(letter)
                          : displayAns === letter;
                      const isDisabledOpt = Boolean(attemptState?.checked) || (isCompleted && !isReattempting);
                      const isCheckedCard = Boolean(attemptState?.checked) || showCompletedBanner;

                      return (
                        <button
                          key={letter}
                          type="button"
                          disabled={isDisabledOpt}
                          onClick={() =>
                            pyq.type === 'MSQ'
                              ? handleToggleMsqOption(pyq.id, letter)
                              : handleSelectMcqOption(pyq.id, letter)
                          }
                          className={`w-full text-left rounded-2xl px-3.5 py-2.5 flex items-start gap-2.5 min-w-0 border transition-colors ${
                            isSelected
                              ? isCheckedCard
                                ? checkedResult === true
                                  ? 'bg-[#E7F8EE] dark:bg-emerald-500/15 border-[#177A48]/40 dark:border-emerald-400/35'
                                  : checkedResult === false
                                    ? 'bg-[#FCECF4] dark:bg-rose-500/15 border-[#EA36A5]/45 dark:border-rose-400/35'
                                    : 'bg-blue-500/12 dark:bg-[#2997FF]/18 border-[#2563EB]/40 dark:border-[#2997FF]/45'
                                : 'bg-blue-500/12 dark:bg-[#2997FF]/18 border-[#2563EB]/45 dark:border-[#2997FF]/45'
                              : 'glass-inset hover:border-[#93C5FD]/60 dark:hover:border-white/[0.16]'
                          }`}
                        >
                          <span
                            className={`w-6 h-6 rounded-full text-[11.5px] font-bold flex items-center justify-center shrink-0 mt-0.5 border ${
                              isSelected
                                ? 'bg-[#2563EB] dark:bg-[#2997FF] text-white dark:text-[#000000] border-[#2563EB] dark:border-[#2997FF]'
                                : 'glass-pill text-[#0E0E12] dark:text-[#F5F5F7]'
                            }`}
                          >
                            {letter}
                          </span>
                          <div className="flex-1 min-w-0">
                            <MathContent
                              content={optHtml}
                              isHtml
                              className="text-[13px]"
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  (!isCompleted || isReattempting || attemptState?.checked) && (
                    <div className="pt-0.5">
                      <input
                        type="text"
                        inputMode="decimal"
                        disabled={Boolean(attemptState?.checked)}
                        value={typeof currentAns === 'string' ? currentAns : ''}
                        onChange={(e) => handleChangeNatAnswer(pyq.id, e.target.value)}
                        placeholder="Enter NAT answer..."
                        className="w-full h-10 px-3.5 rounded-xl bg-[#F6F7FB] border border-[#E6E8F2] text-[13px] font-medium text-[#0E0E12] placeholder:text-[#84889C] outline-none focus:border-[#3A42F8]/50"
                      />
                    </div>
                  )
                )}

                {(!isCompleted || isReattempting) && !attemptState?.checked && hasAttemptedQuestion(currentAns) && (
                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={isCheckingAns}
                      onClick={() => handleCheckAndCompletePyq(pyq)}
                      className="h-9 px-3.5 rounded-xl bg-[#0B0B0F] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                    >
                      {isCheckingAns ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Checking Answer...
                        </>
                      ) : (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Check Answer
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isCheckingAns}
                      onClick={() =>
                        setSelectedAnswers((prev) => {
                          const next = { ...prev };
                          delete next[pyq.id];
                          return next;
                        })
                      }
                      className="text-[12px] font-semibold text-[#84889C] hover:text-[#0E0E12]"
                    >
                      Clear
                    </button>
                  </div>
                )}

                {isCompleted && !isReattempting && (
                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => handleReAttemptPyq(pyq.id)}
                      className="h-8 px-3 rounded-xl bg-[#EBF4FF] text-[#2648B8] text-[11.5px] font-semibold inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Re-Attempt
                    </button>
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

                {!toolsAutoExpanded && (
                  <button
                    type="button"
                    onClick={() => toggleStudyTools(pyq.id)}
                    className="w-full h-8 px-3 rounded-xl glass-inset flex items-center justify-between text-[11.5px] font-semibold text-[#4E5468] dark:text-[#A1A1A6] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7] ui-press"
                  >
                    <span>
                      Study Tools{' '}
                      <span className="font-normal text-[#7C849E] dark:text-[#6E6E73]">
                        {cardHasCode
                          ? '(Trace Code · AI Solution · Twist)'
                          : '(AI Solution · Twist · Ask AI)'}
                      </span>
                    </span>
                    {isStudyToolsOpen ? (
                      <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    )}
                  </button>
                )}

                {isStudyToolsOpen && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-black/[0.05] dark:border-white/[0.08]">
                    {cardHasCode && (
                      <button
                        type="button"
                        onClick={() =>
                          setTraceTarget({
                            id: pyq.id,
                            codeText: pyq.stemHtml,
                            questionText: pyq.stemHtml,
                            subject: pyq.subject,
                            label: `GATE ${pyq.year} · ${pyq.subject}`,
                          })
                        }
                        className="h-9 px-3.5 rounded-xl bg-sky-500/12 dark:bg-[#2997FF]/18 hover:bg-[#2563EB] hover:text-white text-[#2563EB] dark:text-[#2997FF] text-[12px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ui-press"
                      >
                        <Terminal className="w-3.5 h-3.5" />
                        Trace Code
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isSolving}
                      onClick={() => handleSolvePyqClick(pyq, false)}
                      className="h-9 px-3.5 rounded-xl bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ui-press"
                    >
                      {isSolving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-[#93C5FD] dark:text-[#2563EB]" />
                      )}
                      {isSolving
                        ? 'Loading...'
                        : cachedSolution
                          ? isDrawerOpen
                            ? 'Hide Solution'
                            : 'AI Solution'
                          : 'Solve with AI'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setMutatingPyq(pyq)}
                      title="Flip 1 rule to see how IIT changes the answer"
                      className="h-9 px-3.5 rounded-xl bg-blue-500/12 dark:bg-[#2997FF]/18 hover:bg-[#2563EB] hover:text-white text-[#2563EB] dark:text-[#2997FF] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ui-press"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      Twist This PYQ
                    </button>

                    {(pyq.type === 'MCQ' || pyq.type === 'MSQ') &&
                      pyq.optionsHtml &&
                      pyq.optionsHtml.length >= 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDistractorTarget({
                              questionId: pyq.id,
                              questionText: pyq.stemHtml,
                              questionType: pyq.type,
                              options: pyq.optionsHtml,
                              correctAnswer: cachedSolution?.finalAnswer,
                              subject: pyq.subject,
                            })
                          }
                          title="See the trap behind each wrong choice"
                          className="h-9 px-3 rounded-xl glass-inset text-[#0E0E12] dark:text-[#F5F5F7] hover:text-[#2563EB] dark:hover:text-[#2997FF] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ui-press"
                        >
                          <GitCompareArrows className="w-3.5 h-3.5" />
                          Why Options Fail
                        </button>
                      )}

                    <a
                      href={pyq.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-3 rounded-xl glass-inset text-[#2563EB] dark:text-[#2997FF] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ui-press"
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
                      className="h-9 px-3 rounded-xl glass-inset text-[#2563EB] dark:text-[#2997FF] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ui-press"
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
                          removed
                            ? 'Removed from Question Bank'
                            : 'Saved to Question Bank'
                        );
                      }}
                      aria-label={isSaved ? 'Remove saved PYQ' : 'Save PYQ'}
                      className={`h-9 px-3 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ml-auto ui-press ${
                        isSaved
                          ? 'bg-[#E7F8EE] dark:bg-emerald-500/15 text-[#177A48] dark:text-emerald-300'
                          : 'glass-inset text-[#0E0E12] dark:text-[#F5F5F7]'
                      }`}
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                      {isSaved ? 'Saved' : 'Save'}
                    </button>
                  </div>
                )}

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

                        <div className="rounded-2xl glass-inset p-3.5 space-y-1.5">
                          <p className="text-[11.5px] font-bold text-[#0E0E12] dark:text-[#F5F5F7]">
                            Why Options Fail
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
                setJustCompletedIds(new Set());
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
                setJustCompletedIds(new Set());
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
              className="w-full max-w-[430px] glass-sheet rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-floating space-y-4 max-h-[82dvh] overflow-y-auto"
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

      <DistractorAnatomySheet
        target={distractorTarget}
        uid={uid}
        onClose={() => setDistractorTarget(null)}
      />

      <TraceCodeSheet
        target={traceTarget}
        uid={uid}
        onClose={() => setTraceTarget(null)}
      />
    </div>
  );
};
