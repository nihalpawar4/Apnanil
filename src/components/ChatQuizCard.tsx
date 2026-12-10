'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  X,
  ArrowRight,
  Bookmark,
  MessageSquare,
  Terminal,
  AlertTriangle,
  Eye,
  Loader2,
} from 'lucide-react';
import { ChatQuizCardSpec, Question } from '@/types';
import { hasCodeSnippet } from '@/lib/codeDetect';
import { normalizeMathText } from '@/lib/sanitizeQuizJson';
import { MathContent } from './MathContent';

export interface PersistedQuizCardState {
  selectedOption?: string;
  selectedOptions?: string[];
  natInput?: string;
  checked?: boolean;
  revealedOnly?: boolean;
  isCorrect?: boolean;
  scoreDelta?: number;
  saved?: boolean;
}

interface ChatQuizCardProps {
  card: ChatQuizCardSpec;
  storageKey: string;
  onScoreRecorded?: (
    cardKey: string,
    delta: number,
    isCorrect: boolean
  ) => void;
  onNextQuestion?: (subject: string, topic: string) => void;
  onAskAiWhy?: (prompt: string) => void;
  onSaveToVault?: (q: Question) => Promise<void> | void;
  onTraceCode?: (codeText: string, label?: string) => void;
  disabledActions?: boolean;
  loadingNext?: boolean;
}

const LETTERS = ['A', 'B', 'C', 'D'] as const;

function cleanOptionPrefix(opt: string): string {
  return opt.replace(/^[A-D]\s*[).:-]\s*/i, '').trim();
}

function readStoredCardState(storageKey: string): PersistedQuizCardState {
  if (typeof window === 'undefined' || !storageKey) return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    return JSON.parse(raw) as PersistedQuizCardState;
  } catch {
    return {};
  }
}

function writeStoredCardState(
  storageKey: string,
  state: PersistedQuizCardState
): void {
  if (typeof window === 'undefined' || !storageKey) return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // ignore storage quota failure
  }
}

function gradeCardAnswer(
  card: ChatQuizCardSpec,
  state: PersistedQuizCardState
): { isCorrect: boolean; scoreDelta: number; formattedUser: string } {
  const marks = card.marks === 2 ? 2 : 1;

  if (card.type === 'MCQ') {
    const picked = (state.selectedOption || '').trim().toUpperCase();
    const expected = (
      Array.isArray(card.correctAnswer)
        ? card.correctAnswer[0] || ''
        : String(card.correctAnswer || '')
    )
      .trim()
      .toUpperCase()
      .replace(/[^A-D]/g, '')
      .slice(0, 1);
    const ok = Boolean(picked) && picked === expected;
    const neg = marks === 2 ? -0.67 : -0.33;
    return {
      isCorrect: ok,
      scoreDelta: ok ? marks : neg,
      formattedUser: picked || 'None',
    };
  }

  if (card.type === 'MSQ') {
    const picked = [...(state.selectedOptions || [])]
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .sort();
    const expectedRaw = Array.isArray(card.correctAnswer)
      ? card.correctAnswer
      : String(card.correctAnswer || '').split(',');
    const expected = expectedRaw
      .map((s) => s.trim().toUpperCase().replace(/[^A-D]/g, ''))
      .filter(Boolean)
      .sort();
    const ok =
      picked.length > 0 &&
      picked.length === expected.length &&
      picked.every((val, i) => val === expected[i]);
    return {
      isCorrect: ok,
      scoreDelta: ok ? marks : 0,
      formattedUser: picked.join(', ') || 'None',
    };
  }

  // NAT
  const rawInput = (state.natInput || '').trim();
  const userNum = Number(rawInput);
  const expectedStr = Array.isArray(card.correctAnswer)
    ? String(card.correctAnswer[0] || '').trim()
    : String(card.correctAnswer || '').trim();
  const expectedNum = Number(expectedStr);
  const tol =
    typeof card.tolerance === 'number' && card.tolerance > 0
      ? card.tolerance
      : 0.02;

  const ok =
    rawInput.length > 0 &&
    ((Number.isFinite(userNum) &&
      Number.isFinite(expectedNum) &&
      Math.abs(userNum - expectedNum) <= tol) ||
      rawInput === expectedStr);

  return {
    isCorrect: ok,
    scoreDelta: ok ? marks : 0,
    formattedUser: rawInput || 'None',
  };
}

