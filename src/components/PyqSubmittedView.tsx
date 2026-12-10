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
        className="w-full max-w-[410px] swiss-card p-6 space-y-5 text-center"
      >
        <div
          className={`w-14 h-14 mx-auto rounded-full flex items-center justify-center ${
            isCompleted
              ? 'bg-[#E7F8EE] text-[#177A48]'
              : 'bg-[#ECECFD] text-[#3A42F8]'
          }`}
        >
          {isCompleted ? (
            <CheckCircle2 className="w-7 h-7" />
          ) : (
            <Loader2 className="w-7 h-7 animate-spin" />
          )}
        </div>

        <div className="space-y-1.5">
          <h1 className="text-[20px] font-extrabold tracking-tight text-[#0E0E12]">
            {isCompleted
              ? 'Result Ready!'
              : 'Test Submitted — Checking Your Result'}
          </h1>
          <p className="text-[13px] leading-relaxed text-[#2B2D38]">
            {isCompleted
              ? `Your GATE score is ready (${attempt.score} / ${attempt.maxScore} Marks • ${attempt.accuracy}% Accuracy).`
              : 'Your result is being checked in the background. You can continue studying and check the Review section in a moment.'}
          </p>
        </div>

        <div className="rounded-[20px] bg-[#FAF9FE] border border-black/[0.04] p-4 space-y-2.5 text-left">
          <div className="flex items-center justify-between text-[12px] font-bold">
            <span className="text-[#0E0E12] truncate pr-2">{attempt.title}</span>
            <span
              className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] tabular-nums ${
                isCompleted
                  ? 'bg-[#E7F8EE] text-[#177A48]'
                  : 'bg-[#EBF4FF] text-[#2648B8]'
              }`}
            >
              {isCompleted
                ? `${evaluated} / ${total} Checked`
                : `Checking answers... ${evaluated} / ${total}`}
            </span>
          </div>

          <div className="w-full h-2 rounded-full bg-[#ECECFD] dark:bg-white/[0.08] overflow-hidden">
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
            className="w-full h-11 rounded-full bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[13.5px] font-semibold flex items-center justify-center gap-2 ui-press"
          >
            <ArrowLeft className="w-4 h-4" />
            Go Back
          </button>

          <button
            type="button"
            onClick={onOpenReviewSection}
            className="w-full h-11 rounded-full bg-[#ECECFD] dark:bg-indigo-500/20 text-[#3A42F8] dark:text-indigo-300 text-[13.5px] font-bold flex items-center justify-center gap-2 ui-press"
          >
            <ClipboardCheck className="w-4 h-4" />
            {isCompleted ? 'View Full Result & Review' : 'Open Review Section'}
          </button>
        </div>
      </motion.div>
    </div>
  );
};
