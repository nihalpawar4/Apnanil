'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Zap,
  ArrowRight,
  SkipForward,
  Flag,
  Loader2,
  RotateCcw,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import {
  InstinctDecision,
  InstinctDrillCard,
  InstinctDrillCardResult,
  InstinctEvaluation,
  InstinctSessionRecord,
} from '@/types';
import { fetchWithFirebaseAuth } from '@/lib/authHeaders';
import {
  buildInstinctSessionSummary,
  formatCallLabel,
  scoreInstinctDecision,
} from '@/lib/instinctHelper';
import {
  loadInstinctCache,
  saveInstinctEvaluation,
  saveInstinctSession,
} from '@/lib/storageService';
import { normalizeAnswerText } from '@/lib/scoring';
import { MathContent } from './MathContent';
import { MathMarkdown } from './MathMarkdown';

const TIMER_DURATION_SEC = 25;

interface InstinctDrillViewProps {
  uid?: string;
  subjectLabel: string;
  sourceKind: 'gater_pyqs' | 'ai_iitm';
  cards: InstinctDrillCard[];
  onClose: () => void;
  onRestartDrill: () => void;
}

export const InstinctDrillView: React.FC<InstinctDrillViewProps> = ({
  uid,
  subjectLabel,
  sourceKind,
  cards,
  onClose,
  onRestartDrill,
}) => {
  const [cardIndex, setCardIndex] = useState(0);
  const [phase, setPhase] = useState<'ticking' | 'verdict' | 'summary'>('ticking');
  const [secondsLeft, setSecondsLeft] = useState(TIMER_DURATION_SEC);
  const [userCall, setUserCall] = useState<InstinctDecision | null>(null);
  const [decisionTimeSec, setDecisionTimeSec] = useState(0);
  const [solveExpanded, setSolveExpanded] = useState(false);

  const [evalCache, setEvalCache] = useState<Record<string, InstinctEvaluation>>({});
  const [waitingEval, setWaitingEval] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [results, setResults] = useState<InstinctDrillCardResult[]>([]);
  const [finalSession, setFinalSession] = useState<InstinctSessionRecord | null>(
    null
  );

  const cacheRef = useRef<Record<string, InstinctEvaluation>>({});
  const inFlightRef = useRef<Map<string, Promise<InstinctEvaluation | null>>>(
    new Map()
  );
  const mountedRef = useRef(true);
  const sessionSavedRef = useRef(false);
  const cardStartMsRef = useRef<number>(Date.now());

  useEffect(() => {
    mountedRef.current = true;
    void loadInstinctCache(uid).then((loaded) => {
      if (!mountedRef.current) return;
      cacheRef.current = { ...loaded, ...cacheRef.current };
      setEvalCache({ ...cacheRef.current });
    });
    return () => {
      mountedRef.current = false;
    };
  }, [uid]);

  const fetchOrGetEval = useCallback(
    async (
      card: InstinctDrillCard,
      force = false
    ): Promise<InstinctEvaluation | null> => {
      if (!force && cacheRef.current[card.id]) {
        return cacheRef.current[card.id];
      }
      const existingPromise = !force ? inFlightRef.current.get(card.id) : undefined;
      if (existingPromise) return existingPromise;

      const reqPromise = (async (): Promise<InstinctEvaluation | null> => {
        try {
          const res = await fetchWithFirebaseAuth('/api/ai/instinct-eval', {
            method: 'POST',
            body: JSON.stringify({
              questionId: card.id,
              questionText: card.questionContent,
              questionType: card.questionType,
              options: card.options,
              marks: card.marks,
              subject: card.subject,
              year: card.year,
            }),
          });
          const data = (await res.json()) as {
            evaluation?: InstinctEvaluation;
            error?: string;
          };
          if (!res.ok || !data.evaluation) {
            throw new Error(data.error || `HTTP ${res.status}`);
          }
          cacheRef.current[card.id] = data.evaluation;
          if (mountedRef.current) {
            setEvalCache((prev) => ({
              ...prev,
              [card.id]: data.evaluation!,
            }));
          }
          void saveInstinctEvaluation(data.evaluation, uid);
          return data.evaluation;
        } finally {
          inFlightRef.current.delete(card.id);
        }
      })();

      inFlightRef.current.set(card.id, reqPromise);
      return reqPromise;
    },
    [uid]
  );

  // Pre-fetch current card & lookahead next card immediately while timer ticks
  useEffect(() => {
    if (phase === 'summary' || cards.length === 0) return;
    const cur = cards[cardIndex];
    const next = cards[cardIndex + 1];
    if (cur) {
      void fetchOrGetEval(cur).catch(() => {
        // Defer visible error cleanly until Verdict screen if user triggers retry
      });
    }
    if (next) {
      void fetchOrGetEval(next).catch(() => {
        // Silent background pre-fetch for card N+1
      });
    }
  }, [cardIndex, phase, cards, fetchOrGetEval]);

  const currentCard = cards[cardIndex];

  const handleUserDecision = useCallback(
    async (decision: InstinctDecision, explicitElapsedSec?: number) => {
      if (!currentCard || phase !== 'ticking') return;
      const elapsedSec =
        explicitElapsedSec ??
        Math.min(
          TIMER_DURATION_SEC,
          Math.max(1, Math.round((Date.now() - cardStartMsRef.current) / 1000))
        );

      setUserCall(decision);
      setDecisionTimeSec(elapsedSec);
      setPhase('verdict');
      setEvalError(null);
      setSolveExpanded(false);

      let ev: InstinctEvaluation | null = cacheRef.current[currentCard.id] || null;
      if (!ev) {
        setWaitingEval(true);
        try {
          ev = await fetchOrGetEval(currentCard, true);
        } catch (err) {
          if (mountedRef.current) {
            setEvalError(
              err instanceof Error
                ? err.message
                : 'Unable to reach SubQ instinct coach.'
            );
          }
        } finally {
          if (mountedRef.current) setWaitingEval(false);
        }
      }

      if (ev && mountedRef.current) {
        const cardRes = scoreInstinctDecision({
          card: currentCard,
          evalResult: ev,
          userCall: decision,
          decisionTimeSec: elapsedSec,
        });
        setResults((prev) => [
          ...prev.filter((r) => r.questionId !== currentCard.id),
          cardRes,
        ]);
      }
    },
    [currentCard, phase, fetchOrGetEval]
  );

  // 25-second countdown interval during ticking phase
  useEffect(() => {
    if (phase !== 'ticking' || !currentCard) return;
    cardStartMsRef.current = Date.now();
    setSecondsLeft(TIMER_DURATION_SEC);

    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - cardStartMsRef.current) / 1000);
      const rem = Math.max(0, TIMER_DURATION_SEC - elapsed);
      setSecondsLeft(rem);
      if (rem <= 0) {
        window.clearInterval(timer);
        void handleUserDecision('timed_out', TIMER_DURATION_SEC);
      }
    }, 200);

    return () => window.clearInterval(timer);
  }, [phase, cardIndex, currentCard, handleUserDecision]);

  const handleRetryEval = async () => {
    if (!currentCard || !userCall) return;
    setWaitingEval(true);
    setEvalError(null);
    try {
      const ev = await fetchOrGetEval(currentCard, true);
      if (ev && mountedRef.current) {
        const cardRes = scoreInstinctDecision({
          card: currentCard,
          evalResult: ev,
          userCall,
          decisionTimeSec,
        });
        setResults((prev) => [
          ...prev.filter((r) => r.questionId !== currentCard.id),
          cardRes,
        ]);
      }
    } catch (err) {
      if (mountedRef.current) {
        setEvalError(
          err instanceof Error ? err.message : 'Unable to evaluate card.'
        );
      }
    } finally {
      if (mountedRef.current) setWaitingEval(false);
    }
  };

  const handleNextCard = async () => {
    if (cardIndex + 1 < cards.length) {
      setCardIndex((i) => i + 1);
      setUserCall(null);
      setEvalError(null);
      setSolveExpanded(false);
      setPhase('ticking');
      return;
    }

    // Finish drill -> compute & persist Temperament Summary via /api/db
    setPhase('summary');
    if (!sessionSavedRef.current) {
      sessionSavedRef.current = true;
      const summary = buildInstinctSessionSummary({
        id: `instinct_${Date.now()}`,
        subject: subjectLabel,
        source: sourceKind,
        cards: results,
      });
      setFinalSession(summary);
      await saveInstinctSession(summary, uid);
    }
  };

  const progressPct = Math.max(
    0,
    Math.min(100, (secondsLeft / TIMER_DURATION_SEC) * 100)
  );
  const timerColor =
    secondsLeft <= 4
      ? 'bg-[#EA36A5]'
      : secondsLeft <= 8
        ? 'bg-[#D97706]'
        : 'bg-[#3A42F8]';
  const timerBadgeStyle =
    secondsLeft <= 4
      ? 'bg-[#FCECF4] text-[#9F1764]'
      : secondsLeft <= 8
        ? 'bg-[#FEF3C7] text-[#92400E]'
        : 'bg-[#ECECFD] text-[#3A42F8]';

  const currentEval = currentCard ? evalCache[currentCard.id] : undefined;
  const currentCardResult = currentCard
    ? results.find((r) => r.questionId === currentCard.id)
    : undefined;

  return (
    <div className="min-h-dvh app-bg flex flex-col max-w-full overflow-x-hidden">
      <div className="w-full max-w-[680px] mx-auto px-4 pt-[max(0.75rem,env(safe-area-inset-top))] flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-2 py-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Exit Skip or Solve Drill"
              className="w-10 h-10 rounded-full bg-white border border-black/[0.06] shadow-pill flex items-center justify-center text-[#0E0E12] shrink-0"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-[16px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F4F5FA] truncate">
                25s Skip or Solve
              </p>
              <p className="text-[11.5px] font-medium text-[#84889C] dark:text-[#A1A6BE] truncate">
                {phase === 'summary'
                  ? `Temperament Summary · ${cards.length} Cards`
                  : `Card ${cardIndex + 1} of ${cards.length} · ${subjectLabel}`}
              </p>
            </div>
          </div>

          {phase === 'ticking' && (
            <span
              className={`h-9 px-3 rounded-full text-[13px] font-extrabold inline-flex items-center gap-1.5 tabular-nums shrink-0 ${timerBadgeStyle}`}
            >
              <Clock className="w-3.5 h-3.5" />
              {secondsLeft}s
            </span>
          )}
        </header>

        {/* Animated 25-Second Countdown Bar */}
        {phase === 'ticking' && (
          <div className="pb-3 shrink-0">
            <div className="w-full h-2 rounded-full bg-white/85 dark:bg-white/[0.08] border border-black/[0.04] dark:border-white/[0.08] overflow-hidden">
              <div
                className={`h-full transition-[width] duration-300 ease-out ${timerColor}`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* PHASE 1: TICKING FLASH CARD */}
        {phase === 'ticking' && currentCard && (
          <div className="flex-1 min-h-0 overflow-y-auto pb-40 space-y-3">
            <div className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-4.5 p-5 space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#3A42F8] shrink-0" />
                  <span className="text-[12px] font-bold text-[#2B2D38] truncate">
                    {currentCard.marks} Mark{currentCard.marks > 1 ? 's' : ''} ·{' '}
                    {currentCard.subject} · {currentCard.questionType}
                  </span>
                </div>
                {currentCard.year && (
                  <span className="text-[11px] font-semibold text-[#84889C] shrink-0">
                    GATE {currentCard.year}
                  </span>
                )}
              </div>

              <div className="rounded-[18px] bg-[#F7F8FC] p-3.5 min-w-0">
                <MathContent
                  content={currentCard.questionContent}
                  isHtml={currentCard.isHtml}
                  className="text-[13.5px]"
                />
              </div>

              {currentCard.options && currentCard.options.length > 0 && (
                <div className="grid grid-cols-1 gap-1.5">
                  {currentCard.options.map((opt, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl bg-[#F7F8FC] px-3 py-2 flex items-start gap-2 min-w-0 text-[12.5px]"
                    >
                      <span className="font-bold text-[#0E0E12] shrink-0">
                        {String.fromCharCode(65 + idx)}.
                      </span>
                      <div className="flex-1 min-w-0">
                        <MathContent
                          content={opt}
                          isHtml={currentCard.isHtml}
                          className="text-[12.5px]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* FIXED SAFE-AREA 3 DECISION BUTTONS */}
        {phase === 'ticking' && currentCard && (
          <div className="fixed bottom-0 left-0 right-0 z-30 bg-[#FAF3F8]/95 dark:bg-[#0C0C12]/88 backdrop-blur-xl border-t border-black/[0.06] dark:border-white/[0.08] px-3 pt-3 pb-[max(0.9rem,env(safe-area-inset-bottom))]">
            <div className="max-w-[520px] mx-auto space-y-1.5">
              <p className="text-[11px] font-semibold text-[#84889C] dark:text-[#A1A6BE] text-center">
                Judge marks-to-time ratio in 25 seconds — do not compute blindly
              </p>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => void handleUserDecision('solve_now')}
                  className="h-14 px-2 rounded-2xl bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] flex flex-col items-center justify-center gap-0.5 ui-press"
                >
                  <Zap className="w-4 h-4 text-[#86EFAC] dark:text-[#3A42F8]" />
                  <span className="text-[12px] font-extrabold leading-tight">
                    Solve Now
                  </span>
                  <span className="text-[10px] text-white/70 dark:text-[#5C6075]">
                    &lt;2m Gift
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleUserDecision('round_2')}
                  className="h-14 px-2 rounded-2xl bg-[#ECECFD] dark:bg-indigo-500/20 border border-[#3A42F8]/25 dark:border-indigo-400/25 text-[#3A42F8] dark:text-indigo-300 flex flex-col items-center justify-center gap-0.5 ui-press"
                >
                  <Flag className="w-4 h-4" />
                  <span className="text-[12px] font-extrabold leading-tight">
                    Round 2
                  </span>
                  <span className="text-[10px] text-[#3A42F8]/80 dark:text-indigo-300/80">
                    3–5m Grinder
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleUserDecision('hard_skip')}
                  className="h-14 px-2 rounded-2xl bg-[#FCECF4] dark:bg-rose-500/20 border border-[#EA36A5]/25 dark:border-rose-400/25 text-[#9F1764] dark:text-rose-300 flex flex-col items-center justify-center gap-0.5 ui-press"
                >
                  <SkipForward className="w-4 h-4" />
                  <span className="text-[12px] font-extrabold leading-tight">
                    Hard Skip
                  </span>
                  <span className="text-[10px] text-[#9F1764]/80 dark:text-rose-300/80">
                    Time-Sink Trap
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* PHASE 2: VERDICT SCREEN */}
        {phase === 'verdict' && currentCard && (
          <div className="flex-1 min-h-0 overflow-y-auto pb-12 space-y-3">
            {waitingEval && !currentEval && (
              <div className="bg-white rounded-[24px] border border-black/[0.05] p-8 flex flex-col items-center justify-center text-center gap-2.5">
                <Loader2 className="w-6 h-6 animate-spin text-[#3A42F8]" />
                <p className="text-[13px] font-bold text-[#0E0E12]">
                  Auditing IIT Madras pacing &amp; 30-sec shortcuts...
                </p>
              </div>
            )}

            {evalError && !waitingEval && !currentEval && (
              <div className="bg-[#FCECF4] rounded-[24px] border border-[#EA36A5]/25 p-5 space-y-3">
                <div className="flex items-start gap-2 text-[#9F1764]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="text-[12.5px] font-semibold">{evalError}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRetryEval}
                    className="h-9 px-4 rounded-xl bg-[#0B0B0F] text-white text-[12px] font-bold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry Verdict
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleNextCard()}
                    className="h-9 px-4 rounded-xl bg-white text-[#0E0E12] text-[12px] font-semibold"
                  >
                    Skip Card →
                  </button>
                </div>
              </div>
            )}

            {currentEval && currentCardResult && (
              <div className="space-y-3">
                {/* Verdict Comparison Card */}
                <div className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span
                      className={`px-3 py-1 rounded-full text-[12px] font-extrabold inline-flex items-center gap-1.5 ${
                        currentCardResult.verdictLabel === 'Spot-On Call'
                          ? 'bg-[#E7F8EE] text-[#177A48]'
                          : currentCardResult.verdictLabel === 'Over-Committed Trap'
                            ? 'bg-[#FCECF4] text-[#9F1764]'
                            : 'bg-[#FEF3C7] text-[#92400E]'
                      }`}
                    >
                      {currentCardResult.verdictLabel === 'Spot-On Call' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      )}
                      {currentCardResult.verdictLabel === 'Spot-On Call'
                        ? 'Spot-On Call ✓'
                        : currentCardResult.verdictLabel === 'Too Cautious'
                          ? 'Too Cautious — Left Easy Marks'
                          : currentCardResult.verdictLabel === 'Timed Out'
                            ? 'Timed Out (Indecisive)'
                            : 'Over-Committed Trap'}
                    </span>

                    <span className="text-[11.5px] font-bold text-[#84889C] tabular-nums">
                      Decided in {decisionTimeSec}s · Est. Solve ~
                      {currentEval.estimatedSolveTimeSec}s
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-[16px] bg-[#F4F5FA] p-3">
                      <p className="text-[10.5px] font-semibold text-[#84889C]">
                        Your Call
                      </p>
                      <p className="text-[13.5px] font-extrabold text-[#0E0E12] mt-0.5">
                        {formatCallLabel(currentCardResult.userCall)}
                      </p>
                    </div>
                    <div className="rounded-[16px] bg-[#ECECFD] p-3">
                      <p className="text-[10.5px] font-semibold text-[#3A42F8]">
                        IIT Optimal Call
                      </p>
                      <p className="text-[13.5px] font-extrabold text-[#0E0E12] mt-0.5">
                        {formatCallLabel(currentEval.recommendedCall)}
                      </p>
                    </div>
                  </div>

                  <MathContent
                    content={currentEval.timeToMarksVerdict}
                    className="text-[13px] text-[#2B2D38]"
                  />

                  <div className="rounded-[18px] bg-[#EBF4FF] border border-[#3A42F8]/15 p-3.5 space-y-1">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#2648B8] flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5" />
                      30-Second Elimination / Shortcut
                    </p>
                    <MathContent
                      content={currentEval.thirtySecondShortcut}
                      className="text-[12.5px] text-[#0E0E12]"
                    />
                  </div>

                  <div className="rounded-[18px] bg-[#FCECF4]/75 p-3.5 space-y-1">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#9F1764]">
                      Red Flag to Spot in First 10s
                    </p>
                    <MathContent
                      content={currentEval.redFlagsToSpot}
                      className="text-[12.5px] text-[#0E0E12]"
                    />
                  </div>

                  {/* Optional Actually Solve It Now Toggle */}
                  <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setSolveExpanded((v) => !v)}
                      className="h-9 px-3.5 rounded-xl bg-[#F4F5FA] hover:bg-[#ECECFD] text-[#3A42F8] text-[12px] font-bold"
                    >
                      {solveExpanded
                        ? 'Hide Solution'
                        : 'Actually Solve It Now'}
                    </button>

                    {currentCard.link && (
                      <a
                        href={currentCard.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-9 px-3 rounded-xl bg-[#F4F5FA] text-[#3A42F8] text-[12px] font-semibold inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        GateOverflow ↗
                      </a>
                    )}
                  </div>

                  {solveExpanded && (
                    <div className="rounded-[18px] bg-[#F7F8FC] border border-black/[0.05] p-3.5 space-y-2">
                      {currentEval.verifiedAnswer !== undefined && (
                        <p className="text-[12px] font-extrabold text-[#177A48]">
                          Key: {normalizeAnswerText(currentEval.verifiedAnswer)}
                        </p>
                      )}
                      <MathMarkdown
                        content={
                          currentEval.solutionPreview ||
                          currentEval.thirtySecondShortcut
                        }
                        className="text-[12.5px]"
                      />
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void handleNextCard()}
                  className="w-full h-12 rounded-2xl bg-[#0B0B0F] text-white text-[14px] font-bold flex items-center justify-center gap-2"
                >
                  {cardIndex + 1 < cards.length
                    ? 'Next Card →'
                    : 'Finish & See Temperament Summary'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* PHASE 3: END-OF-DRILL TEMPERAMENT SUMMARY */}
        {phase === 'summary' && finalSession && (
          <div className="flex-1 min-h-0 overflow-y-auto pb-12 space-y-3.5">
            <div className="hero-gradient rounded-[26px] p-5 text-white shadow-soft space-y-3">
              <p className="text-[12px] font-bold uppercase tracking-wider text-white/80">
                Round-1 Exam Temperament Report
              </p>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-2xl bg-white/15 p-3">
                  <p className="text-[10.5px] font-semibold text-white/80">
                    Instinct Accuracy
                  </p>
                  <p className="text-[20px] font-extrabold tabular-nums mt-0.5">
                    {finalSession.instinctAccuracyPct}%
                  </p>
                </div>
                <div className="rounded-2xl bg-white/15 p-3">
                  <p className="text-[10.5px] font-semibold text-white/80">
                    Exam Time Saved
                  </p>
                  <p className="text-[20px] font-extrabold tabular-nums mt-0.5">
                    {finalSession.estimatedMinutesSaved >= 0
                      ? `+${finalSession.estimatedMinutesSaved}m`
                      : `${finalSession.estimatedMinutesSaved}m`}
                  </p>
                </div>
                <div className="rounded-2xl bg-white/15 p-3">
                  <p className="text-[10.5px] font-semibold text-white/80">
                    Trap Avoidance
                  </p>
                  <p className="text-[20px] font-extrabold tabular-nums mt-0.5">
                    {finalSession.trapAvoidancePct}%
                  </p>
                </div>
              </div>
              <p className="text-[12px] font-semibold text-white/95">
                {finalSession.correctCalls}/{finalSession.totalCards} Spot-On
                Calls · {finalSession.overCommitCount} Over-Committed ·{' '}
                {finalSession.tooCautiousCount} Too Cautious
                {finalSession.timedOutCount > 0
                  ? ` · ${finalSession.timedOutCount} Timed Out`
                  : ''}
              </p>
            </div>

            <div className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-4 space-y-2">
              <p className="text-[13px] font-bold text-[#0E0E12]">
                Card-by-Card Judgment Log
              </p>
              <div className="space-y-1.5">
                {finalSession.cards.map((c, idx) => (
                  <div
                    key={`${c.questionId}_${idx}`}
                    className="rounded-xl bg-[#F7F8FC] px-3 py-2 flex items-center justify-between gap-2 text-[12px]"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#0E0E12] truncate">
                        Card {idx + 1} · {c.subject} ({c.marks}M {c.questionType})
                      </p>
                      <p className="text-[11px] text-[#84889C] truncate">
                        You: {formatCallLabel(c.userCall)} · IIT:{' '}
                        {formatCallLabel(c.recommendedCall)} ({c.decisionTimeSec}s)
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold shrink-0 ${
                        c.verdictLabel === 'Spot-On Call'
                          ? 'bg-[#E7F8EE] text-[#177A48]'
                          : c.verdictLabel === 'Over-Committed Trap'
                            ? 'bg-[#FCECF4] text-[#9F1764]'
                            : 'bg-[#FEF3C7] text-[#92400E]'
                      }`}
                    >
                      {c.verdictLabel}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={onRestartDrill}
                className="h-11 rounded-2xl bg-white border border-black/[0.06] text-[#0E0E12] text-[13px] font-bold inline-flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-4 h-4" />
                Run Another
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-11 rounded-2xl bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[13px] font-bold ui-press"
              >
                Back to Tests
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
