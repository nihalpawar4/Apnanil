'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Lock,
  Unlock,
  Terminal,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import { Question } from '@/types';
import {
  checkStepLockCheckpoint,
  diagnoseNatAnswer,
  evaluateCounterexampleInput,
} from '@/lib/scoring';
import { fetchWithFirebaseAuth } from '@/lib/authHeaders';
import { MathContent } from './MathContent';

interface StepLockCheckpointPanelProps {
  question: Question;
  onStepComplete?: (finalAnswerValue: string) => void;
}

interface StepOutcome {
  passed: boolean;
  userVal: string;
}

export const StepLockCheckpointPanel: React.FC<StepLockCheckpointPanelProps> = ({
  question,
  onStepComplete,
}) => {
  const checkpoints = question.checkpoints || [];
  const [unlockedIdx, setUnlockedIdx] = useState(0);
  const [inputs, setInputs] = useState<Record<number, string>>({});
  const [outcomes, setOutcomes] = useState<Record<number, StepOutcome>>({});

  if (checkpoints.length === 0) return null;

  const lockCheckpoint = (idx: number) => {
    const cp = checkpoints[idx];
    const userVal = (inputs[idx] || '').trim();
    if (!cp || !userVal) return;

    const passed = checkStepLockCheckpoint(
      cp.expectedAnswer,
      userVal,
      cp.acceptAlternatives
    );

    const nextOutcomes = {
      ...outcomes,
      [idx]: { passed, userVal },
    };
    setOutcomes(nextOutcomes);

    if (idx + 1 < checkpoints.length) {
      setUnlockedIdx(idx + 1);
    } else {
      // Final checkpoint locked -> pass user's final value (or expected if earlier mismatch handled)
      onStepComplete?.(passed ? String(question.correctAnswer) : userVal);
    }
  };

  return (
    <div className="space-y-3 min-w-0">
      {question.codeOrScenario && (
        <pre className="w-full max-w-full bg-[#F4F5FA] border border-black/[0.06] rounded-2xl p-3.5 overflow-x-auto whitespace-pre text-[12px] leading-relaxed text-[#0E0E12] font-mono">
          {question.codeOrScenario}
        </pre>
      )}

      <div className="space-y-2.5">
        {checkpoints.map((cp, idx) => {
          const isLockedFuture = idx > unlockedIdx;
          const outcome = outcomes[idx];
          const isDone = Boolean(outcome);
          const currentInput = inputs[idx] || '';

          if (isLockedFuture) {
            return (
              <div
                key={cp.stepNumber}
                className="rounded-2xl glass-inset dark:bg-white/[0.04] dark:border-white/[0.08] px-3.5 py-2.5 flex items-center gap-2 text-[12px] font-semibold text-[#84889C] dark:text-[#A1A1A6]"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Checkpoint {cp.stepNumber} (Unlocks after Step {idx})</span>
              </div>
            );
          }

          return (
            <div
              key={cp.stepNumber}
              className={`rounded-2xl border p-3.5 space-y-2.5 ${
                isDone
                  ? outcome.passed
                    ? 'bg-emerald-500/12 dark:bg-emerald-500/15 border-emerald-500/25'
                    : 'bg-amber-500/12 dark:bg-amber-500/15 border-amber-500/25'
                  : 'glass-inset dark:bg-white/[0.05] border-[#3A42F8]/20 dark:border-[#2997FF]/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-extrabold text-[#3A42F8] inline-flex items-center gap-1.5">
                  <Unlock className="w-3.5 h-3.5" />
                  Checkpoint {cp.stepNumber} of {checkpoints.length}
                </span>
                {isDone && (
                  <span
                    className={`text-[11px] font-bold inline-flex items-center gap-1 ${
                      outcome.passed ? 'text-[#177A48]' : 'text-[#B45309]'
                    }`}
                  >
                    {outcome.passed ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Checkpoint Verified
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Bug Caught at Step {cp.stepNumber}
                      </>
                    )}
                  </span>
                )}
              </div>

              <MathContent content={cp.prompt} className="text-[13px]" />

              {!isDone ? (
                <div className="space-y-2">
                  {cp.options && cp.options.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {cp.options.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() =>
                            setInputs((prev) => ({ ...prev, [idx]: opt }))
                          }
                          className={`p-2.5 rounded-xl text-left text-[12px] font-semibold border transition-colors ${
                            currentInput === opt
                              ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] border-transparent'
                              : 'glass-inset text-[#0E0E12] dark:text-[#F5F5F7]'
                          }`}
                        >
                          <MathContent
                            content={opt}
                            inverse={currentInput === opt}
                            className="text-[12px]"
                          />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={currentInput}
                      onChange={(e) =>
                        setInputs((prev) => ({ ...prev, [idx]: e.target.value }))
                      }
                      placeholder="Type state / value at this checkpoint..."
                      className="w-full h-10 px-3 rounded-xl bg-white border border-black/[0.08] text-[13px] font-semibold text-[#0E0E12] outline-none"
                    />
                  )}

                  <button
                    type="button"
                    disabled={!currentInput.trim()}
                    onClick={() => lockCheckpoint(idx)}
                    className="h-9 px-4 rounded-xl bg-[#0B0B0F] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                  >
                    Lock Checkpoint {cp.stepNumber}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5 text-[12px]">
                  {!outcome.passed && (
                    <div className="rounded-xl bg-amber-500/10 dark:bg-amber-500/15 p-2.5 text-[#92400E] dark:text-amber-300 font-medium">
                      <MathContent
                        content={cp.catchBugMessage}
                        className="text-[12px]"
                      />
                    </div>
                  )}
                  <p className="font-semibold text-[#0E0E12]">
                    State Entering Next Step:{' '}
                    <span className="font-normal text-[#2B2D38]">
                      {cp.stateSummaryAfterStep || cp.expectedAnswer}
                    </span>
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface CounterexampleQuickInputProps {
  question: Question;
  onVerifiedCounterexample?: () => void;
}

export const CounterexampleQuickInput: React.FC<
  CounterexampleQuickInputProps
> = ({ question, onVerifiedCounterexample }) => {
  const [open, setOpen] = useState(false);
  const [typedInput, setTypedInput] = useState('');
  const [checking, setChecking] = useState(false);
  const [verdict, setVerdict] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const handleCheck = async () => {
    const val = typedInput.trim();
    if (!val || checking) return;

    const fast = evaluateCounterexampleInput(question, val);
    if (fast.matched) {
      setVerdict({
        ok: true,
        message:
          question.counterexampleTrace ||
          'Counterexample breaks the claim cleanly!',
      });
      onVerifiedCounterexample?.();
      return;
    }

    setChecking(true);
    try {
      const res = await fetchWithFirebaseAuth('/api/ai/elite-drill', {
        method: 'POST',
        body: JSON.stringify({
          action: 'verify_counterexample',
          claim: question.claimStatement || question.question,
          question: question.question,
          typedInput: val,
          subject: question.subject,
        }),
      });
      const data = (await res.json()) as {
        breaksClaim?: boolean;
        explanation?: string;
      };
      setVerdict({
        ok: Boolean(data.breaksClaim),
        message:
          data.explanation || 'Evaluated against edge-case invariants.',
      });
      if (data.breaksClaim) {
        onVerifiedCounterexample?.();
      }
    } catch {
      setVerdict({
        ok: false,
        message: 'Check the edge-case options above or verify boundary inputs.',
      });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-2 pt-1">
      {question.claimStatement && (
        <div className="rounded-2xl bg-rose-500/10 dark:bg-rose-500/15 border border-rose-500/20 px-3.5 py-2.5 text-[12.5px]">
          <span className="text-[11px] font-bold text-[#9F1764] dark:text-rose-300 block mb-0.5">
            Claim Under Attack
          </span>
          <MathContent
            content={question.claimStatement}
            className="text-[12.5px]"
          />
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="text-[12px] font-semibold text-[#3A42F8] inline-flex items-center gap-1.5"
      >
        <Terminal className="w-3.5 h-3.5" />
        {open ? 'Hide custom counterexample box' : 'Or type minimal counterexample'}
      </button>

      {open && (
        <div className="rounded-2xl bg-[#F4F5FA] p-3 space-y-2">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={typedInput}
              onChange={(e) => setTypedInput(e.target.value)}
              placeholder="e.g., n = 0, G = ({v}, {}), x = -1"
              className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-white border border-black/[0.06] text-[12.5px] text-[#0E0E12] outline-none"
            />
            <button
              type="button"
              disabled={!typedInput.trim() || checking}
              onClick={handleCheck}
              className="h-9 px-3 rounded-xl bg-[#0B0B0F] text-white text-[12px] font-semibold shrink-0 inline-flex items-center gap-1 disabled:opacity-40"
            >
              {checking && <Loader2 className="w-3 h-3 animate-spin" />}
              Check
            </button>
          </div>

          {verdict && (
            <div
              className={`rounded-xl px-3 py-2 text-[12px] font-medium ${
                verdict.ok
                  ? 'bg-[#E7F8EE] text-[#177A48]'
                  : 'bg-[#FCECF4] text-[#9F1764]'
              }`}
            >
              {verdict.message}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface NatPrecisionQuickCheckProps {
  question: Question;
  userAnswer: string | string[] | undefined;
}

export const NatPrecisionQuickCheck: React.FC<NatPrecisionQuickCheckProps> = ({
  question,
  userAnswer,
}) => {
  const [revealed, setRevealed] = useState(false);

  const hasVal =
    typeof userAnswer === 'string' && userAnswer.trim().length > 0;
  const diag = revealed ? diagnoseNatAnswer(question, userAnswer) : null;

  return (
    <div className="space-y-2 pt-1">
      <button
        type="button"
        disabled={!hasVal}
        onClick={() => setRevealed(true)}
        className="h-9 px-3.5 rounded-xl bg-[#EBF4FF] hover:bg-[#3A42F8] hover:text-white text-[#2648B8] text-[12px] font-semibold transition-colors disabled:opacity-40"
      >
        Check Unit / Rounding Precision
      </button>

      {diag && (
        <div
          className={`rounded-2xl border p-3.5 space-y-1 ${
            diag.status === 'exact'
              ? 'bg-[#E7F8EE] border-[#177A48]/25 text-[#177A48]'
              : diag.status === 'slip'
                ? 'bg-[#FEF3C7] border-[#D97706]/30 text-[#92400E]'
                : 'bg-[#FCECF4] border-[#EA36A5]/25 text-[#9F1764]'
          }`}
        >
          <p className="text-[12px] font-extrabold">{diag.title}</p>
          <MathContent content={diag.detail} className="text-[12.5px]" />
          {diag.status !== 'exact' && question.shortcutFormula && (
            <div className="pt-1 border-t border-black/[0.06] text-[12px] text-[#0E0E12]">
              <span className="font-bold">Unit Check: </span>
              <MathContent
                content={question.shortcutFormula}
                className="text-[12px] inline"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
