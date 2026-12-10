'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Copy,
  Check,
  MessageSquare,
  CalendarClock,
  BookMarked,
  Play,
} from 'lucide-react';
import { ScheduledTask } from '@/types';
import { MathContent } from './MathContent';
import { useToast } from '@/context/ToastContext';

interface ScheduledTaskReaderSheetProps {
  task: ScheduledTask | null;
  onClose: () => void;
  onAskInAi: (prompt: string) => void;
  onOpenTest?: (testId: string) => void;
  onOpenVaultNotes?: () => void;
}

export const ScheduledTaskReaderSheet: React.FC<
  ScheduledTaskReaderSheetProps
> = ({ task, onClose, onAskInAi, onOpenTest, onOpenVaultNotes }) => {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!task?.resultContent) return;
    try {
      await navigator.clipboard.writeText(task.resultContent);
      setCopied(true);
      showToast('Copied revision notes', 'success');
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      showToast('Could not copy notes automatically', 'error');
    }
  };

  return (
    <AnimatePresence>
      {task && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/35 dark:bg-black/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[520px] glass-sheet rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-floating max-h-[88dvh] flex flex-col gap-3"
          >
            <div className="shrink-0 flex items-start justify-between gap-2 pb-2 border-b border-black/[0.05] dark:border-white/[0.08]">
              <div className="min-w-0 flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-full bg-emerald-500/12 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <CalendarClock className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-[16px] font-extrabold text-[#0E0E12] dark:text-[#F5F5F7] truncate">
                    {task.title}
                  </h3>
                  <p className="text-[11.5px] text-[#4E5468] dark:text-[#A1A1A6] truncate">
                    {task.subject} · {task.topic}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close scheduled task reader"
                className="w-8 h-8 rounded-full glass-pill text-[#0E0E12] dark:text-[#F5F5F7] flex items-center justify-center shrink-0 ui-press"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 space-y-3">
              {task.resultTestId && onOpenTest ? (
                <div className="rounded-[20px] glass-inset p-4 space-y-3 text-center">
                  <p className="text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]">
                    Your scheduled practice test is ready to start!
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const tid = task.resultTestId!;
                      onClose();
                      onOpenTest(tid);
                    }}
                    className="h-10 px-5 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[13px] font-bold inline-flex items-center gap-1.5 ui-press"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Open Ready Test
                  </button>
                </div>
              ) : (
                <div className="rounded-[20px] glass-inset p-4 min-w-0">
                  <MathContent
                    content={
                      task.resultContent ||
                      task.instructions ||
                      'Scheduled task completed.'
                    }
                  />
                </div>
              )}
            </div>

            <div className="shrink-0 flex flex-wrap items-center gap-2 pt-2 border-t border-black/[0.05] dark:border-white/[0.08]">
              {task.resultContent && (
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="h-9 px-3 rounded-full glass-pill text-[12px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] inline-flex items-center gap-1.5 ui-press"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </>
                  )}
                </button>
              )}

              {task.vaultItemId && onOpenVaultNotes && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenVaultNotes();
                  }}
                  className="h-9 px-3 rounded-full glass-pill text-[12px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] inline-flex items-center gap-1.5 ui-press"
                >
                  <BookMarked className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#2997FF]" />
                  Saved in Vault
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const snippet = (task.resultContent || task.instructions || '').slice(
                    0,
                    900
                  );
                  onClose();
                  onAskInAi(
                    `Review my scheduled "${task.title}" (${task.subject}) and quiz me on 2 tricky GATE points from it:\n\n${snippet}`
                  );
                }}
                className="ml-auto h-9 px-3.5 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[12px] font-bold inline-flex items-center gap-1.5 ui-press"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Ask AI Chat
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
