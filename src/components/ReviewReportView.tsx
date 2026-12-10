'use client';

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  ChevronLeft,
  RotateCcw,
  MessageSquare,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Bookmark,
  AlertTriangle,
  Sparkles,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Scale,
  ChevronDown,
  ChevronUp,
  GitCompareArrows,
  Flame,
  Terminal,
} from 'lucide-react';
import { InfoPopoverButton } from './InfoPopoverButton';
import { hasCodeSnippet } from '@/lib/codeDetect';
import { TraceCodeSheet, TraceCodeTarget } from './TraceCodeSheet';
import {
  KeyVerificationResult,
  MistakeCategory,
  Question,
  TestAttempt,
  TrapCureSummaryItem,
} from '@/types';
import {
  diagnoseNatAnswer,
  hasAttemptedQuestion,
  isKeyPendingQuestion,
  isQuestionCorrect,
  normalizeAnswerText,
  optionIndexToLetter,
  predictGateAirBand,
} from '@/lib/scoring';
import { computeNegativeRiskAudit } from '@/lib/riskAuditor';
import { formatTrapSummaryHeadline } from '@/lib/trapTracker';
import {
  applyVerifiedKeyToAttempt,
  cacheVerificationOnAttempt,
} from '@/lib/keyVerifyHelper';
import { fetchWithFirebaseAuth } from '@/lib/authHeaders';
import { useActivityTracker } from '@/context/ActivityTrackerContext';
import { useToast } from '@/context/ToastContext';
import { ApnaNilAvatar } from './ApnaNilAvatar';
import { MathMarkdown } from './MathMarkdown';
import { MathContent } from './MathContent';
import { MermaidDiagram } from './MermaidDiagram';
import {
  DistractorAnatomySheet,
  DistractorTargetQuestion,
} from './DistractorAnatomySheet';

interface ReviewReportViewProps {
  uid?: string;
  attempt: TestAttempt;
  avatarUrl?: string;
  initialQuestionIndex?: number;
  isEvaluatingActively?: boolean;
  onBack: () => void;
  onTagMistake: (questionId: string, category: MistakeCategory) => void;
  onUpdateAttempt?: (updatedAttempt: TestAttempt) => Promise<void> | void;
  onAskApnaNil: (
    question: Question,
    userAnswer: string | string[] | undefined,
    questionIndex: number
  ) => void;
  onRetakeWrong: (attempt: TestAttempt) => void;
  onBookmarkQuestion: (question: Question) => void;
  onResumeEvaluation?: (attempt: TestAttempt) => void;
}

const MISTAKE_TYPES: MistakeCategory[] = ['Conceptual', 'Calculation', 'Guessing'];

