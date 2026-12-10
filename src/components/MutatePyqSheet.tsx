'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  GitBranch,
  RefreshCw,
  Loader2,
  Check,
  CheckCircle2,
  XCircle,
  Bookmark,
  MessageSquare,
  AlertTriangle,
  Sparkles,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  MutatedPyqResult,
  MutationTwistLevel,
  Question,
} from '@/types';
import { GateRPyqItem } from '@/lib/pyqLoader';
import { isQuestionCorrect, optionIndexToLetter } from '@/lib/scoring';
import { cleanQuestionHtmlForAi } from '@/lib/questionFormat';
import { useActivityTracker } from '@/context/ActivityTrackerContext';
import { useToast } from '@/context/ToastContext';
import { MathContent } from './MathContent';

interface MutatePyqSheetProps {
  pyq: GateRPyqItem | null;
  pyqMutations: Record<string, MutatedPyqResult>;
  onClose: () => void;
  onGenerateMutation: (
    pyq: GateRPyqItem,
    twistLevel: MutationTwistLevel,
    forceRegenerate?: boolean,
    options?: { signal?: AbortSignal }
  ) => Promise<MutatedPyqResult | null>;
  onSaveToBank: (question: Question) => Promise<void>;
  onAskQuestionInAi: (question: Question, userAnswer?: string | string[]) => void;
}

