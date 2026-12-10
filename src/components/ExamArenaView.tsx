'use client';

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronLeft,
  Clock,
  Calculator,
  LayoutGrid,
  Delete,
  ArrowRight,
  Bookmark,
  Check,
  X,
  Loader2,
  Eraser,
  MessageSquare,
  PauseCircle,
  Play,
  Send,
} from 'lucide-react';
import { Question, TestConfig } from '@/types';
import {
  formatTimerMMSS,
  getNegativeMarkForQuestion,
  hasAttemptedQuestion,
  optionIndexToLetter,
} from '@/lib/scoring';
import { MathMarkdown } from './MathMarkdown';
import { MermaidDiagram } from './MermaidDiagram';
import { GateCalculatorModal } from './GateCalculatorModal';
import {
  CounterexampleQuickInput,
  NatPrecisionQuickCheck,
  StepLockCheckpointPanel,
} from './EliteArenaWidgets';

export interface ExamArenaSnapshot {
  currentIndex: number;
  visitedIds: string[];
  answers: Record<string, string | string[]>;
  markedIds: string[];
  questionTimes: Record<string, number>;
  remainingSec: number;
  elapsedUntimedSec: number;
}

interface ExamArenaViewProps {
  config: TestConfig;
  questions: Question[];
  totalTargetCount: number;
  loadingBatches: boolean;
  loadedBatches: number;
  totalBatches: number;
  initialSnapshot?: ExamArenaSnapshot | null;
  onExit: () => void;
  onSaveAndExit: (snapshot: ExamArenaSnapshot) => Promise<void> | void;
  onAutoSaveSnapshot?: (snapshot: ExamArenaSnapshot) => void;
  onAskApnaNilQuestion?: (
    question: Question,
    index: number,
    userAnswer: string | string[] | undefined,
    snapshot: ExamArenaSnapshot
  ) => void;
  onSubmitTest: (result: {
    answers: Record<string, string | string[]>;
    questionTimes: Record<string, number>;
    markedForReview: string[];
    timeTakenSec: number;
  }) => void;
}