export const ChatQuizCard: React.FC<ChatQuizCardProps> = ({
  card,
  storageKey,
  onScoreRecorded,
  onNextQuestion,
  onAskAiWhy,
  onSaveToVault,
  onTraceCode,
  disabledActions = false,
  loadingNext = false,
}) => {
  const [state, setState] = useState<PersistedQuizCardState>(() =>
    readStoredCardState(storageKey)
  );
  const [savingVault, setSavingVault] = useState(false);

  useEffect(() => {
    setState(readStoredCardState(storageKey));
  }, [storageKey]);

  const updateState = (
    updater: (prev: PersistedQuizCardState) => PersistedQuizCardState
  ) => {
    setState((prev) => {
      const next = updater(prev);
      writeStoredCardState(storageKey, next);
      return next;
    });
  };

  const hasAnswerInput = useMemo(() => {
    if (card.type === 'MCQ') return Boolean(state.selectedOption);
    if (card.type === 'MSQ') return (state.selectedOptions?.length || 0) > 0;
    return Boolean((state.natInput || '').trim());
  }, [card.type, state.natInput, state.selectedOption, state.selectedOptions]);

  const expectedLetters = useMemo(() => {
    if (card.type === 'NAT') return [];
    const arr = Array.isArray(card.correctAnswer)
      ? card.correctAnswer
      : String(card.correctAnswer || '').split(',');
    return arr
      .map((x) => x.trim().toUpperCase().replace(/[^A-D]/g, ''))
      .filter(Boolean);
  }, [card.correctAnswer, card.type]);

  const isLocked = Boolean(state.checked || state.revealedOnly);
  const showCodeButton = Boolean(onTraceCode && hasCodeSnippet(card.question));

  const handleCheck = () => {
    if (!hasAnswerInput || isLocked) return;
    const { isCorrect, scoreDelta } = gradeCardAnswer(card, state);
    updateState((prev) => ({
      ...prev,
      checked: true,
      isCorrect,
      scoreDelta,
    }));
    onScoreRecorded?.(storageKey, scoreDelta, isCorrect);
  };

  const handleReveal = () => {
    if (isLocked) return;
    updateState((prev) => ({
      ...prev,
      revealedOnly: true,
    }));
  };

  const handleSaveVault = async () => {
    if (!onSaveToVault || state.saved || savingVault) return;
    setSavingVault(true);
    try {
      const q: Question = {
        id: `q_chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: card.type,
        marks: card.marks,
        subject: card.subject,
        topic: card.topic,
        question: card.question,
        options: card.options,
        correctAnswer: card.correctAnswer,
        explanation: card.solution || 'Solved via ApnaNil Practice Mode.',
        wrongOptionReasons: 'Review step-by-step GATE derivation.',
        gateTrap:
          card.gateTrap ||
          'Verify boundary preconditions, units, and off-by-one counts.',
        shortcutFormula: card.topic,
        source: 'APNANIL_AI',
        bookmarked: true,
      };
      await onSaveToVault(q);
      updateState((prev) => ({ ...prev, saved: true }));
    } finally {
      setSavingVault(false);
    }
  };

  const buildAskWhyPrompt = () => {
    const { formattedUser } = gradeCardAnswer(card, state);
    const expectedDisplay = Array.isArray(card.correctAnswer)
      ? card.correctAnswer.join(', ')
      : String(card.correctAnswer);
    return `Explain why my answer (${formattedUser}) on this ${card.subject} (${card.topic}) ${card.type} question compares to the official key (${expectedDisplay}). Question: ${card.question.slice(0, 420)}`;
  };

  return (
    <div className="rounded-[22px] glass-inset dark:bg-white/[0.04] dark:border-white/10 p-4 space-y-3 min-w-0">
      {/* Header Badges */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="px-2.5 py-0.5 rounded-full bg-blue-500/12 dark:bg-[#2997FF]/18 text-[#2563EB] dark:text-[#2997FF] text-[10.5px] font-extrabold tracking-tight">
            {card.type}
          </span>
          <span className="px-2.5 py-0.5 rounded-full glass-pill text-[#0E0E12] dark:text-[#F5F5F7] text-[10.5px] font-bold tabular-nums">
            {card.marks} {card.marks === 1 ? 'Mark' : 'Marks'}
          </span>
          <span className="text-[11px] font-semibold text-[#7C849E] dark:text-[#A1A1A6] truncate max-w-[200px]">
            {card.subject} · {card.topic}
          </span>
        </div>

        {state.checked && (
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums border ${
              state.isCorrect
                ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 border-emerald-500/25'
                : 'bg-rose-500/15 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 border-rose-500/25'
            }`}
          >
            {state.isCorrect
              ? `Correct · +${(state.scoreDelta ?? card.marks).toFixed(2)}`
              : `Incorrect · ${(state.scoreDelta ?? 0) < 0 ? (state.scoreDelta ?? 0).toFixed(2) : '0.00'}`}
          </span>
        )}
      </div>

      {/* Question Stem */}
      <div className="text-[13.5px] text-[#0E0E12] dark:text-[#F5F5F7] min-w-0">
        <MathContent content={normalizeMathText(card.question)} />
      </div>

      {/* Interactive Inputs */}
      {(card.type === 'MCQ' || card.type === 'MSQ') &&
        card.options &&
        card.options.length > 0 && (
          <div className="space-y-2">
            {card.type === 'MSQ' && (
              <p className="text-[11px] font-semibold text-[#2563EB] dark:text-[#2997FF]">
                Select all that apply (+{card.marks} only for exact set match, 0 negative)
              </p>
            )}

            {card.options.map((optText, idx) => {
              const letter = LETTERS[idx] || String.fromCharCode(65 + idx);
              const isSelected =
                card.type === 'MCQ'
                  ? state.selectedOption === letter
                  : (state.selectedOptions || []).includes(letter);
              const isOfficial = expectedLetters.includes(letter);
              const showWrongSelected = isLocked && isSelected && !isOfficial;
              const showRight = isLocked && isOfficial;

              let rowClass =
                'glass-inset dark:bg-white/[0.05] dark:border-white/10 hover:border-blue-500/35';
              let badgeClass =
                'bg-white/90 dark:bg-white/[0.08] text-[#0E0E12] dark:text-[#F5F5F7] border border-black/[0.08] dark:border-white/12';

              if (showRight) {
                rowClass =
                  'bg-emerald-500/12 dark:bg-emerald-500/18 border-emerald-500/35';
                badgeClass =
                  'bg-emerald-600 dark:bg-emerald-400 text-white dark:text-black border-transparent';
              } else if (showWrongSelected) {
                rowClass =
                  'bg-rose-500/12 dark:bg-rose-500/18 border-rose-500/35';
                badgeClass =
                  'bg-rose-600 dark:bg-rose-400 text-white dark:text-black border-transparent';
              } else if (isSelected) {
                rowClass =
                  'bg-blue-500/12 dark:bg-[#2997FF]/18 border-[#2563EB]/40 dark:border-[#2997FF]/45';
                badgeClass =
                  'bg-[#2563EB] dark:bg-[#2997FF] text-white dark:text-black border-transparent';
              }

              return (
                <button
                  key={letter}
                  type="button"
                  disabled={isLocked}
                  onClick={() => {
                    if (isLocked) return;
                    if (card.type === 'MCQ') {
                      updateState((prev) => ({
                        ...prev,
                        selectedOption: letter,
                      }));
                    } else {
                      updateState((prev) => {
                        const list = prev.selectedOptions || [];
                        const next = list.includes(letter)
                          ? list.filter((x) => x !== letter)
                          : [...list, letter];
                        return { ...prev, selectedOptions: next };
                      });
                    }
                  }}
                  className={`w-full p-3 rounded-[16px] border text-left flex items-start gap-2.5 transition-colors disabled:cursor-default ${rowClass}`}
                >
                  <span
                    className={`w-6 h-6 text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                      card.type === 'MSQ' ? 'rounded-[8px]' : 'rounded-full'
                    } ${badgeClass}`}
                  >
                    {showRight ? (
                      <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                    ) : showWrongSelected ? (
                      <X className="w-3.5 h-3.5" strokeWidth={2.5} />
                    ) : card.type === 'MSQ' && isSelected ? (
                      <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                    ) : (
                      letter
                    )}
                  </span>

                  <div className="flex-1 min-w-0 text-[13px] text-[#0E0E12] dark:text-[#F5F5F7]">
                    <MathContent content={normalizeMathText(cleanOptionPrefix(optText))} />
                  </div>
                </button>
              );
            })}
          </div>
        )}

      {card.type === 'NAT' && (
        <div className="space-y-2">
          <input
            type="text"
            inputMode="decimal"
            disabled={isLocked}
            value={state.natInput || ''}
            onChange={(e) => {
              const cleaned = e.target.value.replace(/[^0-9.-]/g, '');
              updateState((prev) => ({ ...prev, natInput: cleaned }));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && hasAnswerInput && !isLocked) {
                e.preventDefault();
                handleCheck();
              }
            }}
            placeholder="Enter numerical answer..."
            aria-label="Numerical Answer"
            className="w-full h-11 px-3.5 rounded-[14px] glass-card dark:bg-white/[0.06] border border-black/[0.08] dark:border-white/12 text-[15px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] placeholder:text-[#7C849E] dark:placeholder:text-[#6E6E73] outline-none tabular-nums"
          />
          {isLocked && (
            <p className="text-[12px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
              Official Answer:{' '}
              {Array.isArray(card.correctAnswer)
                ? card.correctAnswer.join(', ')
                : card.correctAnswer}
              {card.tolerance ? ` (±${card.tolerance})` : ''}
            </p>
          )}
        </div>
      )}

      {/* Pre-Check Actions */}
      {!isLocked && (
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={!hasAnswerInput}
            onClick={handleCheck}
            className="h-9 px-4 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[12px] font-bold inline-flex items-center gap-1.5 disabled:opacity-40 ui-press"
          >
            <Check className="w-3.5 h-3.5" />
            Check Answer
          </button>

          <button
            type="button"
            onClick={handleReveal}
            className="h-9 px-3 rounded-full text-[12px] font-semibold text-[#4E5468] dark:text-[#A1A1A6] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7] inline-flex items-center gap-1 ui-press"
          >
            <Eye className="w-3.5 h-3.5" />
            Reveal Solution
          </button>
        </div>
      )}

      {/* Solution + GATE Trap + Post-Check Actions */}
      {isLocked && (
        <div className="space-y-2.5 pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
          {card.solution && (
            <div className="rounded-[16px] glass-card dark:bg-white/[0.04] p-3.5 space-y-1 min-w-0">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#2563EB] dark:text-[#2997FF]">
                Step-by-Step Solution
              </p>
              <div className="text-[12.5px] text-[#0E0E12] dark:text-[#F5F5F7]">
                <MathContent content={normalizeMathText(card.solution)} />
              </div>
            </div>
          )}

          {card.gateTrap && (
            <div className="rounded-[14px] bg-rose-500/10 dark:bg-rose-500/15 border border-rose-500/20 px-3 py-2.5 space-y-0.5 min-w-0">
              <p className="text-[11px] font-bold text-[#9F1764] dark:text-rose-300 inline-flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                GATE Trap
              </p>
              <div className="text-[12px] text-[#0E0E12] dark:text-[#F5F5F7]">
                <MathContent content={normalizeMathText(card.gateTrap)} />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {onNextQuestion && (
              <button
                type="button"
                disabled={disabledActions || Boolean(loadingNext)}
                onClick={() => onNextQuestion(card.subject, card.topic)}
                className="h-8 px-3 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[11.5px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50 ui-press"
              >
                {loadingNext ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Preparing next...
                  </>
                ) : (
                  <>
                    Next Question
                    <ArrowRight className="w-3 h-3" />
                  </>
                )}
              </button>
            )}

            {onAskAiWhy && (
              <button
                type="button"
                disabled={disabledActions}
                onClick={() => onAskAiWhy(buildAskWhyPrompt())}
                className="h-8 px-3 rounded-full glass-pill text-[11.5px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] inline-flex items-center gap-1 disabled:opacity-40 ui-press"
              >
                <MessageSquare className="w-3 h-3 text-[#2563EB] dark:text-[#2997FF]" />
                Ask AI Why
              </button>
            )}

            {onSaveToVault && (
              <button
                type="button"
                disabled={Boolean(state.saved) || savingVault}
                onClick={() => void handleSaveVault()}
                className={`h-8 px-3 rounded-full glass-pill text-[11.5px] font-semibold inline-flex items-center gap-1 ui-press ${
                  state.saved
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-[#0E0E12] dark:text-[#F5F5F7]'
                }`}
              >
                {state.saved ? (
                  <>
                    <Check className="w-3 h-3" />
                    Saved ✓
                  </>
                ) : (
                  <>
                    <Bookmark className="w-3 h-3 text-[#2563EB] dark:text-[#2997FF]" />
                    Save to Vault
                  </>
                )}
              </button>
            )}

            {showCodeButton && (
              <button
                type="button"
                onClick={() =>
                  onTraceCode?.(card.question, `${card.subject} · ${card.topic}`)
                }
                className="h-8 px-3 rounded-full bg-sky-500/12 dark:bg-[#2997FF]/20 text-[#2563EB] dark:text-[#2997FF] text-[11.5px] font-bold inline-flex items-center gap-1 ui-press"
              >
                <Terminal className="w-3 h-3" />
                Trace Code
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
