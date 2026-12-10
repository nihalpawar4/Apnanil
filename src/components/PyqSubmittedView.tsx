'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Loader2, ArrowLeft, ClipboardCheck } from 'lucide-react';
import { TestAttempt } from '@/types';

interface PyqSubmittedViewProps {
  attempt: TestAttempt;
  onGoBack: () => void;
  onOpenReviewSection: () => void;
}

export const PyqSubmittedView: React.FC<PyqSubmittedViewProps> = ({
  attempt,
  onGoBack,
  onOpenReviewSection,
}) => {
  const total = attempt.totalToEvaluate ?? attempt.totalQuestions;
  const evaluated = attempt.evaluatedCount ?? 0;
  const isCompleted = attempt.evaluationStatus === 'completed' || evaluated >= total;
  const pct = total > 0 ? Math.min(100, Math.round((evaluated / total) * 100)) : 100;

  return (
    <div className="min-h-dvh app-bg flex items-center justify-center px-4 py-8 max-w-full overflow-x-hidden">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-[410px] glass-card p-6 space-y-5 text-center"
      >
        <div
          className={`w-14 h-14 mx-auto rounded-full flex items-center justify-center ${
            isCompleted
              ? 'bg-[#E7F8EE] dark:bg-emerald-500/15 text-[#177A48] dark:text-emerald-300'
              : 'bg-[#2563EB]/12 dark:bg-[#2997FF]/18 text-[#2563EB] dark:text-[#2997FF]'
          }`}
        >
          {isCompleted ? (
            <CheckCircle2 className="w-7 h-7" />
          ) : (
            <Loader2 className="w-7 h-7 animate-spin" />
          )}
        </div>

        <div className="space-y-1.5">
          <h1 className="text-[20px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F5F5F7]">
            {isCompleted
              ? 'Result Ready!'
              : 'Test Submitted — Checking Your Result'}
          </h1>
          <p className="text-[13px] leading-relaxed text-[#2B2D38] dark:text-[#A1A1A6]">
            {isCompleted
              ? `Your GATE score is ready (${attempt.score} / ${attempt.maxScore} Marks • ${attempt.accuracy}% Accuracy).`
              : 'Your result is being checked in the background. You can continue studying and check the Review section in a moment.'}
          </p>
        </div>

        <div className="rounded-[20px] glass-inset p-4 space-y-2.5 text-left">
          <div className="flex items-center justify-between text-[12px] font-bold">
            <span className="text-[#0E0E12] dark:text-[#F5F5F7] truncate pr-2">{attempt.title}</span>
            <span
              className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] tabular-nums ${
                isCompleted
                  ? 'bg-[#E7F8EE] dark:bg-emerald-500/15 text-[#177A48] dark:text-emerald-300'
                  : 'bg-[#2563EB]/12 dark:bg-[#2997FF]/18 text-[#2563EB] dark:text-[#2997FF]'
              }`}
            >
              {isCompleted
                ? `${evaluated} / ${total} Checked`
                : `Checking answers... ${evaluated} / ${total}`}
            </span>
          </div>

          <div className="w-full h-2 rounded-full bg-black/[0.06] dark:bg-white/[0.1] overflow-hidden">
            <div
              className="h-full rounded-full hero-gradient transition-[width] duration-300 ease-out"
              style={{ width: `${Math.max(8, pct)}%` }}
            />
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={onGoBack}
            className="w-full h-11 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[13.5px] font-semibold flex items-center justify-center gap-2 ui-press"
          >
            <ArrowLeft className="w-4 h-4" />
            Go Back
          </button>

          <button
            type="button"
            onClick={onOpenReviewSection}
            className="w-full h-11 rounded-full glass-pill text-[#2563EB] dark:text-[#2997FF] text-[13.5px] font-bold flex items-center justify-center gap-2 ui-press"
          >
            <ClipboardCheck className="w-4 h-4" />
            {isCompleted ? 'View Full Result & Review' : 'Open Review Section'}
          </button>
        </div>
      </motion.div>
    </div>
  );
};
