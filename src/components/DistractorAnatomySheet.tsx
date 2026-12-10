'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Loader2,
  RefreshCw,
  AlertTriangle,
  Zap,
  GitCompareArrows,
} from 'lucide-react';
import { DistractorAnatomyResult, QuestionType } from '@/types';
import { fetchWithFirebaseAuth } from '@/lib/authHeaders';
import { loadDistractorCache, saveDistractorAnatomy } from '@/lib/storageService';
import { useActivityTracker } from '@/context/ActivityTrackerContext';
import { MathContent } from './MathContent';

export interface DistractorTargetQuestion {
  questionId: string;
  questionText: string;
  questionType: QuestionType;
  options?: string[];
  correctAnswer?: string | string[];
  subject: string;
}

interface DistractorAnatomySheetProps {
  target: DistractorTargetQuestion | null;
  uid?: string;
  onClose: () => void;
}

export const DistractorAnatomySheet: React.FC<DistractorAnatomySheetProps> = ({
  target,
  uid,
  onClose,
}) => {
  const [anatomy, setAnatomy] = useState<DistractorAnatomyResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const {
    startActivity,
    completeActivity,
    failActivity,
    dismissActivity,
  } = useActivityTracker();

  const runAnalysis = async (
    q: DistractorTargetQuestion,
    forceRegenerate = false
  ) => {
    const seq = ++reqSeqRef.current;
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMsg(null);
    setLoading(true);
    let actId: string | null = null;

    try {
      if (!forceRegenerate) {
        const cache = await loadDistractorCache(uid);
        if (seq !== reqSeqRef.current) return;
        const hit = cache[q.questionId];
        if (hit && Array.isArray(hit.distractors) && hit.distractors.length > 0) {
          setAnatomy(hit);
          setLoading(false);
          return;
        }
      }

      actId = startActivity({
        kind: 'why_fail',
        title: `Analyzing ${q.subject} options...`,
      });

      const res = await fetchWithFirebaseAuth('/api/ai/distractor-anatomy', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          questionId: q.questionId,
          questionText: q.questionText,
          questionType: q.questionType,
          options: q.options || [],
          correctAnswer: q.correctAnswer,
          subject: q.subject,
        }),
      });
      const data = (await res.json()) as {
        anatomy?: DistractorAnatomyResult;
        error?: string;
      };
      if (seq !== reqSeqRef.current) {
        if (actId) dismissActivity(actId);
        return;
      }

      if (!res.ok || !data.anatomy) {
        const msg = data.error || `HTTP ${res.status}: Failed to analyze wrong options.`;
        setErrorMsg(msg);
        if (actId) {
          failActivity(actId, msg, {
            onRetry: () => void runAnalysis(q, true),
          });
        }
        return;
      }

      setAnatomy(data.anatomy);
      await saveDistractorAnatomy(data.anatomy, uid);
      if (actId) {
        completeActivity(actId, {
          title: 'Why Options Fail Ready ✓',
        });
      }
    } catch (err) {
      if (seq !== reqSeqRef.current || controller.signal.aborted) {
        if (actId) dismissActivity(actId);
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to reach Distractor Anatomy analyzer.';
      setErrorMsg(msg);
      if (actId) {
        failActivity(actId, msg, {
          onRetry: () => void runAnalysis(q, true),
        });
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  useEffect(() => {
    if (!target) {
      setAnatomy(null);
      setErrorMsg(null);
      setLoading(false);
      return;
    }
    setAnatomy(null);
    void runAnalysis(target, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.questionId, uid]);

  const handleClose = () => {
    reqSeqRef.current++;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    onClose();
  };

  return (
    <AnimatePresence>
      {target && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={handleClose}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] bg-white dark:bg-[#12121A] border border-black/[0.06] dark:border-white/[0.08] rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-floating space-y-3.5 max-h-[85dvh] overflow-y-auto ui-sheet-panel"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <GitCompareArrows className="w-4 h-4 text-[#3A42F8] dark:text-indigo-400 shrink-0" />
                  <h3 className="text-[17px] font-extrabold text-[#0E0E12] dark:text-[#F4F5FA] truncate">
                    Why Options Fail
                  </h3>
                </div>
                <p className="text-[11.5px] text-[#84889C] dark:text-[#A1A6BE] truncate mt-0.5">
                  {target.subject} · See the trap behind each wrong choice
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {anatomy && !loading && (
                  <button
                    type="button"
                    onClick={() => void runAnalysis(target, true)}
                    title="Re-analyze distractors"
                    aria-label="Re-analyze distractors"
                    className="w-8 h-8 rounded-full bg-[#F4F5FA] dark:bg-white/[0.08] hover:bg-[#ECECFD] dark:hover:bg-white/[0.14] text-[#3A42F8] dark:text-indigo-300 flex items-center justify-center ui-press"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Close"
                  className="w-8 h-8 rounded-full bg-[#F4F5FA] dark:bg-white/[0.08] flex items-center justify-center text-[#0E0E12] dark:text-[#F4F5FA] ui-press"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {loading && !anatomy && (
              <div className="rounded-[20px] bg-[#F4F5FA] dark:bg-[#1A1A26] p-5 space-y-3">
                <div className="flex items-center gap-2.5">
                  <Loader2 className="w-5 h-5 animate-spin text-[#3A42F8] dark:text-indigo-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[13px] font-bold text-[#0E0E12] dark:text-[#F4F5FA] truncate">
                      Breaking down every wrong option...
                    </p>
                    <p className="text-[11px] text-[#84889C] dark:text-[#A1A6BE]">
                      Finding exact traps &amp; when each option would be true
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

            {errorMsg && !loading && (
              <div className="rounded-[20px] bg-[#FCECF4] dark:bg-rose-500/15 border border-[#EA36A5]/25 dark:border-rose-400/25 p-4 space-y-2.5">
                <div className="flex items-start gap-2 text-[#9F1764] dark:text-rose-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="text-[12px] font-semibold break-words">{errorMsg}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void runAnalysis(target, true)}
                  className="h-8 px-3.5 rounded-xl bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[11.5px] font-bold inline-flex items-center gap-1.5 ui-press"
                >
                  <RefreshCw className="w-3 h-3" />
                  Retry
                </button>
              </div>
            )}

            {anatomy && (
              <div className="space-y-3 min-w-0">
                <div className="rounded-[18px] bg-[#ECECFD]/75 dark:bg-indigo-500/15 border border-[#3A42F8]/15 dark:border-indigo-400/20 p-3.5 space-y-1">
                  <p className="text-[11px] font-extrabold text-[#3A42F8] dark:text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5" />
                    15-Sec Elimination Cue
                  </p>
                  <MathContent
                    content={anatomy.instantEliminationCue}
                    className="text-[12.5px] font-medium text-[#0E0E12] dark:text-[#F4F5FA]"
                  />
                </div>

                <div className="space-y-2.5">
                  {anatomy.distractors.map((d) => {
                    const optIdx = d.optionLabel.charCodeAt(0) - 65;
                    const rawOption = target.options?.[optIdx];
                    return (
                      <div
                        key={d.optionLabel}
                        className="rounded-[20px] bg-[#F7F8FC] dark:bg-[#1A1A26] border border-black/[0.05] dark:border-white/[0.08] p-3.5 space-y-2 min-w-0"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <span className="w-6 h-6 rounded-full bg-white dark:bg-[#12121A] border border-black/[0.08] dark:border-white/[0.12] text-[11.5px] font-extrabold text-[#0E0E12] dark:text-[#F4F5FA] flex items-center justify-center shrink-0">
                            {d.optionLabel}
                          </span>
                          {rawOption ? (
                            <div className="flex-1 min-w-0 opacity-85">
                              <MathContent
                                content={rawOption}
                                isHtml={/<[a-z][\s\S]*>/i.test(rawOption) ? true : undefined}
                                className="text-[12px]"
                              />
                            </div>
                          ) : (
                            <span className="text-[12px] font-bold text-[#0E0E12] pt-0.5">
                              Option {d.optionLabel}
                            </span>
                          )}
                        </div>

                        <div className="space-y-1.5 text-[12px]">
                          <div>
                            <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#9F1764] block">
                              Trap
                            </span>
                            <MathContent
                              content={d.examinerTrap}
                              className="text-[12.5px] text-[#0E0E12]"
                            />
                          </div>

                          <div>
                            <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#62667A] block">
                              Why Wrong Here
                            </span>
                            <MathContent
                              content={d.whyItFailsHere}
                              className="text-[12.5px] text-[#2B2D38]"
                            />
                          </div>

                          <div className="rounded-[14px] bg-[#EBF4FF] dark:bg-sky-500/15 border border-[#3A42F8]/15 dark:border-sky-400/20 p-2.5">
                            <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#2648B8] dark:text-sky-300 block">
                              True Only If...
                            </span>
                            <MathContent
                              content={d.whenItWouldBeTrue}
                              className="text-[12px] text-[#0E0E12] dark:text-[#F4F5FA]"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