export const ExamArenaView: React.FC<ExamArenaViewProps> = ({
  config,
  questions,
  totalTargetCount,
  loadingBatches,
  loadedBatches,
  totalBatches,
  initialSnapshot,
  onExit,
  onSaveAndExit,
  onAutoSaveSnapshot,
  onAskApnaNilQuestion,
  onSubmitTest,
}) => {
  const [currentIndex, setCurrentIndex] = useState(
    initialSnapshot?.currentIndex ?? 0
  );
  const [visitedIds, setVisitedIds] = useState<string[]>(
    initialSnapshot?.visitedIds ?? []
  );
  const [answers, setAnswers] = useState<Record<string, string | string[]>>(
    initialSnapshot?.answers ?? {}
  );
  const [markedIds, setMarkedIds] = useState<string[]>(
    initialSnapshot?.markedIds ?? []
  );
  const [questionTimes, setQuestionTimes] = useState<Record<string, number>>(
    initialSnapshot?.questionTimes ?? {}
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [summaryModalOpen, setSummaryModalOpen] = useState(false);
  const [exitModalOpen, setExitModalOpen] = useState(false);
  const [savingExit, setSavingExit] = useState(false);

  const isUntimed = Boolean(config.untimed);
  const totalSec = Math.max(60, config.durationMinutes * 60);
  const [remainingSec, setRemainingSec] = useState(
    initialSnapshot?.remainingSec && initialSnapshot.remainingSec > 0
      ? initialSnapshot.remainingSec
      : totalSec
  );
  const [elapsedUntimedSec, setElapsedUntimedSec] = useState(
    initialSnapshot?.elapsedUntimedSec ?? 0
  );
  const qStartRef = useRef<number>(Date.now());
  const hasInteractedRef = useRef(false);

  useEffect(() => {
    if (questions.length > 0 && currentIndex >= questions.length) {
      setCurrentIndex(questions.length - 1);
    }
  }, [questions.length, currentIndex]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (isUntimed) {
        setElapsedUntimedSec((p) => p + 1);
      } else {
        setRemainingSec((prev) => (prev <= 1 ? 0 : prev - 1));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [isUntimed]);

  const latestSnapshotRef = useRef<ExamArenaSnapshot>({
    currentIndex,
    visitedIds,
    answers,
    markedIds,
    questionTimes,
    remainingSec,
    elapsedUntimedSec,
  });

  useEffect(() => {
    latestSnapshotRef.current = {
      currentIndex,
      visitedIds,
      answers,
      markedIds,
      questionTimes,
      remainingSec,
      elapsedUntimedSec,
    };
  }, [
    currentIndex,
    visitedIds,
    answers,
    markedIds,
    questionTimes,
    remainingSec,
    elapsedUntimedSec,
  ]);

  // Auto-save every 15 seconds & on visibilitychange
  useEffect(() => {
    if (!onAutoSaveSnapshot || questions.length === 0) return;
    const interval = window.setInterval(() => {
      onAutoSaveSnapshot(latestSnapshotRef.current);
    }, 15000);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        onAutoSaveSnapshot(latestSnapshotRef.current);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [onAutoSaveSnapshot, questions.length]);

  // Auto-save when answers change after interaction
  useEffect(() => {
    if (!hasInteractedRef.current || !onAutoSaveSnapshot || questions.length === 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      onAutoSaveSnapshot(latestSnapshotRef.current);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [answers, markedIds, onAutoSaveSnapshot, questions.length]);

  const currentQ = questions[currentIndex];

  useEffect(() => {
    if (!currentQ) return;
    setVisitedIds((prev) =>
      prev.includes(currentQ.id) ? prev : [...prev, currentQ.id]
    );
    qStartRef.current = Date.now();
  }, [currentQ]);

  const recordTimeForCurrent = () => {
    if (!currentQ) return questionTimes;
    const spent = Math.max(1, Math.round((Date.now() - qStartRef.current) / 1000));
    const next = {
      ...questionTimes,
      [currentQ.id]: (questionTimes[currentQ.id] || 0) + spent,
    };
    setQuestionTimes(next);
    qStartRef.current = Date.now();
    return next;
  };

  useEffect(() => {
    if (!isUntimed && remainingSec === 0 && questions.length > 0) {
      onSubmitTest({
        answers,
        questionTimes,
        markedForReview: markedIds,
        timeTakenSec: totalSec,
      });
    }
  }, [
    isUntimed,
    remainingSec,
    questions.length,
    answers,
    questionTimes,
    markedIds,
    totalSec,
    onSubmitTest,
  ]);

  if (!currentQ) {
    return (
      <div className="min-h-dvh app-bg flex flex-col items-center justify-center px-4 text-center">
        <div className="swiss-card p-6 max-w-[360px] w-full flex flex-col items-center space-y-3">
          <Loader2 className="w-8 h-8 animate-spin text-[#3A42F8]" />
          <div>
            <h2 className="text-[17px] font-bold text-[#0E0E12]">
              Preparing GATE CBT Arena
            </h2>
            <p className="text-[12.5px] text-[#84889C] mt-1">
              Generating unique non-repeating Batch 1 questions...
            </p>
          </div>
          <button
            type="button"
            onClick={onExit}
            className="h-10 px-4 rounded-full bg-[#F4F5FA] text-[12.5px] font-bold text-[#2B2D38]"
          >
            Run in Background
          </button>
        </div>
      </div>
    );
  }

  const currentAns = answers[currentQ.id];
  const isMarked = markedIds.includes(currentQ.id);
  const elapsedSec = isUntimed
    ? Math.max(1, elapsedUntimedSec)
    : Math.max(1, totalSec - remainingSec);

  const handleClearResponse = () => {
    hasInteractedRef.current = true;
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[currentQ.id];
      return next;
    });
  };

  const handlePrev = () => {
    if (currentIndex <= 0) return;
    recordTimeForCurrent();
    setCurrentIndex((i) => Math.max(0, i - 1));
  };

  const handleMarkAndNext = () => {
    recordTimeForCurrent();
    setMarkedIds((prev) =>
      prev.includes(currentQ.id) ? prev : [...prev, currentQ.id]
    );
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((i) => i + 1);
    } else {
      setSummaryModalOpen(true);
    }
  };

  const handleSaveAndNext = () => {
    recordTimeForCurrent();
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((i) => i + 1);
    } else {
      setSummaryModalOpen(true);
    }
  };

  const handleNatKey = (key: string) => {
    hasInteractedRef.current = true;
    const cur = typeof currentAns === 'string' ? currentAns : '';
    let next = cur;
    if (key === 'CLEAR') next = '';
    else if (key === 'BACK') next = cur.slice(0, -1);
    else if (key === '-') next = cur.startsWith('-') ? cur.slice(1) : `-${cur}`;
    else if (key === '.') {
      if (!cur.includes('.')) next = cur === '' || cur === '-' ? `${cur}0.` : `${cur}.`;
    } else if (cur.length < 14) {
      next = cur + key;
    }
    setAnswers((prev) => ({ ...prev, [currentQ.id]: next }));
  };

  const neg = getNegativeMarkForQuestion(currentQ);
  const markingLabel =
    currentQ.type === 'MCQ'
      ? `MCQ • +${currentQ.marks} / -${neg}`
      : `${currentQ.type} • +${currentQ.marks} / 0`;

  const sourceBadge =
    currentQ.source === 'VERIFIED_PYQ' && currentQ.year
      ? `Verified PYQ ${currentQ.year}${currentQ.paperSet ? ` ${currentQ.paperSet}` : ''}`
      : 'ApnaNil AI Practice';

  // Official GATE Summary Counts
  const answeredAndMarked = questions.filter(
    (q) => hasAttemptedQuestion(answers[q.id]) && markedIds.includes(q.id)
  ).length;
  const answeredOnly = questions.filter(
    (q) => hasAttemptedQuestion(answers[q.id]) && !markedIds.includes(q.id)
  ).length;
  const markedOnly = questions.filter(
    (q) => !hasAttemptedQuestion(answers[q.id]) && markedIds.includes(q.id)
  ).length;
  const notVisited = questions.filter((q) => !visitedIds.includes(q.id)).length;
  const notAnswered = Math.max(
    0,
    questions.length - answeredOnly - answeredAndMarked - markedOnly - notVisited
  );

  return (
    <div className="min-h-dvh app-bg pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
      <div className="max-w-[760px] mx-auto px-4 pt-[max(0.75rem,env(safe-area-inset-top))] space-y-3">
        {/* Exam Header */}
        <header className="flex items-center justify-between gap-2 py-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setExitModalOpen(true)}
              aria-label="Pause or Exit test"
              className="w-10 h-10 rounded-full glass-pill flex items-center justify-center text-[#0E0E12] dark:text-[#F5F5F7] shrink-0 ui-press"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-[16px] sm:text-[18px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F5F5F7] truncate">
                {config.title}
              </h1>
              <p className="text-[11.5px] text-[#7C849E] dark:text-[#A1A1A6] truncate">
                {currentQ.subject} • {currentQ.topic}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="h-9 px-3 rounded-full glass-pill text-[12px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] flex items-center gap-1.5 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#2997FF]" />
              {isUntimed
                ? `Untimed • ${formatTimerMMSS(elapsedUntimedSec)}`
                : formatTimerMMSS(remainingSec)}
            </span>

            <button
              type="button"
              onClick={() => setCalcOpen(true)}
              aria-label="Open Scientific Calculator"
              className="w-9 h-9 rounded-full bg-blue-500/12 dark:bg-[#2997FF]/18 text-[#2563EB] dark:text-[#2997FF] flex items-center justify-center ui-press"
            >
              <Calculator className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open Question Palette"
              className="h-9 pl-2.5 pr-2 rounded-full glass-pill flex items-center gap-1.5 ui-press"
            >
              <LayoutGrid className="w-4 h-4 text-[#0E0E12] dark:text-[#F5F5F7]" />
              <span className="px-1.5 py-0.5 rounded-full bg-blue-500/12 dark:bg-[#2997FF]/20 text-[#2563EB] dark:text-[#2997FF] text-[11px] font-bold tabular-nums">
                {questions.length}
              </span>
            </button>
          </div>
        </header>

        {/* Question Meta Strip */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-3 py-1 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[12px] font-bold tabular-nums">
            Q {currentIndex + 1} / {Math.max(questions.length, totalTargetCount)}
          </span>
          <span className="px-3 py-1 rounded-full bg-[#E7F8EE] text-[#177A48] text-[12px] font-bold tabular-nums">
            {markingLabel}
          </span>
          <span
            className={`px-3 py-1 rounded-full text-[11.5px] font-bold ${
              currentQ.source === 'VERIFIED_PYQ'
                ? 'bg-[#FCECF4] text-[#9F1764]'
                : 'bg-white text-[#2B2D38] border border-black/[0.06]'
            }`}
          >
            {sourceBadge}
          </span>

          {currentQ.secondarySubject && (
            <span className="px-3 py-1 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[11.5px] font-bold">
              {currentQ.subject} × {currentQ.secondarySubject} · {currentQ.marks} Marks
            </span>
          )}

          {loadingBatches && (
            <span className="ml-auto px-3 py-1 rounded-full bg-[#EBF4FF] text-[#3A42F8] text-[11px] font-bold flex items-center gap-1.5 tabular-nums">
              <Loader2 className="w-3 h-3 animate-spin" />
              Loaded {questions.length}/{totalTargetCount} Qs ({loadedBatches}/{totalBatches})
            </span>
          )}
        </div>

        {/* Question Card */}
        <motion.div
          key={currentQ.id}
          initial={{ opacity: 0, x: 6 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.16 }}
          className="swiss-card p-5 space-y-4"
        >
          <MathMarkdown
            content={currentQ.question}
            isHtml={currentQ.source === 'VERIFIED_PYQ' ? true : undefined}
          />

          {currentQ.mermaidCode && <MermaidDiagram code={currentQ.mermaidCode} />}

          {/* Mode 2: Counterexample Claim Attack + Optional Typed Counterexample */}
          {currentQ.eliteMode === 'counterexample' && (
            <CounterexampleQuickInput
              question={currentQ}
              onVerifiedCounterexample={() => {
                if (currentQ.type === 'MCQ' && typeof currentQ.correctAnswer === 'string') {
                  hasInteractedRef.current = true;
                  setAnswers((prev) => ({
                    ...prev,
                    [currentQ.id]: String(currentQ.correctAnswer),
                  }));
                }
              }}
            />
          )}

          {/* Mode 5: Step-Lock Dry-Run Interactive Checkpoint Tracer */}
          {currentQ.eliteMode === 'step_lock' &&
            currentQ.checkpoints &&
            currentQ.checkpoints.length > 0 && (
              <StepLockCheckpointPanel
                question={currentQ}
                onStepComplete={(finalVal) => {
                  hasInteractedRef.current = true;
                  setAnswers((prev) => ({ ...prev, [currentQ.id]: finalVal }));
                }}
              />
            )}

          {/* MCQ */}
          {currentQ.type === 'MCQ' && currentQ.options && (
            <div className="space-y-2.5 pt-1">
              {currentQ.options.map((optText, idx) => {
                const letter = optionIndexToLetter(idx);
                const selected = currentAns === letter;
                return (
                  <button
                    key={letter}
                    type="button"
                    onClick={() => {
                      hasInteractedRef.current = true;
                      setAnswers((prev) => ({ ...prev, [currentQ.id]: letter }));
                    }}
                    className={`w-full p-3.5 rounded-[18px] border text-left flex items-start gap-3 transition-colors ${
                      selected
                        ? 'bg-[#ECECFD] border-[#3A42F8]/35'
                        : 'bg-[#F4F5FA]/80 border-black/[0.04] hover:bg-[#ECECFD]/45'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-full text-[12px] font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                        selected
                          ? 'bg-[#0B0B0F] text-white'
                          : 'bg-white text-[#0E0E12] border border-black/[0.08]'
                      }`}
                    >
                      {letter}
                    </span>
                    <div className="flex-1 min-w-0 text-[13.5px]">
                      <MathMarkdown
                        content={optText}
                        isHtml={currentQ.source === 'VERIFIED_PYQ' ? true : undefined}
                        className="text-[13.5px]"
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* MSQ */}
          {currentQ.type === 'MSQ' && currentQ.options && (
            <div className="space-y-2.5 pt-1">
              <div className="rounded-[14px] bg-[#EBF4FF] px-3 py-2 text-[11.5px] font-semibold text-[#2648B8]">
                MSQ Rule: Full marks only if ALL and ONLY correct options are selected (zero negative marking).
              </div>
              {currentQ.options.map((optText, idx) => {
                const letter = optionIndexToLetter(idx);
                const selectedList = Array.isArray(currentAns) ? currentAns : [];
                const selected = selectedList.includes(letter);
                return (
                  <button
                    key={letter}
                    type="button"
                    onClick={() => {
                      hasInteractedRef.current = true;
                      const next = selected
                        ? selectedList.filter((l) => l !== letter)
                        : [...selectedList, letter];
                      setAnswers((prev) => ({ ...prev, [currentQ.id]: next }));
                    }}
                    className={`w-full p-3.5 rounded-[18px] border text-left flex items-start gap-3 transition-colors ${
                      selected
                        ? 'bg-[#EBF4FF] border-[#3A42F8]/35'
                        : 'bg-[#F4F5FA]/80 border-black/[0.04] hover:bg-[#EBF4FF]/45'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-[10px] text-[12px] font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                        selected
                          ? 'bg-[#3A42F8] text-white'
                          : 'bg-white text-[#0E0E12] border border-black/[0.08]'
                      }`}
                    >
                      {selected ? <Check className="w-4 h-4" /> : letter}
                    </span>
                    <div className="flex-1 min-w-0 text-[13.5px]">
                      <MathMarkdown
                        content={optText}
                        isHtml={currentQ.source === 'VERIFIED_PYQ' ? true : undefined}
                        className="text-[13.5px]"
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* NAT + Virtual Numeric Keypad */}
          {currentQ.type === 'NAT' && (
            <div className="space-y-3 pt-1 max-w-[360px]">
              <input
                type="text"
                inputMode="decimal"
                value={typeof currentAns === 'string' ? currentAns : ''}
                onChange={(e) => {
                  hasInteractedRef.current = true;
                  const cleaned = e.target.value.replace(/[^0-9.-]/g, '');
                  setAnswers((prev) => ({ ...prev, [currentQ.id]: cleaned }));
                }}
                placeholder="Enter numeric value"
                aria-label="Numerical Answer Display"
                className="w-full h-12 px-4 rounded-[16px] bg-[#F4F5FA] border border-black/[0.06] text-[20px] font-extrabold text-[#0E0E12] outline-none tabular-nums"
              />

              <div className="grid grid-cols-4 gap-2 bg-[#F4F5FA]/70 p-2 rounded-[20px] border border-black/[0.04]">
                {['1', '2', '3'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleNatKey(d)}
                    className="h-11 rounded-[12px] bg-white border border-black/[0.06] text-[16px] font-bold text-[#0E0E12] shadow-sm active:scale-95"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleNatKey('BACK')}
                  aria-label="Backspace"
                  className="row-span-2 rounded-[12px] bg-white border border-black/[0.06] flex items-center justify-center text-[#0E0E12] shadow-sm active:scale-95"
                >
                  <Delete className="w-5 h-5" />
                </button>

                {['4', '5', '6'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleNatKey(d)}
                    className="h-11 rounded-[12px] bg-white border border-black/[0.06] text-[16px] font-bold text-[#0E0E12] shadow-sm active:scale-95"
                  >
                    {d}
                  </button>
                ))}

                {['7', '8', '9'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleNatKey(d)}
                    className="h-11 rounded-[12px] bg-white border border-black/[0.06] text-[16px] font-bold text-[#0E0E12] shadow-sm active:scale-95"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleNatKey('CLEAR')}
                  className="h-11 rounded-[12px] bg-white border border-black/[0.06] text-[14px] font-bold text-[#9F1764] shadow-sm active:scale-95"
                >
                  Clear
                </button>

                {['.', '0', '-'].map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => handleNatKey(sym)}
                    className="h-11 rounded-[12px] bg-white border border-black/[0.06] text-[17px] font-bold text-[#0E0E12] shadow-sm active:scale-95"
                  >
                    {sym}
                  </button>
                ))}
                  <button
                  type="button"
                  onClick={() => setCalcOpen(true)}
                  className="h-11 rounded-[12px] bg-[#EBF4FF] text-[11px] font-bold text-[#3A42F8]"
                >
                  Calc
                </button>
              </div>

              {currentQ.eliteMode === 'nat_precision' && (
                <NatPrecisionQuickCheck
                  question={currentQ}
                  userAnswer={currentAns}
                />
              )}
            </div>
          )}

          {onAskApnaNilQuestion && (
            <div className="pt-2 border-t border-black/[0.05] flex justify-end">
              <button
                type="button"
                onClick={() => {
                  const updatedTimes = recordTimeForCurrent();
                  onAskApnaNilQuestion(currentQ, currentIndex, currentAns, {
                    currentIndex,
                    visitedIds,
                    answers,
                    markedIds,
                    questionTimes: updatedTimes,
                    remainingSec,
                    elapsedUntimedSec,
                  });
                }}
                className="h-9 px-3.5 rounded-full bg-[#ECECFD] hover:bg-[#3A42F8] hover:text-white text-[#3A42F8] text-[12px] font-bold flex items-center gap-1.5 transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Ask ApnaNil About This Q
              </button>
            </div>
          )}
        </motion.div>
      </div>

      {/* Official Sticky Bottom Control Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-[760px] mx-auto glass-pill rounded-[28px] px-2.5 py-2 flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={handlePrev}
            disabled={currentIndex <= 0}
            title="Previous Question"
            className="h-10 px-2.5 sm:px-3 rounded-full glass-inset text-[12px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] flex items-center gap-1 shrink-0 disabled:opacity-40 ui-press"
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Prev</span>
          </button>

          <button
            type="button"
            onClick={handleClearResponse}
            title="Clear Response"
            className="h-10 px-2.5 sm:px-3 rounded-full glass-inset text-[12px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] flex items-center gap-1 shrink-0 ui-press"
          >
            <Eraser className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Clear</span>
          </button>

          <button
            type="button"
            onClick={handleMarkAndNext}
            title="Mark for Review & Next"
            className={`h-10 px-3 rounded-full text-[12px] font-semibold flex items-center gap-1 shrink-0 border ${
              isMarked
                ? 'bg-blue-500/12 dark:bg-[#2997FF]/18 text-[#2563EB] dark:text-[#2997FF] border-blue-500/25 dark:border-[#2997FF]/35'
                : 'glass-inset text-[#0E0E12] dark:text-[#F5F5F7]'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Mark</span>
          </button>

          <button
            type="button"
            onClick={handleSaveAndNext}
            className="flex-1 h-10 px-3.5 sm:px-4 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[13px] font-semibold flex items-center justify-center gap-1.5 ui-press min-w-0"
          >
            <span className="truncate">
              {currentIndex >= questions.length - 1 ? 'Review & Finish' : 'Save & Next'}
            </span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setSummaryModalOpen(true)}
            className="h-10 px-3 sm:px-3.5 rounded-full bg-rose-500/12 dark:bg-rose-500/20 text-[#9F1764] dark:text-rose-300 text-[12px] font-bold shrink-0 ui-press"
          >
            Submit
          </button>
        </div>
      </div>

      {/* Question Palette Drawer */}
      <AnimatePresence>
        {paletteOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/30 dark:bg-black/70 backdrop-blur-[2px] flex items-end justify-center"
            onClick={() => setPaletteOpen(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[460px] glass-sheet rounded-t-[30px] p-5 pb-7 shadow-floating max-h-[82dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-[18px] font-bold text-[#0E0E12]">
                  Question Palette
                </h3>
                <button
                  type="button"
                  onClick={() => setPaletteOpen(false)}
                  className="w-8 h-8 rounded-full bg-[#F4F5FA] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2 flex-wrap mb-3 text-[11px] font-bold">
                <span className="px-2.5 py-1 rounded-full bg-[#0B0B0F] text-white tabular-nums">
                  Answered: {answeredOnly + answeredAndMarked}
                </span>
                <span className="px-2.5 py-1 rounded-full bg-[#ECECFD] text-[#3A42F8] tabular-nums">
                  Marked: {markedOnly + answeredAndMarked}
                </span>
                <span className="px-2.5 py-1 rounded-full bg-[#F4F5FA] text-[#84889C] tabular-nums">
                  Unvisited: {notVisited}
                </span>
              </div>

              <div className="grid grid-cols-5 gap-2 mb-5">
                {questions.map((q, idx) => {
                  const ans = hasAttemptedQuestion(answers[q.id]);
                  const mk = markedIds.includes(q.id);
                  const active = idx === currentIndex;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        recordTimeForCurrent();
                        setCurrentIndex(idx);
                        setPaletteOpen(false);
                      }}
                      className={`h-11 rounded-[14px] text-[13px] font-bold tabular-nums border ${
                        mk
                          ? 'bg-[#ECECFD] text-[#3A42F8] border-[#3A42F8]/35'
                          : ans
                            ? 'bg-[#0B0B0F] text-white border-[#0B0B0F]'
                            : 'bg-[#F4F5FA] text-[#2B2D38] border-transparent'
                      } ${active ? 'ring-2 ring-[#EA36A5] ring-offset-1' : ''}`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  setPaletteOpen(false);
                  setSummaryModalOpen(true);
                }}
                className="w-full h-12 rounded-full bg-[#0B0B0F] text-white font-semibold text-[14px]"
              >
                Review Exam Summary &amp; Submit
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Official Exam Summary Confirmation Modal */}
      <AnimatePresence>
        {summaryModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => setSummaryModalOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[400px] glass-sheet rounded-[28px] p-5 shadow-floating space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[18px] font-bold text-[#0E0E12]">
                  Exam Summary Confirmation
                </h3>
                <button
                  type="button"
                  onClick={() => setSummaryModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-[#F4F5FA] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2 text-[13px]">
                {[
                  { label: 'Answered', val: answeredOnly, bg: 'bg-[#E7F8EE] text-[#177A48]' },
                  { label: 'Not Answered', val: notAnswered, bg: 'bg-[#FCECF4] text-[#9F1764]' },
                  { label: 'Marked for Review', val: markedOnly, bg: 'bg-[#ECECFD] text-[#3A42F8]' },
                  {
                    label: 'Answered & Marked for Review',
                    val: answeredAndMarked,
                    bg: 'bg-[#EBF4FF] text-[#2648B8]',
                  },
                  { label: 'Not Visited', val: notVisited, bg: 'bg-[#F4F5FA] text-[#84889C]' },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-[16px] bg-[#F4F5FA]/70"
                  >
                    <span className="font-semibold text-[#2B2D38]">{row.label}</span>
                    <span
                      className={`min-w-[32px] px-2.5 py-0.5 rounded-full text-center font-bold tabular-nums ${row.bg}`}
                    >
                      {row.val}
                    </span>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setSummaryModalOpen(false)}
                  className="h-11 rounded-full bg-[#F4F5FA] text-[#0E0E12] text-[13px] font-semibold"
                >
                  Resume Test
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const updatedTimes = recordTimeForCurrent();
                    setSummaryModalOpen(false);
                    onSubmitTest({
                      answers,
                      questionTimes: updatedTimes,
                      markedForReview: markedIds,
                      timeTakenSec: elapsedSec,
                    });
                  }}
                  className="h-11 rounded-full bg-[#0B0B0F] text-white text-[13px] font-semibold"
                >
                  Confirm Submit
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Official GATE Scientific Calculator */}
      <GateCalculatorModal open={calcOpen} onClose={() => setCalcOpen(false)} />

      {/* 3-Option Pause / Exit Confirmation Modal */}
      <AnimatePresence>
        {exitModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => !savingExit && setExitModalOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[390px] glass-sheet rounded-[28px] p-5 shadow-floating space-y-4 max-h-[85dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[18px] font-bold text-[#0E0E12]">
                  Pause or Finish Test?
                </h3>
                <button
                  type="button"
                  disabled={savingExit}
                  onClick={() => setExitModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-[#F4F5FA] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-[13px] text-[#84889C] leading-relaxed">
                Your answers and remaining time are saved so you can resume right
                where you stopped in the <strong className="text-[#0E0E12]">Tests</strong>{' '}
                tab.
              </p>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={savingExit}
                  onClick={async () => {
                    setSavingExit(true);
                    const updatedTimes = recordTimeForCurrent();
                    try {
                      await onSaveAndExit({
                        currentIndex,
                        visitedIds,
                        answers,
                        markedIds,
                        questionTimes: updatedTimes,
                        remainingSec,
                        elapsedUntimedSec,
                      });
                    } finally {
                      setSavingExit(false);
                      setExitModalOpen(false);
                    }
                  }}
                  className="w-full h-11 rounded-full bg-[#0B0B0F] text-white text-[13.5px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {savingExit ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <PauseCircle className="w-4 h-4" />
                  )}
                  Save &amp; Exit (Resume Later)
                </button>

                <button
                  type="button"
                  disabled={savingExit}
                  onClick={() => {
                    const updatedTimes = recordTimeForCurrent();
                    setExitModalOpen(false);
                    onSubmitTest({
                      answers,
                      questionTimes: updatedTimes,
                      markedForReview: markedIds,
                      timeTakenSec: elapsedSec,
                    });
                  }}
                  className="w-full h-11 rounded-full bg-[#FCECF4] text-[#9F1764] text-[13.5px] font-bold flex items-center justify-center gap-2"
                >
                  <Send className="w-4 h-4" />
                  Submit Test Now
                </button>

                <button
                  type="button"
                  disabled={savingExit}
                  onClick={() => setExitModalOpen(false)}
                  className="w-full h-11 rounded-full bg-[#F4F5FA] text-[#0E0E12] text-[13.5px] font-semibold flex items-center justify-center gap-2"
                >
                  <Play className="w-4 h-4" />
                  Continue Test
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