export const MutatePyqSheet: React.FC<MutatePyqSheetProps> = ({
  pyq,
  pyqMutations,
  onClose,
  onGenerateMutation,
  onSaveToBank,
  onAskQuestionInAi,
}) => {
  const [twistLevel, setTwistLevel] = useState<MutationTwistLevel>('iit_twist');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [userAnswer, setUserAnswer] = useState<string | string[] | undefined>(
    undefined
  );
  const [checked, setChecked] = useState(false);
  const [savedToBank, setSavedToBank] = useState(false);
  const [savingToBank, setSavingToBank] = useState(false);
  const [hintRevealed, setHintRevealed] = useState(false);
  const {
    startActivity,
    completeActivity,
    failActivity,
    dismissActivity,
  } = useActivityTracker();
  const { showToast } = useToast();

  const requestSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);

  const cacheKey = pyq ? `${pyq.id}_${twistLevel}` : '';
  const currentMutation = cacheKey ? pyqMutations[cacheKey] || null : null;

  const isSilentAbortError = (err: unknown): boolean => {
    if (!err) return false;
    if (err instanceof DOMException && err.name === 'AbortError') return true;
    const msg = err instanceof Error ? err.message : String(err);
    return /signal is aborted|superseded by new|closed by user/i.test(msg);
  };

  const runMutationRequest = useCallback(
    async (
      targetPyq: GateRPyqItem,
      targetTwist: MutationTwistLevel,
      forceRegenerate: boolean
    ) => {
      const seq = ++requestSeqRef.current;
      const controller = new AbortController();
      activeAbortRef.current = controller;

      setLoading(true);
      setErrorMsg(null);
      setUserAnswer(undefined);
      setChecked(false);
      setSavedToBank(false);
      setHintRevealed(false);

      const actId = startActivity({
        kind: 'twist_pyq',
        title: `Twisting GATE ${targetPyq.year} PYQ...`,
      });

      try {
        await onGenerateMutation(targetPyq, targetTwist, forceRegenerate, {
          signal: controller.signal,
        });
        if (seq === requestSeqRef.current) {
          completeActivity(actId, {
            title: `GATE ${targetPyq.year} Twist Ready ✓`,
          });
        } else {
          dismissActivity(actId);
        }
      } catch (err) {
        if (seq !== requestSeqRef.current || isSilentAbortError(err)) {
          dismissActivity(actId);
          return;
        }
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to twist PYQ. Tap New Twist.';
        setErrorMsg(msg);
        failActivity(actId, msg, {
          onRetry: () => void runMutationRequest(targetPyq, targetTwist, true),
        });
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
        if (activeAbortRef.current === controller) {
          activeAbortRef.current = null;
        }
      }
    },
    [onGenerateMutation]
  );

  useEffect(() => {
    if (!pyq) return;
    setUserAnswer(undefined);
    setChecked(false);
    setSavedToBank(false);
    setHintRevealed(false);
    setErrorMsg(null);

    const k = `${pyq.id}_${twistLevel}`;
    if (!pyqMutations[k]) {
      void runMutationRequest(pyq, twistLevel, false);
    } else {
      setLoading(false);
    }
    // Deliberately avoid aborting in cleanup so StrictMode / parent re-renders never kill live requests;
    // stale responses are safely ignored via monotonic requestSeqRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pyq?.id, twistLevel]);

  if (!pyq) return null;

  const handleCloseSheet = () => {
    requestSeqRef.current++;
    if (activeAbortRef.current) {
      activeAbortRef.current.abort(new Error('Closed by user'));
      activeAbortRef.current = null;
    }
    setLoading(false);
    setErrorMsg(null);
    onClose();
  };

  const handleSwitchTwist = (nextTwist: MutationTwistLevel) => {
    if (nextTwist === twistLevel) return;
    requestSeqRef.current++;
    if (activeAbortRef.current) {
      activeAbortRef.current.abort(new Error('Superseded by new mutation request'));
      activeAbortRef.current = null;
    }
    setTwistLevel(nextTwist);
  };

  const handleMutateAgain = async () => {
    if (activeAbortRef.current) {
      activeAbortRef.current.abort(new Error('Superseded by new mutation request'));
      activeAbortRef.current = null;
    }
    await runMutationRequest(pyq, twistLevel, true);
  };

  const toExamQuestion = (mut: MutatedPyqResult): Question => ({
    id: `mut_${mut.cacheKey}_${Date.now().toString(36)}`,
    type: mut.questionType,
    subject: mut.subject,
    topic: `Mutated GATE ${mut.originalYear || 'PYQ'}`,
    marks: 2,
    question: mut.mutatedQuestion,
    options: mut.options,
    correctAnswer: mut.correctAnswer,
    natRange: mut.natRange,
    explanation: `${mut.whyAnswerFlipped}\n\n${mut.derivation}`,
    wrongOptionReasons: mut.whyAnswerFlipped,
    gateTrap: mut.gateTrap,
    shortcutFormula: mut.shortcut,
    twistNote: mut.whatChanged,
    source: 'APNANIL_AI',
    bookmarked: true,
    createdAt: new Date().toISOString(),
  });

  const mutAsQuestion = currentMutation ? toExamQuestion(currentMutation) : null;
  const isCorrectAttempt =
    checked && mutAsQuestion ? isQuestionCorrect(mutAsQuestion, userAnswer) : false;

  const toggleMsqOpt = (letter: string) => {
    if (checked) return;
    const prev = Array.isArray(userAnswer) ? userAnswer : [];
    setUserAnswer(
      prev.includes(letter) ? prev.filter((l) => l !== letter) : [...prev, letter]
    );
  };

  const hasAnswer =
    Array.isArray(userAnswer)
      ? userAnswer.length > 0
      : Boolean(typeof userAnswer === 'string' && userAnswer.trim());

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        onClick={handleCloseSheet}
      >
        <motion.div
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 40, opacity: 0 }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[460px] bg-white dark:bg-[#12121A] border border-black/[0.06] dark:border-white/[0.08] rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-floating space-y-4 max-h-[88dvh] overflow-y-auto ui-sheet-panel"
        >
          {/* Sheet Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#ECECFD] dark:bg-indigo-500/15 text-[#3A42F8] dark:text-indigo-300 flex items-center justify-center shrink-0">
                <GitBranch className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[16px] font-extrabold text-[#0E0E12] dark:text-[#F4F5FA] truncate">
                  Twist This PYQ
                </h3>
                <p className="text-[11.5px] text-[#84889C] dark:text-[#A1A6BE] truncate">
                  Flip 1–2 rules on GATE {pyq.year} · {pyq.subject}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={loading}
                onClick={handleMutateAgain}
                className="h-8 px-2.5 rounded-xl bg-[#F4F5FA] dark:bg-[#1A1A26] hover:bg-[#ECECFD] dark:hover:bg-white/[0.1] text-[11.5px] font-semibold text-[#0E0E12] dark:text-[#F4F5FA] inline-flex items-center gap-1 disabled:opacity-40 ui-press"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#3A42F8] dark:text-indigo-300 ${loading ? 'animate-spin' : ''}`}
                />
                {loading ? 'Twisting...' : 'New Twist'}
              </button>
              <button
                type="button"
                onClick={handleCloseSheet}
                aria-label="Close mutation sheet"
                className="w-8 h-8 rounded-full bg-[#F4F5FA] dark:bg-white/[0.08] text-[#0E0E12] dark:text-[#F4F5FA] flex items-center justify-center ui-press"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 2-Option Segmented Twist Level */}
          <div className="bg-[#F4F5FA] dark:bg-[#1A1A26] p-1 rounded-2xl grid grid-cols-2 gap-1">
            {(
              [
                { id: 'iit_twist', label: 'IIT Twist' },
                {
                  id: 'harvard_oxford_challenge',
                  label: 'Oxford / Harvard Level',
                },
              ] as const
            ).map((opt) => {
              const active = twistLevel === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSwitchTwist(opt.id)}
                  className={`h-9 rounded-xl text-[12px] font-semibold transition-all ui-press ${
                    active
                      ? 'bg-[#0E0E12] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] shadow-sm'
                      : 'text-[#62667A] dark:text-[#A1A6BE]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {errorMsg && (
            <div className="rounded-2xl bg-[#FCECF4] dark:bg-rose-500/15 p-3 text-[12px] font-medium text-[#9F1764] dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {loading && (
            <div className="rounded-2xl bg-[#F7F8FC] dark:bg-[#1A1A26] p-5 space-y-3">
              <div className="flex items-center gap-2.5">
                <Loader2 className="w-5 h-5 animate-spin text-[#3A42F8] dark:text-indigo-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-[#0E0E12] dark:text-[#F4F5FA] truncate">
                    Twisting GATE {pyq.year} {pyq.subject} question...
                  </p>
                  <p className="text-[11px] text-[#84889C] dark:text-[#A1A6BE]">
                    Changing constraints &amp; checking the updated answer key
                  </p>
                </div>
              </div>
              <div className="space-y-2 animate-pulse">
                <div className="h-3.5 rounded-full bg-[#E8EAF4] dark:bg-white/[0.1] w-11/12" />
                <div className="h-3.5 rounded-full bg-[#E8EAF4] dark:bg-white/[0.1] w-4/5" />
                <div className="h-3.5 rounded-full bg-[#ECECFD] dark:bg-indigo-500/20 w-2/3" />
              </div>
            </div>
          )}

          {currentMutation && !loading && (
            <div className="space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[11.5px] font-semibold text-[#84889C] min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#3A42F8] shrink-0" />
                  <span className="truncate">
                    {currentMutation.questionType} · Mutated Variant
                  </span>
                </div>

                {!checked && currentMutation.whatChanged && (
                  <button
                    type="button"
                    onClick={() => setHintRevealed((v) => !v)}
                    className="h-7 px-2.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                  >
                    {hintRevealed ? (
                      <EyeOff className="w-3 h-3" />
                    ) : (
                      <Eye className="w-3 h-3" />
                    )}
                    {hintRevealed ? 'Hide Twist' : 'What Changed'}
                  </button>
                )}
              </div>

              {!checked && hintRevealed && currentMutation.whatChanged && (
                <div className="rounded-2xl bg-[#ECECFD]/80 p-3">
                  <p className="text-[11px] font-bold text-[#3A42F8] flex items-center gap-1 mb-0.5">
                    <Sparkles className="w-3 h-3" />
                    What Changed from Original PYQ
                  </p>
                  <MathContent
                    content={currentMutation.whatChanged}
                    className="text-[12px]"
                  />
                </div>
              )}

              <div className="rounded-2xl bg-[#FAF9FE] border border-black/[0.05] p-3.5">
                <MathContent
                  content={currentMutation.mutatedQuestion}
                  className="text-[13.5px]"
                />
              </div>

              {/* Interactive Input (Attempt-First) */}
              {currentMutation.questionType !== 'NAT' &&
                currentMutation.options && (
                  <div className="space-y-2">
                    {currentMutation.options.map((opt, idx) => {
                      const letter = optionIndexToLetter(idx);
                      const isSel = Array.isArray(userAnswer)
                        ? userAnswer.includes(letter)
                        : userAnswer === letter;
                      const isOfficial = Array.isArray(
                        currentMutation.correctAnswer
                      )
                        ? currentMutation.correctAnswer.includes(letter)
                        : currentMutation.correctAnswer === letter;

                      return (
                        <button
                          key={letter}
                          type="button"
                          disabled={checked}
                          onClick={() => {
                            if (currentMutation.questionType === 'MSQ') {
                              toggleMsqOpt(letter);
                            } else {
                              setUserAnswer(letter);
                            }
                          }}
                          className={`w-full p-3 rounded-2xl border text-left flex items-start gap-2.5 transition-colors ${
                            checked && isOfficial
                              ? 'bg-[#E7F8EE] border-[#177A48]/30'
                              : checked && isSel && !isOfficial
                                ? 'bg-[#FCECF4] border-[#EA36A5]/30'
                                : isSel
                                  ? 'bg-[#ECECFD] border-[#3A42F8]/35'
                                  : 'bg-[#F6F7FB] border-transparent'
                          }`}
                        >
                          <span
                            className={`w-6 h-6 rounded-full text-[11.5px] font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                              isSel
                                ? 'bg-[#0E0E12] dark:bg-[#F4F5FA] text-white dark:text-[#08080C]'
                                : 'bg-white dark:bg-[#12121A] text-[#0E0E12] dark:text-[#F4F5FA] border border-black/[0.08] dark:border-white/[0.12]'
                            }`}
                          >
                            {currentMutation.questionType === 'MSQ' && isSel ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              letter
                            )}
                          </span>
                          <div className="flex-1 min-w-0">
                            <MathContent content={opt} className="text-[13px]" />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

              {currentMutation.questionType === 'NAT' && (
                <div>
                  <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                    Enter Numerical Answer
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={checked}
                    value={typeof userAnswer === 'string' ? userAnswer : ''}
                    onChange={(e) => setUserAnswer(e.target.value)}
                    placeholder="Type numerical answer..."
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F4F5FA] border border-black/[0.06] text-[15px] font-bold text-[#0E0E12] outline-none tabular-nums"
                  />
                </div>
              )}

              {!checked ? (
                <button
                  type="button"
                  disabled={!hasAnswer}
                  onClick={() => setChecked(true)}
                  className="w-full h-11 rounded-2xl bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[13.5px] font-semibold disabled:opacity-40 ui-press"
                >
                  Check Answer
                </button>
              ) : (
                <div className="space-y-2.5 pt-1 border-t border-black/[0.06]">
                  {/* Instant Result Pill */}
                  <div
                    className={`rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                      isCorrectAttempt
                        ? 'bg-[#E7F8EE] text-[#177A48]'
                        : 'bg-[#FCECF4] text-[#9F1764]'
                    }`}
                  >
                    <span className="text-[12.5px] font-extrabold flex items-center gap-1.5">
                      {isCorrectAttempt ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <XCircle className="w-4 h-4" />
                      )}
                      {isCorrectAttempt ? 'Correct!' : 'Incorrect — Check Diff'}
                    </span>
                    <span className="text-[12px] font-bold">
                      Key:{' '}
                      {Array.isArray(currentMutation.correctAnswer)
                        ? currentMutation.correctAnswer.join(', ')
                        : currentMutation.correctAnswer}
                    </span>
                  </div>

                  {/* Diff Badge: What Changed */}
                  <div className="rounded-2xl bg-[#ECECFD]/80 p-3.5">
                    <p className="text-[11px] font-bold text-[#3A42F8] flex items-center gap-1 mb-0.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      What Changed
                    </p>
                    <MathContent
                      content={currentMutation.whatChanged}
                      className="text-[12.5px]"
                    />
                  </div>

                  {/* Why the Answer Flipped */}
                  <div className="rounded-2xl bg-[#F7F8FC] p-3.5 space-y-1">
                    <p className="text-[11.5px] font-bold text-[#0E0E12]">
                      Why the Answer Flipped
                    </p>
                    <MathContent
                      content={currentMutation.whyAnswerFlipped}
                      className="text-[12.5px]"
                    />
                  </div>

                  {/* Derivation */}
                  <div className="rounded-2xl bg-white border border-black/[0.06] p-3.5 space-y-1">
                    <p className="text-[11.5px] font-bold text-[#0E0E12]">
                      Step-by-Step Derivation
                    </p>
                    <MathContent
                      content={currentMutation.derivation}
                      className="text-[12.5px]"
                    />
                  </div>

                  {/* GATE Trap + Shortcut */}
                  <div className="hero-gradient rounded-2xl p-3.5 text-white">
                    <p className="text-[11.5px] font-bold flex items-center gap-1 mb-0.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      GATE Trap &amp; Shortcut
                    </p>
                    <MathContent
                      content={`${currentMutation.gateTrap}\n\n**Shortcut:** ${currentMutation.shortcut}`}
                      inverse
                      className="text-[12px]"
                    />
                  </div>

                  {/* Actions */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={savedToBank || savingToBank}
                      onClick={async () => {
                        if (!mutAsQuestion || savingToBank) return;
                        setSavingToBank(true);
                        try {
                          await onSaveToBank(mutAsQuestion);
                          setSavedToBank(true);
                          showToast('Saved to Vault Bank', 'success');
                        } finally {
                          setSavingToBank(false);
                        }
                      }}
                      className={`h-10 rounded-xl text-[12px] font-semibold flex items-center justify-center gap-1.5 ui-press ${
                        savedToBank
                          ? 'bg-[#E7F8EE] dark:bg-emerald-500/15 text-[#177A48] dark:text-emerald-300'
                          : 'bg-[#F4F5FA] dark:bg-white/[0.08] text-[#0E0E12] dark:text-[#F4F5FA]'
                      }`}
                    >
                      {savingToBank ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        <>
                          <Bookmark className="w-3.5 h-3.5" />
                          {savedToBank ? 'Saved ✓' : 'Save to Vault Bank'}
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!mutAsQuestion) return;
                        onAskQuestionInAi(
                          {
                            ...mutAsQuestion,
                            question: cleanQuestionHtmlForAi(mutAsQuestion.question),
                          },
                          userAnswer
                        );
                        onClose();
                      }}
                      className="h-10 rounded-xl bg-[#0B0B0F] text-white text-[12px] font-semibold flex items-center justify-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      Ask ApnaNil
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};