export const ReviewReportView: React.FC<ReviewReportViewProps> = ({
  uid,
  attempt,
  avatarUrl,
  initialQuestionIndex,
  isEvaluatingActively = false,
  onBack,
  onTagMistake,
  onUpdateAttempt,
  onAskApnaNil,
  onRetakeWrong,
  onBookmarkQuestion,
  onResumeEvaluation,
}) => {
  const [qIdx, setQIdx] = useState(initialQuestionIndex ?? 0);
  const [verifyingQId, setVerifyingQId] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [expandedDerivationQId, setExpandedDerivationQId] = useState<string | null>(
    null
  );
  const [distractorTarget, setDistractorTarget] =
    useState<DistractorTargetQuestion | null>(null);
  const [traceTarget, setTraceTarget] = useState<TraceCodeTarget | null>(null);
  const { startActivity, completeActivity, failActivity } = useActivityTracker();
  const { showToast } = useToast();

  useEffect(() => {
    setQIdx(initialQuestionIndex ?? 0);
  }, [attempt.id, initialQuestionIndex]);

  const currentQ = attempt.questions[qIdx] || attempt.questions[0];

  useEffect(() => {
    setVerifyError(null);
  }, [currentQ?.id]);

  const userAns = currentQ ? attempt.answers[currentQ.id] : undefined;
  const attempted = hasAttemptedQuestion(userAns);
  const keyPending = currentQ ? isKeyPendingQuestion(currentQ) : false;
  const correct = currentQ && !keyPending ? isQuestionCorrect(currentQ, userAns) : false;
  const riskAudit = computeNegativeRiskAudit(attempt);

  const handleRunBlindKeyVerify = async () => {
    if (!currentQ || verifyingQId) return;
    const targetIdx = qIdx;
    setVerifyingQId(currentQ.id);
    setVerifyError(null);
    const actId = startActivity({
      kind: 'verify_key',
      title: `Double-checking Q${targetIdx + 1} key...`,
    });
    try {
      const res = await fetchWithFirebaseAuth('/api/ai/verify-key', {
        method: 'POST',
        body: JSON.stringify({
          testId: attempt.id,
          questionId: currentQ.id,
          questionText: currentQ.question,
          questionType: currentQ.type,
          options: currentQ.options,
          originalAnswer: currentQ.correctAnswer,
          originalNatRange: currentQ.natRange,
          subject: currentQ.subject,
          marks: currentQ.marks,
        }),
      });
      const data = (await res.json()) as {
        verification?: KeyVerificationResult;
        error?: string;
      };
      if (!res.ok || !data.verification) {
        const msg = data.error || `Verification failed (HTTP ${res.status})`;
        setVerifyError(msg);
        failActivity(actId, msg, {
          onRetry: () => void handleRunBlindKeyVerify(),
        });
        return;
      }

      const nextAttempt = cacheVerificationOnAttempt(
        attempt,
        currentQ.id,
        data.verification
      );
      await onUpdateAttempt?.(nextAttempt);
      if (data.verification.status === 'corrected') {
        setExpandedDerivationQId(currentQ.id);
      }
      completeActivity(actId, {
        title:
          data.verification.status === 'corrected'
            ? `Q${targetIdx + 1} Key Discrepancy Found`
            : `Q${targetIdx + 1} Key Verified ✓`,
        onOpen: () => {
          setQIdx(targetIdx);
          setExpandedDerivationQId(currentQ.id);
        },
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to run blind key verification right now.';
      setVerifyError(msg);
      failActivity(actId, msg, {
        onRetry: () => void handleRunBlindKeyVerify(),
      });
    } finally {
      setVerifyingQId(null);
    }
  };

  const handleApplyVerifiedKey = async () => {
    if (!currentQ?.keyVerification) return;
    const recalculated = applyVerifiedKeyToAttempt(
      attempt,
      currentQ.id,
      currentQ.keyVerification
    );
    await onUpdateAttempt?.(recalculated);
    showToast('Verified key applied & score updated', 'success');
  };

  const isStillEvaluating = attempt.evaluationStatus === 'evaluating';
  const evaluatedCount = attempt.evaluatedCount ?? 0;
  const totalToEvaluate = attempt.totalToEvaluate ?? attempt.totalQuestions;

  const wrongQuestions = attempt.questions.filter(
    (q) => !isKeyPendingQuestion(q) && !isQuestionCorrect(q, attempt.answers[q.id])
  );
  const skippedCount = attempt.questions.filter(
    (q) => !hasAttemptedQuestion(attempt.answers[q.id])
  ).length;
  const wrongCount = attempt.questions.filter(
    (q) =>
      !isKeyPendingQuestion(q) &&
      hasAttemptedQuestion(attempt.answers[q.id]) &&
      !isQuestionCorrect(q, attempt.answers[q.id])
  ).length;

  const scoreRatio = attempt.maxScore > 0 ? attempt.score / attempt.maxScore : 0;
  const airBand = predictGateAirBand(attempt.accuracy, scoreRatio);
  const avgSecPerQ =
    attempt.totalQuestions > 0
      ? Math.round(attempt.timeTakenSec / attempt.totalQuestions)
      : 0;

  const subjectMap = new Map<string, { total: number; correct: number }>();
  attempt.questions.forEach((q) => {
    const prev = subjectMap.get(q.subject) || { total: 0, correct: 0 };
    prev.total += 1;
    if (isQuestionCorrect(q, attempt.answers[q.id])) prev.correct += 1;
    subjectMap.set(q.subject, prev);
  });

  const mistakeCounts: Record<MistakeCategory, number> = {
    Conceptual: 0,
    Calculation: 0,
    Guessing: 0,
  };
  Object.values(attempt.mistakeTags || {}).forEach((tag) => {
    if (mistakeCounts[tag] !== undefined) mistakeCounts[tag]++;
  });

  const isOptionSelectedByUser = (letter: string): boolean => {
    if (!userAns) return false;
    if (Array.isArray(userAns)) return userAns.includes(letter);
    return userAns === letter;
  };

  const isOptionOfficial = (q: Question, letter: string): boolean => {
    if (Array.isArray(q.correctAnswer)) return q.correctAnswer.includes(letter);
    return q.correctAnswer === letter;
  };

  return (
    <div className="pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-10 space-y-4 max-w-full min-w-0">
      <header className="flex items-center justify-between pt-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="w-10 h-10 rounded-full glass-pill flex items-center justify-center text-[#0E0E12] dark:text-[#F5F5F7] shrink-0 ui-press"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-[20px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F5F5F7] truncate">
              Test Analysis &amp; Review
            </h1>
            <p className="text-[12px] text-[#7C849E] dark:text-[#A1A1A6] truncate">{attempt.title}</p>
          </div>
        </div>
      </header>

      {/* Live Background Evaluation Banner (if still checking PYQs) */}
      {isStillEvaluating && (
        <div className="rounded-[22px] bg-[#ECECFD] border border-[#3A42F8]/20 p-4 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <Loader2 className="w-4 h-4 animate-spin text-[#3A42F8] shrink-0" />
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-[#0E0E12]">
                Checking answers in background ({evaluatedCount} / {totalToEvaluate})
              </p>
              <p className="text-[11.5px] text-[#2B2D38]">
                Checked questions and GateOverflow links below are ready to inspect right now.
              </p>
            </div>
          </div>
          {!isEvaluatingActively && onResumeEvaluation && (
            <button
              type="button"
              onClick={() => onResumeEvaluation(attempt)}
              className="h-8 px-3.5 rounded-full bg-[#0B0B0F] text-white text-[11.5px] font-bold flex items-center gap-1.5 shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Resume Checking
            </button>
          )}
        </div>
      )}

      {/* Vibrant Blue-to-Pink Score Summary Banner */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="hero-gradient rounded-[26px] p-5 text-white shadow-soft space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-[24px] font-extrabold tracking-tight tabular-nums">
            {attempt.score} / {attempt.maxScore} Marks
          </p>
          <span className="px-3 py-1 rounded-full bg-white/20 text-[12px] font-bold tabular-nums">
            {attempt.accuracy}% Accuracy
          </span>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap text-[12px] font-semibold text-white/95 tabular-nums">
          <span>Avg {avgSecPerQ}s / Q</span>
          <span>•</span>
          <span>Correct: {attempt.correctCount}</span>
          <span>•</span>
          <span>Wrong: {wrongCount}</span>
          <span>•</span>
          <span>Skipped: {skippedCount}</span>
          <span>•</span>
          <span>{airBand}</span>
        </div>
      </motion.div>

      {/* Negative-Marking Risk Audit Card (Instant Deterministic Telemetry) */}
      <div className="glass-card !rounded-[24px] p-5 space-y-3 min-w-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-full bg-blue-500/12 dark:bg-[#2997FF]/18 flex items-center justify-center text-[#2563EB] dark:text-[#2997FF] shrink-0">
              <Scale className="w-4 h-4" />
            </div>
            <h2 className="text-[14.5px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] truncate">
              Negative-Marking Risk Audit
            </h2>
            <InfoPopoverButton
              align="left"
              title="Negative-Marking Risk Audit"
              body="Shows positive marks earned vs negative marks lost on wrong MCQs (-1/3 on 1-mark, -2/3 on 2-mark). MSQs and NATs have zero negative marking."
            />
          </div>

          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
              riskAudit.negativeDamage === 0
                ? 'bg-[#E7F8EE] text-[#177A48]'
                : 'bg-[#FCECF4] text-[#9F1764]'
            }`}
          >
            {riskAudit.negativeDamage === 0
              ? 'Zero Damage'
              : `-${riskAudit.negativeDamage.toFixed(2)} Marks Lost`}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-[16px] bg-[#F4F5FA] p-3 min-w-0">
            <p className="text-[11px] font-semibold text-[#84889C] truncate">
              Gross Score
            </p>
            <p className="text-[15px] font-extrabold text-[#0E0E12] mt-0.5 tabular-nums">
              {riskAudit.grossScore.toFixed(2)}
            </p>
          </div>
          <div
            className={`rounded-[16px] p-3 min-w-0 ${
              riskAudit.negativeDamage > 0 ? 'bg-[#FCECF4]' : 'bg-[#E7F8EE]'
            }`}
          >
            <p
              className={`text-[11px] font-semibold truncate ${
                riskAudit.negativeDamage > 0 ? 'text-[#9F1764]' : 'text-[#177A48]'
              }`}
            >
              MCQ Penalty
            </p>
            <p className="text-[15px] font-extrabold text-[#0E0E12] mt-0.5 tabular-nums">
              -{riskAudit.negativeDamage.toFixed(2)}
            </p>
          </div>
          <div className="rounded-[16px] bg-[#E7F8EE] p-3 min-w-0">
            <p className="text-[11px] font-semibold text-[#177A48] truncate">
              No-Guess Score
            </p>
            <p className="text-[15px] font-extrabold text-[#0E0E12] mt-0.5 tabular-nums">
              {riskAudit.counterfactualScore.toFixed(2)}
            </p>
          </div>
        </div>

        <p className="text-[12.5px] text-[#2B2D38] leading-relaxed">
          {riskAudit.summaryText}
        </p>

        <div
          className={`rounded-[16px] px-3.5 py-2.5 text-[12px] font-semibold ${
            riskAudit.negativeDamage === 0
              ? 'bg-[#E7F8EE] text-[#177A48]'
              : 'bg-[#F4F5FA] text-[#0E0E12]'
          }`}
        >
          {riskAudit.actionableRule}
        </div>
      </div>

      {/* Trap Cure Summary Card (Shown on Cure My Traps Retests) */}
      {attempt.trapCureSummary && attempt.trapCureSummary.length > 0 && (
        <div className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#FCECF4] flex items-center justify-center text-[#EA36A5] shrink-0">
                <Flame className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[14.5px] font-bold text-[#0E0E12] dark:text-[#F4F5FA] truncate">
                  Fix My Mistakes Progress
                </h2>
                <p className="text-[12px] font-semibold text-[#3A42F8] dark:text-indigo-300 truncate">
                  {formatTrapSummaryHeadline(attempt.trapCureSummary)}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            {attempt.trapCureSummary.map((item: TrapCureSummaryItem) => {
              const badgeStyle =
                item.outcome === 'cured_now' || item.outcome === 'already_cured'
                  ? 'bg-[#E7F8EE] text-[#177A48]'
                  : item.outcome === 'reset_failed'
                    ? 'bg-[#FCECF4] text-[#9F1764]'
                    : 'bg-[#ECECFD] text-[#3A42F8]';
              const badgeText =
                item.outcome === 'cured_now' || item.outcome === 'already_cured'
                  ? 'CURED ✓ (2/2 days)'
                  : item.outcome === 'reset_failed'
                    ? 'Reset to 0/2 · Triggered'
                    : item.outcome === 'still_same_day'
                      ? `${item.daysCompleted}/2 Days · Same Day`
                      : '1/2 Days · Beat tomorrow!';

              return (
                <div
                  key={item.trapId}
                  className="rounded-[14px] glass-inset px-3 py-2 flex items-center justify-between gap-2 text-[12px]"
                >
                  <span className="font-semibold text-[#0E0E12] dark:text-[#F5F5F7] truncate min-w-0">
                    {item.subject} · {item.topic}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold shrink-0 whitespace-nowrap ${badgeStyle}`}
                  >
                    {badgeText}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Subject & Mistake Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="swiss-card p-4 space-y-2">
          <p className="text-[13px] font-bold text-[#0E0E12]">Subject Accuracy</p>
          <div className="space-y-1.5">
            {Array.from(subjectMap.entries()).map(([sub, stat]) => {
              const pct = Math.round((stat.correct / stat.total) * 100);
              return (
                <div key={sub} className="flex items-center justify-between text-[12px] gap-2">
                  <span className="font-medium text-[#2B2D38] truncate">{sub}</span>
                  <span className="font-bold text-[#0E0E12] tabular-nums shrink-0">
                    {stat.correct}/{stat.total} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="swiss-card p-4 space-y-2">
          <p className="text-[13px] font-bold text-[#0E0E12]">
            Mistake Diagnosis Tags
          </p>
          <div className="grid grid-cols-3 gap-2">
            {MISTAKE_TYPES.map((cat) => (
              <div
                key={cat}
                className="rounded-[14px] bg-[#F4F5FA] p-2.5 text-center"
              >
                <p className="text-[16px] font-extrabold text-[#0E0E12] tabular-nums">
                  {mistakeCounts[cat]}
                </p>
                <p className="text-[11px] font-semibold text-[#84889C]">{cat}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Retake Wrong Only */}
      {wrongQuestions.length > 0 && (
        <button
          type="button"
          onClick={() => onRetakeWrong(attempt)}
          className="w-full h-11 rounded-full bg-[#0B0B0F] text-white text-[13.5px] font-semibold flex items-center justify-center gap-2"
        >
          <RotateCcw className="w-4 h-4" />
          Retake Wrong Questions Only ({wrongQuestions.length} Qs)
        </button>
      )}

      {/* Question Selector Strip */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar flex-nowrap -mx-4 px-4 py-0.5 after:content-[''] after:w-2 after:shrink-0">
        {attempt.questions.map((q, idx) => {
          const att = hasAttemptedQuestion(attempt.answers[q.id]);
          const qPending = isKeyPendingQuestion(q);
          const ok = !qPending && isQuestionCorrect(q, attempt.answers[q.id]);
          const active = idx === qIdx;
          return (
            <button
              key={q.id}
              type="button"
              onClick={() => setQIdx(idx)}
              className={`h-9 px-3.5 rounded-full text-[12px] font-bold shrink-0 whitespace-nowrap border tabular-nums ${
                qPending && isStillEvaluating
                  ? 'bg-[#EBF4FF] text-[#2648B8] border-[#3A42F8]/20'
                  : ok
                    ? 'bg-[#E7F8EE] text-[#177A48] border-[#177A48]/20'
                    : att && !qPending
                      ? 'bg-[#FCECF4] text-[#9F1764] border-[#EA36A5]/25'
                      : 'bg-white text-[#84889C] border-black/[0.06]'
              } ${active ? 'ring-2 ring-[#3A42F8]' : ''}`}
            >
              Q{idx + 1}
            </button>
          );
        })}
      </div>

      {currentQ && (
        <div key={currentQ.id} className="space-y-3 min-w-0">
          {/* 1. Question + Answer Comparison + Step-by-Step KaTeX Solution */}
          <div className="swiss-card p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2.5 min-w-0">
                <ApnaNilAvatar
                  src={avatarUrl}
                  fallbackLabel="AN"
                  size={36}
                  state={correct ? 'idle' : 'trap-alert'}
                />
                <div className="min-w-0">
                  <p className="text-[14px] font-bold text-[#0E0E12] truncate">
                    Question {qIdx + 1} •{' '}
                    {currentQ.secondarySubject
                      ? `${currentQ.subject} × ${currentQ.secondarySubject}`
                      : currentQ.subject}{' '}
                    ({currentQ.type})
                  </p>
                  <p className="text-[11px] text-[#84889C] truncate">
                    {currentQ.source === 'VERIFIED_PYQ' && currentQ.year
                      ? `Verified PYQ ${currentQ.year} ${currentQ.paperSet || ''}`
                      : 'ApnaNil AI Practice'}{' '}
                    • {currentQ.topic}
                  </p>
                </div>
              </div>

              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 shrink-0 ${
                  keyPending
                    ? 'bg-[#EBF4FF] text-[#2648B8]'
                    : correct
                      ? 'bg-[#E7F8EE] text-[#177A48]'
                      : attempted
                        ? 'bg-[#FCECF4] text-[#9F1764]'
                        : 'bg-[#F4F5FA] text-[#84889C]'
                }`}
              >
                {keyPending ? (
                  <Sparkles className="w-3.5 h-3.5" />
                ) : correct ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : attempted ? (
                  <XCircle className="w-3.5 h-3.5" />
                ) : (
                  <MinusCircle className="w-3.5 h-3.5" />
                )}
                {keyPending
                  ? 'Key Check'
                  : correct
                    ? 'Correct'
                    : attempted
                      ? 'Wrong'
                      : 'Skipped'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div
                className={`rounded-[16px] p-3 ${
                  correct
                    ? 'bg-[#E7F8EE] dark:bg-emerald-500/15'
                    : attempted
                      ? 'bg-[#FCECF4] dark:bg-rose-500/15'
                      : 'bg-[#F4F5FA] dark:bg-white/[0.05]'
                }`}
              >
                <p className="text-[11px] font-medium text-[#84889C] dark:text-[#A1A6BE]">
                  Your Answer
                </p>
                <p className="text-[14px] font-extrabold text-[#0E0E12] dark:text-[#F4F5FA] mt-0.5 tabular-nums">
                  {normalizeAnswerText(userAns)}
                </p>
              </div>
              <div className="rounded-[16px] bg-[#E7F8EE] dark:bg-emerald-500/15 p-3">
                <p className="text-[11px] font-medium text-[#177A48] dark:text-emerald-300">
                  Official Answer
                </p>
                <p className="text-[14px] font-extrabold text-[#0E0E12] dark:text-[#F4F5FA] mt-0.5 tabular-nums">
                  {normalizeAnswerText(currentQ.correctAnswer)}
                </p>
              </div>
            </div>

            {/* Tidy AI Tools Strip + Deep Derivation Toggle */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#84889C] dark:text-[#A1A6BE] mr-0.5">
                  AI Tools:
                </span>
                <button
                  type="button"
                  disabled={verifyingQId === currentQ.id}
                  onClick={handleRunBlindKeyVerify}
                  title="Re-solve independently in Deep Mode to verify"
                  className="h-8 px-3 rounded-xl bg-[#ECECFD] dark:bg-indigo-500/15 hover:bg-[#3A42F8] hover:text-white text-[#3A42F8] dark:text-indigo-300 text-[11.5px] font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 ui-press"
                >
                  {verifyingQId === currentQ.id ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Verifying...
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {currentQ.keyVerification
                        ? 'Double-Check Again'
                        : 'Double-Check Key'}
                    </>
                  )}
                </button>

                {(currentQ.type === 'MCQ' || currentQ.type === 'MSQ') &&
                  currentQ.options &&
                  currentQ.options.length >= 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setDistractorTarget({
                          questionId: currentQ.id,
                          questionText: currentQ.question,
                          questionType: currentQ.type,
                          options: currentQ.options,
                          correctAnswer: currentQ.correctAnswer,
                          subject: currentQ.subject,
                        })
                      }
                      title="See the trap behind each wrong choice"
                      className="h-8 px-3 rounded-xl glass-inset text-[#0E0E12] dark:text-[#F5F5F7] hover:text-[#2563EB] dark:hover:text-[#2997FF] text-[11.5px] font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ui-press"
                    >
                      <GitCompareArrows className="w-3.5 h-3.5" />
                      Why Options Fail
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => onAskApnaNil(currentQ, userAns, qIdx)}
                  className="h-8 px-3 rounded-xl bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[11.5px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap ui-press"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Ask AI
                </button>

                {hasCodeSnippet(currentQ.question) && (
                  <button
                    type="button"
                    onClick={() =>
                      setTraceTarget({
                        id: currentQ.id,
                        codeText: currentQ.question,
                        questionText: currentQ.question,
                        subject: currentQ.subject,
                        label: `Q${qIdx + 1} · ${currentQ.subject}`,
                      })
                    }
                    className="h-8 px-3 rounded-xl bg-sky-500/12 dark:bg-[#2997FF]/18 hover:bg-[#2563EB] hover:text-white text-[#2563EB] dark:text-[#2997FF] text-[11.5px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ui-press"
                  >
                    <Terminal className="w-3.5 h-3.5" />
                    Trace Code
                  </button>
                )}
              </div>

              {currentQ.keyVerification && (
                <button
                  type="button"
                  onClick={() =>
                    setExpandedDerivationQId((prev) =>
                      prev === currentQ.id ? null : currentQ.id
                    )
                  }
                  className="text-[11.5px] font-bold text-[#3A42F8] dark:text-indigo-300 inline-flex items-center gap-1"
                >
                    {expandedDerivationQId === currentQ.id
                      ? 'Hide Deep Derivation'
                      : 'Show Deep Derivation'}
                    {expandedDerivationQId === currentQ.id ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>

              {verifyError && (
                <div className="rounded-[16px] bg-[#FCECF4] border border-[#EA36A5]/25 px-3.5 py-2.5 text-[12px] font-semibold text-[#9F1764]">
                  {verifyError}
                </div>
              )}

              {currentQ.keyVerification && (
                <div
                  className={`rounded-[18px] border p-3.5 space-y-2.5 min-w-0 ${
                    currentQ.keyVerification.status === 'confirmed'
                      ? 'bg-emerald-500/12 dark:bg-emerald-500/15 border-emerald-500/25'
                      : 'bg-amber-500/12 dark:bg-amber-500/15 border-amber-500/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span
                      className={`text-[12px] font-extrabold inline-flex items-center gap-1.5 ${
                        currentQ.keyVerification.status === 'confirmed'
                          ? 'text-[#177A48] dark:text-emerald-300'
                          : 'text-[#92400E] dark:text-amber-300'
                      }`}
                    >
                      {currentQ.keyVerification.status === 'confirmed' ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          Deep-Verified ✓ · Matches Key
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          Key Discrepancy Caught in Deep Mode
                        </>
                      )}
                    </span>

                    <span className="px-2 py-0.5 rounded-full glass-pill text-[10.5px] font-bold text-[#0E0E12] dark:text-[#F5F5F7]">
                      Confidence: {currentQ.keyVerification.confidence}
                    </span>
                  </div>

                  {currentQ.keyVerification.status === 'corrected' && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-[14px] glass-inset p-2.5 min-w-0">
                          <p className="text-[10.5px] font-semibold text-[#84889C] dark:text-[#A1A1A6]">
                            Original Key
                          </p>
                          <p className="text-[13px] font-extrabold text-[#9F1764] dark:text-rose-300 mt-0.5 tabular-nums truncate">
                            {normalizeAnswerText(
                              currentQ.keyVerification.originalAnswer
                            )}
                          </p>
                        </div>
                        <div className="rounded-[14px] glass-inset p-2.5 min-w-0">
                          <p className="text-[10.5px] font-semibold text-[#177A48] dark:text-emerald-300">
                            Blind Deep-Verified Key
                          </p>
                          <p className="text-[13px] font-extrabold text-[#177A48] dark:text-emerald-300 mt-0.5 tabular-nums truncate">
                            {normalizeAnswerText(
                              currentQ.keyVerification.verifiedAnswer
                            )}
                          </p>
                        </div>
                      </div>

                      {!currentQ.keyVerification.keyApplied ? (
                        <button
                          type="button"
                          onClick={handleApplyVerifiedKey}
                          className="w-full sm:w-auto h-9 px-4 rounded-xl bg-[#0B0B0F] text-white text-[12px] font-bold inline-flex items-center justify-center gap-1.5"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Update Test Key &amp; Recalculate Score
                        </button>
                      ) : (
                        <p className="text-[11.5px] font-bold text-[#177A48] inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Test Key Updated &amp; Score Recalculated ✓
                        </p>
                      )}
                    </div>
                  )}

                  {expandedDerivationQId === currentQ.id && (
                    <div className="pt-2 border-t border-black/[0.08] dark:border-white/[0.1] overflow-x-auto max-w-full">
                      <MathMarkdown
                        content={currentQ.keyVerification.verifiedExplanation}
                        className="text-[12.5px]"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Mode 4: Instant NAT Unit / Rounding Slip Diagnostic */}
            {currentQ.type === 'NAT' && !keyPending && attempted && (
              (() => {
                const diag = diagnoseNatAnswer(currentQ, userAns);
                const pillStyle =
                  diag.status === 'exact'
                    ? 'bg-[#E7F8EE] border-[#177A48]/25 text-[#177A48]'
                    : diag.status === 'slip'
                      ? 'bg-[#FEF3C7] border-[#D97706]/30 text-[#92400E]'
                      : 'bg-[#FCECF4] border-[#EA36A5]/25 text-[#9F1764]';
                return (
                  <div className={`rounded-[16px] border p-3 space-y-1 ${pillStyle}`}>
                    <p className="text-[12px] font-extrabold">{diag.title}</p>
                    <MathContent content={diag.detail} className="text-[12.5px]" />
                  </div>
                );
              })()
            )}

            <div className="rounded-[16px] bg-[#F4F5FA] p-3.5">
              <MathMarkdown
                content={currentQ.question}
                isHtml={currentQ.source === 'VERIFIED_PYQ' ? true : undefined}
                className="text-[13px]"
              />
            </div>

            {/* Mode 2: Counterexample Proof Breakdown */}
            {(currentQ.normalInputsPass ||
              currentQ.counterexampleTrace ||
              currentQ.msqImmunityRule) && (
              <div className="rounded-[16px] glass-inset p-3.5 space-y-2">
                {currentQ.normalInputsPass && (
                  <div>
                    <p className="text-[11px] font-bold text-[#84889C]">
                      Why Normal Inputs Pass
                    </p>
                    <MathContent
                      content={currentQ.normalInputsPass}
                      className="text-[12.5px]"
                    />
                  </div>
                )}
                {currentQ.counterexampleTrace && (
                  <div>
                    <p className="text-[11px] font-bold text-[#9F1764]">
                      Exact Counterexample Trace
                    </p>
                    <MathContent
                      content={currentQ.counterexampleTrace}
                      className="text-[12.5px]"
                    />
                  </div>
                )}
                {currentQ.msqImmunityRule && (
                  <div>
                    <p className="text-[11px] font-bold text-[#3A42F8]">
                      MSQ-Immunity Rule
                    </p>
                    <MathContent
                      content={currentQ.msqImmunityRule}
                      className="text-[12.5px]"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Mode 5: Step-Lock Checkpoints Trace Summary */}
            {currentQ.checkpoints && currentQ.checkpoints.length > 0 && (
              <div className="space-y-2">
                {currentQ.codeOrScenario && (
                  <pre className="w-full max-w-full bg-[#F4F5FA] border border-black/[0.05] rounded-2xl p-3 overflow-x-auto whitespace-pre text-[11.5px] font-mono text-[#0E0E12]">
                    {currentQ.codeOrScenario}
                  </pre>
                )}
                <div className="space-y-1.5">
                  {currentQ.checkpoints.map((cp) => (
                    <div
                      key={cp.stepNumber}
                      className="rounded-[14px] bg-blue-500/10 dark:bg-[#2997FF]/14 border border-blue-500/15 dark:border-[#2997FF]/25 p-3 space-y-0.5 text-[12px]"
                    >
                      <p className="font-bold text-[#2648B8]">
                        Checkpoint {cp.stepNumber}: {cp.expectedAnswer}
                      </p>
                      <MathContent
                        content={cp.stateSummaryAfterStep || cp.catchBugMessage}
                        className="text-[12px]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {currentQ.mermaidCode && <MermaidDiagram code={currentQ.mermaidCode} />}

            <div>
              <p className="text-[12.5px] font-bold text-[#0E0E12] mb-1">
                Complete Step-by-Step KaTeX Derivation
              </p>
              <MathMarkdown content={currentQ.explanation} className="text-[13.5px]" />
            </div>
          </div>

          {/* 2. Why Every Wrong Option Fails (Explicit Breakdown) */}
          <div className="swiss-card p-5 space-y-3">
            <h3 className="text-[14.5px] font-bold text-[#0E0E12] dark:text-[#F4F5FA]">
              Why Options Fail
            </h3>

            {typeof currentQ.wrongOptionReasons === 'object' &&
            currentQ.wrongOptionReasons !== null ? (
              <div className="space-y-2">
                {(currentQ.options || ['A', 'B', 'C', 'D']).map((optText, idx) => {
                  const letter = optionIndexToLetter(idx);
                  const isOfficial = isOptionOfficial(currentQ, letter);
                  const userPickedWrong = isOptionSelectedByUser(letter) && !isOfficial;
                  const reasonMap = currentQ.wrongOptionReasons as Record<string, string>;
                  const reason =
                    reasonMap[letter] ||
                    (isOfficial
                      ? 'Matches the official mathematical derivation.'
                      : 'Violates key problem preconditions or boundary limits.');

                  return (
                    <div
                      key={letter}
                      className={`rounded-[16px] p-3 border ${
                        isOfficial
                          ? 'bg-emerald-500/12 dark:bg-emerald-500/15 border-emerald-500/25'
                          : userPickedWrong
                            ? 'bg-rose-500/12 dark:bg-rose-500/15 border-rose-500/30'
                            : 'glass-inset'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[12px] font-extrabold text-[#0E0E12]">
                          Option {letter}
                        </span>
                        {isOfficial ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#177A48] text-white text-[10px] font-bold">
                            Official Key
                          </span>
                        ) : userPickedWrong ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#EA36A5] text-white text-[10px] font-bold">
                            Your Choice (Trap)
                          </span>
                        ) : (
                          <span className="text-[10.5px] font-semibold text-[#84889C]">
                            Distractor
                          </span>
                        )}
                      </div>
                      {currentQ.options && (
                        <div className="text-[12px] text-[#2B2D38] mb-1 opacity-80">
                          <MathMarkdown
                            content={optText}
                            isHtml={
                              currentQ.source === 'VERIFIED_PYQ' ? true : undefined
                            }
                            className="text-[12px]"
                          />
                        </div>
                      )}
                      <MathMarkdown content={reason} className="text-[12.5px]" />
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-[16px] bg-[#FCECF4]/75 p-3.5">
                <MathMarkdown
                  content={String(currentQ.wrongOptionReasons || '')}
                  className="text-[13px]"
                />
              </div>
            )}
          </div>

          {/* 3. GATE Trap Alert Card (Blue-to-Pink Hero Accent) */}
          <div className="hero-gradient rounded-[24px] p-4.5 p-5 text-white shadow-soft space-y-1.5">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-white" />
              <span className="text-[13.5px] font-bold">GATE Trap Alert</span>
            </div>
            <MathMarkdown
              content={currentQ.gateTrap}
              inverse
              className="text-[13px]"
            />
          </div>

          {/* 4. Exam Tip & Shortcut Formula Tile + Mistake Tagging */}
          <div className="swiss-card p-5 space-y-3">
            <div className="rounded-[18px] bg-[#EBF4FF] p-3.5 space-y-1">
              <p className="text-[12px] font-bold text-[#3A42F8] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                Exam Tip &amp; Shortcut Formula (Safe vs Dangerous Bounds)
              </p>
              <MathMarkdown
                content={currentQ.shortcutFormula}
                className="text-[13px]"
              />
            </div>

            {!correct && (
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                <span className="text-[11.5px] font-semibold text-[#84889C] mr-1">
                  Diagnose Error:
                </span>
                {MISTAKE_TYPES.map((cat) => {
                  const selected = attempt.mistakeTags?.[currentQ.id] === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => onTagMistake(currentQ.id, cat)}
                      className={`h-7 px-3 rounded-full text-[11px] font-bold border ${
                        selected
                          ? 'bg-[#0B0B0F] text-white border-[#0B0B0F]'
                          : 'bg-[#F4F5FA] text-[#2B2D38] border-transparent'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  onBookmarkQuestion({ ...currentQ, bookmarked: true });
                  showToast('Saved to Vault Bank', 'success');
                }}
                className="h-9 px-3.5 rounded-full bg-[#F4F5FA] text-[#0E0E12] text-[12px] font-semibold flex items-center gap-1.5 ui-press"
              >
                <Bookmark className="w-3.5 h-3.5 text-[#3A42F8]" />
                Save to Question Bank
              </button>

              <div className="flex items-center gap-2 flex-wrap">
                {currentQ.gateOverflowLink && (
                  <a
                    href={currentQ.gateOverflowLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-3.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[12px] font-bold flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    GateOverflow Discussion ↗
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => onAskApnaNil(currentQ, userAns, qIdx)}
                  className="h-9 px-4 rounded-full bg-[#0B0B0F] text-white text-[12px] font-semibold flex items-center gap-1.5"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Ask ApnaNil About This Q
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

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
