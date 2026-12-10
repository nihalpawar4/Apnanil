'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Terminal,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Loader2,
  AlertTriangle,
  Eye,
  Lightbulb,
  GitBranch,
  Cpu,
  Layers,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { fetchWithFirebaseAuth } from '@/lib/authHeaders';
import {
  CodeTraceResult,
  GateKillerTag,
  WhatIfResult,
  extractCleanCode,
  hashCodeTraceKey,
  loadCodeTraceCache,
  saveCodeTraceCache,
} from '@/lib/codeDetect';
import { useActivityTracker } from '@/context/ActivityTrackerContext';
import { MathContent } from './MathContent';

export interface TraceCodeTarget {
  id?: string;
  codeText: string;
  questionText?: string;
  subject?: string;
  label?: string;
}

interface TraceCodeSheetProps {
  target: TraceCodeTarget | null;
  uid?: string;
  onClose: () => void;
}

function getKillerTagStyle(tag: GateKillerTag): string {
  switch (tag) {
    case 'Output Flipped':
      return 'bg-[#FCECF4] text-[#9F1764] border-[#EA36A5]/25 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-400/25';
    case 'Off-by-One':
      return 'bg-[#FEF3C7] text-[#92400E] border-[#D97706]/30 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-400/25';
    case 'Infinite Loop / Recursion':
    case 'Undefined Behavior / Segfault':
      return 'bg-[#FCECF4] text-[#9F1764] border-[#EA36A5]/30 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-400/30';
    case 'Complexity Degraded':
      return 'bg-[#EBF4FF] text-[#2648B8] border-[#3A42F8]/20 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-400/25';
    case 'Same Output (Invariant)':
    default:
      return 'bg-[#E7F8EE] text-[#177A48] border-[#177A48]/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-400/25';
  }
}

export const TraceCodeSheet: React.FC<TraceCodeSheetProps> = ({
  target,
  uid,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'trace' | 'what_if' | 'xray'>(
    'trace'
  );
  const [trace, setTrace] = useState<CodeTraceResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Local 60fps stepper state
  const [stepIdx, setStepIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [testMeMode, setTestMeMode] = useState(false);
  const [revealedSteps, setRevealedSteps] = useState<Record<number, boolean>>({});
  const [hintOpen, setHintOpen] = useState(false);

  // What-If mutation lab state
  const [customTwist, setCustomTwist] = useState('');
  const [whatIfLoading, setWhatIfLoading] = useState(false);
  const [whatIfError, setWhatIfError] = useState<string | null>(null);
  const [whatIfResults, setWhatIfResults] = useState<
    Record<string, WhatIfResult>
  >({});
  const [selectedMutation, setSelectedMutation] = useState<string | null>(null);

  const traceSeqRef = useRef(0);
  const traceAbortRef = useRef<AbortController | null>(null);
  const whatIfSeqRef = useRef(0);
  const whatIfAbortRef = useRef<AbortController | null>(null);
  const activeLineRef = useRef<HTMLDivElement | null>(null);
  const {
    startActivity,
    completeActivity,
    failActivity,
    dismissActivity,
  } = useActivityTracker();

  const abortAllRequests = () => {
    traceSeqRef.current++;
    if (traceAbortRef.current) {
      traceAbortRef.current.abort();
      traceAbortRef.current = null;
    }
    whatIfSeqRef.current++;
    if (whatIfAbortRef.current) {
      whatIfAbortRef.current.abort();
      whatIfAbortRef.current = null;
    }
  };

  const runTrace = async (t: TraceCodeTarget, forceRegenerate = false) => {
    const seq = ++traceSeqRef.current;
    if (traceAbortRef.current) {
      traceAbortRef.current.abort();
    }
    const controller = new AbortController();
    traceAbortRef.current = controller;

    setLoading(true);
    setErrorMsg(null);
    setIsPlaying(false);

    const cacheKey = hashCodeTraceKey(t.codeText || t.questionText || '');
    let actId: string | null = null;

    try {
      if (!forceRegenerate) {
        const cached = await loadCodeTraceCache(uid, cacheKey);
        if (seq !== traceSeqRef.current || controller.signal.aborted) return;
        if (cached) {
          setTrace(cached);
          setStepIdx(0);
          setRevealedSteps({});
          setLoading(false);
          return;
        }
      }

      const cleanCode = extractCleanCode(t.codeText || t.questionText || '');
      actId = startActivity({
        kind: 'trace_code',
        title: 'Tracing code step-by-step...',
      });
      const res = await fetchWithFirebaseAuth('/api/ai/code-trace', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          action: 'trace',
          codeText: cleanCode,
          questionText: t.questionText || t.codeText,
          questionContext: t.questionText,
          subject: t.subject || 'Programming & Algorithms',
        }),
      });

      const data = (await res.json()) as {
        trace?: CodeTraceResult;
        error?: string;
      };
      if (seq !== traceSeqRef.current || controller.signal.aborted) {
        if (actId) dismissActivity(actId);
        return;
      }

      if (!res.ok || !data.trace) {
        const msg =
          data.error || `HTTP ${res.status}: Unable to trace this code snippet.`;
        setErrorMsg(msg);
        if (actId) {
          failActivity(actId, msg, {
            onRetry: () => void runTrace(t, true),
          });
        }
        return;
      }

      setTrace(data.trace);
      setStepIdx(0);
      setRevealedSteps({});
      await saveCodeTraceCache(uid, cacheKey, data.trace);
      if (actId) {
        completeActivity(actId, {
          title: 'Code Trace Ready ✓',
        });
      }
    } catch (err) {
      if (
        seq !== traceSeqRef.current ||
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        if (actId) dismissActivity(actId);
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'Unable to trace code right now.';
      setErrorMsg(msg);
      if (actId) {
        failActivity(actId, msg, {
          onRetry: () => void runTrace(t, true),
        });
      }
    } finally {
      if (seq === traceSeqRef.current) {
        setLoading(false);
      }
      if (traceAbortRef.current === controller) {
        traceAbortRef.current = null;
      }
    }
  };

  useEffect(() => {
    if (!target) {
      abortAllRequests();
      setTrace(null);
      setLoading(false);
      setErrorMsg(null);
      setIsPlaying(false);
      setStepIdx(0);
      setRevealedSteps({});
      setHintOpen(false);
      setWhatIfResults({});
      setSelectedMutation(null);
      setWhatIfError(null);
      setCustomTwist('');
      return;
    }

    setActiveTab('trace');
    setTrace(null);
    setStepIdx(0);
    setIsPlaying(false);
    setRevealedSteps({});
    setHintOpen(false);
    setWhatIfResults({});
    setSelectedMutation(null);
    setWhatIfError(null);
    void runTrace(target, false);

    return () => {
      abortAllRequests();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.id, target?.codeText, uid]);

  // Play / Pause local 60fps interval stepper
  useEffect(() => {
    if (!isPlaying || !trace || trace.steps.length <= 1) return;
    const total = trace.steps.length;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= total - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1300);
    return () => window.clearInterval(timer);
  }, [isPlaying, trace]);

  // Keep active code line gently scrolled into view
  useEffect(() => {
    if (activeLineRef.current && activeTab === 'trace') {
      activeLineRef.current.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      });
    }
  }, [stepIdx, activeTab, trace]);

  // Reset hint disclosure when changing steps
  useEffect(() => {
    setHintOpen(false);
  }, [stepIdx]);

  const handleRunWhatIf = async (promptText: string) => {
    const cleanPrompt = promptText.trim();
    if (!cleanPrompt || !trace || !target) return;

    setSelectedMutation(cleanPrompt);
    setWhatIfError(null);

    if (whatIfResults[cleanPrompt]) {
      return;
    }

    const seq = ++whatIfSeqRef.current;
    if (whatIfAbortRef.current) {
      whatIfAbortRef.current.abort();
    }
    const controller = new AbortController();
    whatIfAbortRef.current = controller;

    setWhatIfLoading(true);
    try {
      const res = await fetchWithFirebaseAuth('/api/ai/code-trace', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          action: 'what_if',
          codeLines: trace.codeLines,
          originalOutput: trace.finalOutput,
          mutationPrompt: cleanPrompt,
          questionContext: target.questionText,
        }),
      });

      const data = (await res.json()) as {
        whatIf?: WhatIfResult;
        error?: string;
      };
      if (seq !== whatIfSeqRef.current || controller.signal.aborted) return;

      if (!res.ok || !data.whatIf) {
        setWhatIfError(
          data.error || `HTTP ${res.status}: Failed to evaluate What-If mutation.`
        );
        return;
      }

      setWhatIfResults((prev) => ({
        ...prev,
        [cleanPrompt]: data.whatIf!,
      }));
    } catch (err) {
      if (
        seq !== whatIfSeqRef.current ||
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      setWhatIfError(
        err instanceof Error ? err.message : 'Unable to compute What-If delta.'
      );
    } finally {
      if (seq === whatIfSeqRef.current) {
        setWhatIfLoading(false);
      }
      if (whatIfAbortRef.current === controller) {
        whatIfAbortRef.current = null;
      }
    }
  };

  const handleClose = () => {
    abortAllRequests();
    onClose();
  };

  if (!target) return null;

  const activeStep = trace?.steps?.[stepIdx] || trace?.steps?.[0];
  const hasActivePredictCheck = Boolean(
    activeStep &&
      (activeStep.predictPrompt ||
        activeStep.variables.some((v) => v.changed) ||
        (activeStep.staticMemory?.some((v) => v.changed) ?? false))
  );
  const isStepHiddenByTestMe =
    testMeMode && hasActivePredictCheck && !revealedSteps[stepIdx];

  const activeWhatIf = selectedMutation
    ? whatIfResults[selectedMutation] || null
    : null;

  const fallbackCodeLines = extractCleanCode(target.codeText).split('\n');

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4 ui-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Trace Code Debugger"
        className="ui-sheet-panel w-full max-w-[500px] max-h-[90dvh] flex flex-col overflow-hidden bg-white dark:bg-[#12121A] rounded-t-[28px] md:rounded-[28px] border border-black/[0.06] dark:border-white/[0.08] shadow-2xl"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 pt-4 pb-3 border-b border-black/[0.05] dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#ECECFD] dark:bg-indigo-500/15 text-[#3A42F8] dark:text-indigo-300 flex items-center justify-center shrink-0">
              <Terminal className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-[16px] font-extrabold text-[#0E0E12] dark:text-[#F4F5FA] truncate">
                  Trace Code
                </h2>
                {trace && (
                  <span className="px-2 py-0.5 rounded-full bg-[#F4F5FA] dark:bg-white/[0.08] text-[10px] font-bold uppercase text-[#3A42F8] dark:text-indigo-300 shrink-0">
                    {trace.language}
                  </span>
                )}
              </div>
              <p className="text-[11.5px] text-[#84889C] dark:text-[#A1A6BE] truncate">
                {target.label || target.subject || 'Step-by-step execution & What-If lab'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {trace && !loading && (
              <button
                type="button"
                onClick={() => void runTrace(target, true)}
                title="Re-trace code in Deep Mode"
                aria-label="Re-trace code"
                className="w-8 h-8 rounded-full bg-[#F4F5FA] dark:bg-white/[0.08] hover:bg-[#ECECFD] dark:hover:bg-white/[0.14] text-[#3A42F8] dark:text-indigo-300 flex items-center justify-center ui-press"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close Trace Code"
              className="w-8 h-8 rounded-full bg-[#F4F5FA] dark:bg-white/[0.08] text-[#0E0E12] dark:text-[#F4F5FA] flex items-center justify-center ui-press"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 3-Tab Full-Width Segmented Control */}
        <div className="shrink-0 px-4 sm:px-5 pt-3 pb-2">
          <div className="bg-[#F4F5FA] dark:bg-[#1A1A26] p-1 rounded-2xl grid grid-cols-3 gap-1">
            {(
              [
                { id: 'trace', label: 'Trace' },
                { id: 'what_if', label: 'What-If' },
                { id: 'xray', label: 'X-Ray' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id !== 'trace') setIsPlaying(false);
                  }}
                  className={`h-8 rounded-xl text-[12px] font-bold transition-all ui-press ${
                    active
                      ? 'bg-[#0E0E12] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] shadow-sm'
                      : 'text-[#52566B] dark:text-[#A1A6BE]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Sheet Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-1 space-y-3">
          {loading && !trace && (
            <div className="space-y-3 pt-1">
              <div className="rounded-[20px] bg-[#F5F6FC] dark:bg-[#1A1A26] border border-black/[0.05] dark:border-white/[0.08] p-4 space-y-3">
                <div className="flex items-center gap-2.5">
                  <Loader2 className="w-4 h-4 animate-spin text-[#3A42F8] dark:text-indigo-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[13px] font-bold text-[#0E0E12] dark:text-[#F4F5FA] truncate">
                      Tracing code step-by-step in Deep Mode...
                    </p>
                    <p className="text-[11px] text-[#84889C] dark:text-[#A1A6BE]">
                      Verifying pointers, stack frames, stdout &amp; complexity
                    </p>
                  </div>
                </div>
                <div className="space-y-2 animate-pulse">
                  <div className="h-3.5 rounded-full bg-[#E8EAF4] dark:bg-white/[0.1] w-11/12" />
                  <div className="h-3.5 rounded-full bg-[#E8EAF4] dark:bg-white/[0.1] w-4/5" />
                  <div className="h-3.5 rounded-full bg-[#ECECFD] dark:bg-indigo-500/20 w-2/3" />
                </div>
              </div>

              {/* Clean fallback plain-text preview while tracing */}
              <div className="rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F5F6FC] dark:bg-[#161622] p-3 overflow-x-auto max-h-[26dvh] overflow-y-auto font-mono text-[12px] leading-relaxed text-[#2B2D38] dark:text-[#CBD0E3]">
                {fallbackCodeLines.map((line, i) => (
                  <div key={i} className="flex items-start gap-2.5 whitespace-pre">
                    <span className="w-6 text-right select-none text-[#84889C] dark:text-[#6E738D] shrink-0 tabular-nums">
                      {i + 1}
                    </span>
                    <code>{line || ' '}</code>
                  </div>
                ))}
              </div>
            </div>
          )}

          {errorMsg && !loading && (
            <div className="rounded-[20px] bg-[#FCECF4] dark:bg-rose-500/15 border border-[#EA36A5]/25 dark:border-rose-400/25 p-4 space-y-2.5">
              <div className="flex items-start gap-2 text-[#9F1764] dark:text-rose-300">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <p className="text-[12.5px] font-semibold break-words">
                  {errorMsg}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void runTrace(target, true)}
                className="h-9 px-3.5 rounded-xl bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[12px] font-bold inline-flex items-center gap-1.5 ui-press"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Trace
              </button>
            </div>
          )}

          {/* TAB 1: TRACE STEPPER */}
          {trace && activeStep && activeTab === 'trace' && (
            <div key="trace-tab" className="ui-tab-enter space-y-3">
              {/* Scrollable Literal Code Viewer (Never passed to MathContent) */}
              <div className="rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F5F6FC] dark:bg-[#161622] py-2 overflow-x-auto max-h-[28dvh] overflow-y-auto font-mono text-[12px] leading-[1.6]">
                {trace.codeLines.map((line, idx) => {
                  const lineNo = idx + 1;
                  const isActive = lineNo === activeStep.lineNumber;
                  return (
                    <div
                      key={lineNo}
                      ref={isActive ? activeLineRef : undefined}
                      className={`relative flex items-start gap-2.5 px-3 py-0.5 min-w-max transition-colors ${
                        isActive
                          ? 'bg-[#ECECFD] dark:bg-indigo-500/20 text-[#0E0E12] dark:text-[#F4F5FA] font-semibold'
                          : 'text-[#2B2D38] dark:text-[#CBD0E3]'
                      }`}
                    >
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-0 bottom-0 w-1 bg-[#3A42F8] dark:bg-indigo-400"
                        />
                      )}
                      <span
                        className={`w-6 text-right select-none shrink-0 tabular-nums ${
                          isActive
                            ? 'text-[#3A42F8] dark:text-indigo-300 font-bold'
                            : 'text-[#84889C] dark:text-[#6E738D]'
                        }`}
                      >
                        {lineNo}
                      </span>
                      <code className="whitespace-pre pr-2">{line || ' '}</code>
                    </div>
                  );
                })}
              </div>

              {/* Compact Step Controls Bar */}
              <div className="flex items-center justify-between gap-1.5 bg-[#FAF9FC] dark:bg-[#171722] border border-black/[0.05] dark:border-white/[0.08] rounded-2xl p-2 flex-wrap">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={stepIdx <= 0}
                    onClick={() => {
                      setIsPlaying(false);
                      setStepIdx((p) => Math.max(0, p - 1));
                    }}
                    aria-label="Previous step"
                    className="h-8 px-2.5 rounded-xl bg-white dark:bg-[#1E1E2E] border border-black/[0.06] dark:border-white/[0.1] text-[#0E0E12] dark:text-[#F4F5FA] text-[11.5px] font-bold inline-flex items-center gap-1 disabled:opacity-40 ui-press"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                  </button>

                  <button
                    type="button"
                    disabled={trace.steps.length <= 1}
                    onClick={() => {
                      if (!isPlaying && stepIdx >= trace.steps.length - 1) {
                        setStepIdx(0);
                      }
                      setIsPlaying((p) => !p);
                    }}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="h-8 px-2.5 rounded-xl bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[11.5px] font-bold inline-flex items-center gap-1 disabled:opacity-40 ui-press"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-3 h-3" />
                        Pause
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3 fill-current" />
                        Play
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={stepIdx >= trace.steps.length - 1}
                    onClick={() => {
                      setIsPlaying(false);
                      setStepIdx((p) =>
                        Math.min(trace.steps.length - 1, p + 1)
                      );
                    }}
                    aria-label="Next step"
                    className="h-8 px-2.5 rounded-xl bg-white dark:bg-[#1E1E2E] border border-black/[0.06] dark:border-white/[0.1] text-[#0E0E12] dark:text-[#F4F5FA] text-[11.5px] font-bold inline-flex items-center gap-1 disabled:opacity-40 ui-press"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <span className="text-[11px] font-extrabold text-[#52566B] dark:text-[#A1A6BE] tabular-nums whitespace-nowrap">
                    Step {stepIdx + 1} / {trace.steps.length}
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setTestMeMode((prev) => !prev);
                    }}
                    aria-pressed={testMeMode}
                    className={`h-8 px-2.5 rounded-xl text-[11px] font-bold border transition-colors ui-press ${
                      testMeMode
                        ? 'bg-[#ECECFD] dark:bg-indigo-500/20 text-[#3A42F8] dark:text-indigo-300 border-[#3A42F8]/30 dark:border-indigo-400/30'
                        : 'bg-white dark:bg-[#1E1E2E] text-[#52566B] dark:text-[#A1A6BE] border-black/[0.06] dark:border-white/[0.1]'
                    }`}
                  >
                    Test Me {testMeMode ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* Test Me Mental Check Gate */}
              {isStepHiddenByTestMe ? (
                <div className="rounded-[20px] bg-[#ECECFD]/70 dark:bg-indigo-500/15 border border-[#3A42F8]/20 dark:border-indigo-400/25 p-4 space-y-3">
                  <div className="space-y-1">
                    <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#3A42F8] dark:text-indigo-300 inline-flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      Predict Before Revealing (Line {activeStep.lineNumber})
                    </span>
                    <MathContent
                      content={
                        activeStep.predictPrompt?.question ||
                        `Predict the updated variable values or stdout after executing line ${activeStep.lineNumber}.`
                      }
                      className="text-[13px] font-semibold text-[#0E0E12] dark:text-[#F4F5FA]"
                    />
                  </div>

                  {hintOpen && activeStep.predictPrompt?.hint && (
                    <div className="rounded-xl bg-white/80 dark:bg-[#12121A]/80 border border-black/[0.05] dark:border-white/[0.08] px-3 py-2 text-[12px] text-[#2B2D38] dark:text-[#CBD0E3]">
                      <MathContent
                        content={activeStep.predictPrompt.hint}
                        className="text-[12px]"
                      />
                    </div>
                  )}

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedSteps((prev) => ({
                          ...prev,
                          [stepIdx]: true,
                        }))
                      }
                      className="h-9 px-4 rounded-xl bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[12px] font-bold inline-flex items-center gap-1.5 ui-press"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Reveal Step
                    </button>

                    {activeStep.predictPrompt?.hint && (
                      <button
                        type="button"
                        onClick={() => setHintOpen((h) => !h)}
                        className="h-9 px-3 rounded-xl bg-white dark:bg-[#1E1E2E] text-[#3A42F8] dark:text-indigo-300 text-[12px] font-semibold inline-flex items-center gap-1 ui-press"
                      >
                        <Lightbulb className="w-3.5 h-3.5" />
                        {hintOpen ? 'Hide Hint' : 'Hint'}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {/* Variables Strip */}
                  {activeStep.variables.length > 0 && (
                    <div className="rounded-[18px] bg-[#FAF9FC] dark:bg-[#171722] border border-black/[0.05] dark:border-white/[0.08] p-3 space-y-2">
                      <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#84889C] dark:text-[#A1A6BE]">
                        Variables
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {activeStep.variables.map((v, i) => (
                          <div
                            key={`${v.name}-${i}`}
                            className={`px-2.5 py-1.5 rounded-xl border text-[12px] font-mono inline-flex items-center gap-1.5 transition-colors ${
                              v.changed
                                ? 'bg-[#ECECFD]/80 dark:bg-indigo-500/20 border-[#3A42F8]/35 dark:border-indigo-400/35 text-[#0E0E12] dark:text-[#F4F5FA] font-bold'
                                : 'bg-white dark:bg-[#12121A] border-black/[0.05] dark:border-white/[0.08] text-[#2B2D38] dark:text-[#CBD0E3]'
                            }`}
                          >
                            <span>{v.name} =</span>
                            {v.changed &&
                            v.prevValue &&
                            v.prevValue !== v.value ? (
                              <span className="text-[#3A42F8] dark:text-indigo-300">
                                {v.prevValue} → {v.value}
                              </span>
                            ) : (
                              <span>{v.value}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Static / Global Memory Strip (shown only when present) */}
                  {activeStep.staticMemory &&
                    activeStep.staticMemory.length > 0 && (
                      <div className="rounded-[18px] bg-[#FCECF4]/60 dark:bg-rose-500/10 border border-[#EA36A5]/20 dark:border-rose-400/25 p-3 space-y-2">
                        <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#9F1764] dark:text-rose-300">
                          Static Storage · Persists Across Calls
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {activeStep.staticMemory.map((sv, i) => (
                            <div
                              key={`${sv.name}-${i}`}
                              className={`px-2.5 py-1.5 rounded-xl border text-[12px] font-mono inline-flex items-center gap-1.5 ${
                                sv.changed
                                  ? 'bg-white dark:bg-[#1E1E2E] border-[#EA36A5]/45 dark:border-rose-400/45 text-[#0E0E12] dark:text-[#F4F5FA] font-bold'
                                  : 'bg-white/80 dark:bg-[#12121A] border-black/[0.05] dark:border-white/[0.08] text-[#2B2D38] dark:text-[#CBD0E3]'
                              }`}
                            >
                              <span>static {sv.name} =</span>
                              {sv.changed &&
                              sv.prevValue &&
                              sv.prevValue !== sv.value ? (
                                <span className="text-[#9F1764] dark:text-rose-300">
                                  {sv.prevValue} → {sv.value}
                                </span>
                              ) : (
                                <span>{sv.value}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* Pointer / Array Memory Cells */}
                  {activeStep.pointerCells &&
                    activeStep.pointerCells.length > 0 && (
                      <div className="rounded-[18px] bg-[#EBF4FF]/70 dark:bg-sky-500/10 border border-[#3A42F8]/15 dark:border-sky-400/20 p-3 space-y-2">
                        <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#2648B8] dark:text-sky-300 flex items-center gap-1">
                          <Cpu className="w-3 h-3" />
                          Memory &amp; Pointers ({trace.visualMode})
                        </p>
                        <div className="flex items-stretch gap-2 overflow-x-auto max-w-full pb-1">
                          {activeStep.pointerCells.map((cell, ci) => (
                            <div
                              key={`${cell.addr}-${ci}`}
                              className={`min-w-[74px] shrink-0 rounded-xl border p-2 text-center space-y-1 ${
                                cell.changed
                                  ? 'bg-white dark:bg-[#1E1E2E] border-[#3A42F8]/45 dark:border-sky-400/45 shadow-sm'
                                  : 'bg-white/90 dark:bg-[#12121A] border-black/[0.06] dark:border-white/[0.08]'
                              }`}
                            >
                              <p className="text-[10px] font-mono text-[#84889C] dark:text-[#6E738D]">
                                {cell.addr} [{cell.index}]
                              </p>
                              <p className="text-[13px] font-mono font-extrabold text-[#0E0E12] dark:text-[#F4F5FA]">
                                {cell.value}
                              </p>
                              {cell.pointers.length > 0 && (
                                <div className="flex flex-wrap justify-center gap-1 pt-0.5">
                                  {cell.pointers.map((ptr) => (
                                    <span
                                      key={ptr}
                                      className="px-1.5 py-0.5 rounded-md bg-[#3A42F8] dark:bg-sky-500 text-white text-[10px] font-mono font-bold"
                                    >
                                      {ptr}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* Call Stack */}
                  {activeStep.callStack && activeStep.callStack.length > 0 && (
                    <div className="rounded-[18px] bg-[#FAF9FC] dark:bg-[#171722] border border-black/[0.05] dark:border-white/[0.08] p-3 space-y-1.5">
                      <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#84889C] dark:text-[#A1A6BE] flex items-center gap-1">
                        <Layers className="w-3 h-3" />
                        Call Stack (Active Frame Top)
                      </p>
                      <div className="space-y-1">
                        {[...activeStep.callStack].reverse().map((frame, fi) => {
                          const isTop = fi === 0;
                          return (
                            <div
                              key={`${frame.fn}-${fi}`}
                              className={`rounded-xl px-3 py-1.5 border text-[11.5px] font-mono flex items-center justify-between gap-2 ${
                                isTop
                                  ? 'bg-[#ECECFD]/80 dark:bg-indigo-500/20 border-[#3A42F8]/30 dark:border-indigo-400/35 text-[#0E0E12] dark:text-[#F4F5FA] font-bold'
                                  : 'bg-white dark:bg-[#12121A] border-black/[0.05] dark:border-white/[0.08] text-[#52566B] dark:text-[#A1A6BE]'
                              }`}
                            >
                              <span className="truncate">
                                {frame.fn}({frame.args})
                              </span>
                              {frame.localVars && (
                                <span className="text-[11px] text-[#3A42F8] dark:text-indigo-300 shrink-0 truncate max-w-[48%]">
                                  {frame.localVars}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Step Explanation & Live Console */}
                  <div className="rounded-[18px] bg-[#F5F6FC] dark:bg-[#1A1A26] border border-black/[0.05] dark:border-white/[0.08] p-3.5 space-y-2">
                    <MathContent
                      content={activeStep.explanation}
                      className="text-[13px] text-[#0E0E12] dark:text-[#F4F5FA]"
                    />

                    <div className="rounded-xl bg-[#0B0B0F] dark:bg-[#08080C] border border-transparent dark:border-white/[0.1] px-3 py-2 font-mono text-[11.5px] text-[#E7F8EE] space-y-0.5">
                      <span className="text-[10px] uppercase tracking-wider text-white/55 block">
                        Console (stdout)
                      </span>
                      <p className="whitespace-pre-wrap break-words">
                        {activeStep.stdout.length > 0
                          ? activeStep.stdout.join(' ')
                          : stepIdx === trace.steps.length - 1
                            ? trace.finalOutput
                            : '—'}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Final Verified Output Banner */}
              <div className="rounded-[18px] bg-[#E7F8EE] dark:bg-emerald-500/15 border border-[#177A48]/20 dark:border-emerald-400/25 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-extrabold text-[#177A48] dark:text-emerald-300 shrink-0">
                  Final Output
                </span>
                <code className="font-mono text-[12.5px] font-bold text-[#0E0E12] dark:text-[#F4F5FA] break-all text-right">
                  {trace.finalOutput}
                </code>
              </div>
            </div>
          )}

          {/* TAB 2: WHAT-IF CODE MUTATOR */}
          {trace && activeTab === 'what_if' && (
            <div key="what-if-tab" className="ui-tab-enter space-y-3">
              <div className="space-y-1.5">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#84889C] dark:text-[#A1A6BE]">
                  Tap a Twist to Compare Divergence
                </p>
                <div className="space-y-1.5">
                  {trace.whatIfPresets.map((preset) => {
                    const active = selectedMutation === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        disabled={whatIfLoading}
                        onClick={() => void handleRunWhatIf(preset)}
                        className={`w-full px-3.5 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-2 transition-colors ui-press ${
                          active
                            ? 'bg-[#0E0E12] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] border-[#0E0E12] dark:border-[#F4F5FA]'
                            : 'bg-[#F5F6FC] dark:bg-[#1A1A26] text-[#0E0E12] dark:text-[#F4F5FA] border-black/[0.04] dark:border-white/[0.08] hover:bg-[#ECECFD]/60 dark:hover:bg-white/[0.08]'
                        }`}
                      >
                        <span className="text-[12.5px] font-semibold flex items-center gap-2 min-w-0">
                          <GitBranch
                            className={`w-3.5 h-3.5 shrink-0 ${
                              active
                                ? 'text-[#FCECF4] dark:text-[#3A42F8]'
                                : 'text-[#3A42F8] dark:text-indigo-300'
                            }`}
                          />
                          <span className="truncate">{preset}</span>
                        </span>
                        <span
                          className={`text-[11px] font-bold shrink-0 ${
                            active
                              ? 'text-white/80 dark:text-[#08080C]/80'
                              : 'text-[#3A42F8] dark:text-indigo-300'
                          }`}
                        >
                          {whatIfResults[preset] ? 'View' : 'Run →'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Single-Line Custom Mutation Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleRunWhatIf(customTwist);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={customTwist}
                  onChange={(e) => setCustomTwist(e.target.value)}
                  placeholder='Custom twist (e.g., "Change i++ to ++i")'
                  className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-[#F5F6FC] dark:bg-[#1A1A26] border border-black/[0.06] dark:border-white/[0.1] text-[12.5px] text-[#0E0E12] dark:text-[#F4F5FA] placeholder:text-[#84889C] dark:placeholder:text-[#6E738D] outline-none"
                />
                <button
                  type="submit"
                  disabled={whatIfLoading || !customTwist.trim()}
                  className="h-10 px-4 rounded-xl bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[12px] font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-40 ui-press"
                >
                  {whatIfLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Comparing...
                    </>
                  ) : (
                    'Run'
                  )}
                </button>
              </form>

              {whatIfLoading && (
                <div className="rounded-[20px] bg-[#F5F6FC] dark:bg-[#1A1A26] p-4 flex items-center gap-2.5">
                  <Loader2 className="w-4 h-4 animate-spin text-[#3A42F8] dark:text-indigo-400 shrink-0" />
                  <p className="text-[12.5px] font-semibold text-[#0E0E12] dark:text-[#F4F5FA]">
                    Tracing mutated behavior in Deep Mode...
                  </p>
                </div>
              )}

              {whatIfError && !whatIfLoading && (
                <div className="rounded-2xl bg-[#FCECF4] dark:bg-rose-500/15 border border-[#EA36A5]/25 dark:border-rose-400/25 p-3 text-[12px] font-semibold text-[#9F1764] dark:text-rose-300">
                  {whatIfError}
                </div>
              )}

              {activeWhatIf && !whatIfLoading && (
                <div className="rounded-[22px] bg-[#FAF9FC] dark:bg-[#171722] border border-black/[0.06] dark:border-white/[0.08] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span
                      className={`px-2.5 py-1 rounded-full border text-[11px] font-extrabold ${getKillerTagStyle(
                        activeWhatIf.gateKillerTag
                      )}`}
                    >
                      {activeWhatIf.gateKillerTag}
                    </span>
                    <span className="text-[11px] font-semibold text-[#84889C] dark:text-[#A1A6BE]">
                      First Split: Line {activeWhatIf.divergenceLine}
                    </span>
                  </div>

                  {/* Side-by-side Original vs New Output */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-xl bg-white dark:bg-[#12121A] border border-black/[0.05] dark:border-white/[0.08] p-2.5 min-w-0">
                      <p className="text-[10px] font-bold uppercase text-[#84889C] dark:text-[#A1A6BE]">
                        Original Output
                      </p>
                      <code className="block font-mono text-[12px] font-bold text-[#0E0E12] dark:text-[#F4F5FA] mt-0.5 break-all">
                        {activeWhatIf.originalOutput}
                      </code>
                    </div>
                    <div
                      className={`rounded-xl border p-2.5 min-w-0 ${
                        activeWhatIf.outputChanged
                          ? 'bg-[#FCECF4]/80 dark:bg-rose-500/15 border-[#EA36A5]/25 dark:border-rose-400/25'
                          : 'bg-[#E7F8EE]/80 dark:bg-emerald-500/15 border-[#177A48]/25 dark:border-emerald-400/25'
                      }`}
                    >
                      <p
                        className={`text-[10px] font-bold uppercase ${
                          activeWhatIf.outputChanged
                            ? 'text-[#9F1764] dark:text-rose-300'
                            : 'text-[#177A48] dark:text-emerald-300'
                        }`}
                      >
                        New Output
                      </p>
                      <code className="block font-mono text-[12px] font-bold text-[#0E0E12] dark:text-[#F4F5FA] mt-0.5 break-all">
                        {activeWhatIf.newOutput}
                      </code>
                    </div>
                  </div>

                  {/* Compact Mutated Code Highlighting Changed & Divergence Lines */}
                  <div className="rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F5F6FC] dark:bg-[#12121A] py-2 overflow-x-auto max-h-[26dvh] overflow-y-auto font-mono text-[11.5px] leading-[1.6]">
                    {activeWhatIf.mutatedCodeLines.map((line, i) => {
                      const ln = i + 1;
                      const isChanged = activeWhatIf.changedLines.includes(ln);
                      const isDiv = ln === activeWhatIf.divergenceLine;
                      return (
                        <div
                          key={ln}
                          className={`relative flex items-start gap-2 px-3 py-0.5 min-w-max ${
                            isChanged
                              ? 'bg-[#FCECF4]/80 dark:bg-rose-500/20 text-[#0E0E12] dark:text-[#F4F5FA] font-semibold'
                              : isDiv
                                ? 'bg-[#FEF3C7]/70 dark:bg-amber-500/15 text-[#0E0E12] dark:text-[#F4F5FA]'
                                : 'text-[#2B2D38] dark:text-[#CBD0E3]'
                          }`}
                        >
                          <span className="w-5 text-right select-none text-[#84889C] dark:text-[#6E738D] shrink-0 tabular-nums">
                            {ln}
                          </span>
                          <code className="whitespace-pre pr-2">
                            {line || ' '}
                          </code>
                          {isDiv && (
                            <span className="ml-auto px-1.5 py-0.2 rounded bg-[#D97706]/15 text-[#92400E] dark:text-amber-300 text-[9.5px] font-bold uppercase shrink-0">
                              Diverges
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <MathContent
                    content={activeWhatIf.divergenceExplanation}
                    className="text-[12.5px] text-[#2B2D38] dark:text-[#CBD0E3]"
                  />
                </div>
              )}
            </div>
          )}

          {/* TAB 3: X-RAY COMPLEXITY & C-TRAPS */}
          {trace && activeTab === 'xray' && (
            <div key="xray-tab" className="ui-tab-enter space-y-3">
              {/* Time / Space / Recurrence Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="rounded-[18px] bg-[#ECECFD]/70 dark:bg-indigo-500/15 border border-[#3A42F8]/15 dark:border-indigo-400/20 p-3.5 space-y-1">
                  <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#3A42F8] dark:text-indigo-300">
                    Time Complexity
                  </p>
                  <MathContent
                    content={trace.xray.timeComplexity}
                    className="text-[13px] text-[#0E0E12] dark:text-[#F4F5FA]"
                  />
                </div>

                <div className="rounded-[18px] bg-[#EBF4FF]/80 dark:bg-sky-500/15 border border-[#3A42F8]/15 dark:border-sky-400/20 p-3.5 space-y-1">
                  <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#2648B8] dark:text-sky-300">
                    Space &amp; Stack Depth
                  </p>
                  <MathContent
                    content={trace.xray.spaceComplexity}
                    className="text-[13px] text-[#0E0E12] dark:text-[#F4F5FA]"
                  />
                </div>
              </div>

              <div className="rounded-[18px] bg-[#F5F6FC] dark:bg-[#171722] border border-black/[0.05] dark:border-white/[0.08] p-3.5 space-y-1">
                <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#84889C] dark:text-[#A1A6BE]">
                  Recurrence / Loop Structure
                </p>
                <MathContent
                  content={trace.xray.recurrence}
                  className="text-[13px] text-[#0E0E12] dark:text-[#F4F5FA]"
                />
              </div>

              {/* 2-Column Input Sensitivity Grid */}
              {trace.xray.inputSensitivity.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#84889C] dark:text-[#A1A6BE] px-0.5">
                    Input Sensitivity
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {trace.xray.inputSensitivity.map((item, idx) => (
                      <div
                        key={`${item.caseName}-${idx}`}
                        className="rounded-[16px] bg-[#FAF9FC] dark:bg-[#1A1A26] border border-black/[0.05] dark:border-white/[0.08] p-3 space-y-1 min-w-0"
                      >
                        <p className="text-[11.5px] font-extrabold text-[#0E0E12] dark:text-[#F4F5FA] truncate">
                          {item.caseName}
                        </p>
                        <MathContent
                          content={item.behavior}
                          className="text-[11.5px] text-[#52566B] dark:text-[#A1A6BE]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* GATE C / Algo Traps List */}
              {trace.xray.cTraps.length > 0 && (
                <div className="rounded-[18px] bg-[#FCECF4]/75 dark:bg-rose-500/15 border border-[#EA36A5]/20 dark:border-rose-400/25 p-3.5 space-y-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#9F1764] dark:text-rose-300 flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                    GATE C &amp; Logic Traps
                  </p>
                  <ul className="space-y-1.5">
                    {trace.xray.cTraps.map((trap, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-[12px] text-[#0E0E12] dark:text-[#F4F5FA]"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-[#EA36A5] dark:bg-rose-400 mt-1.5 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <MathContent content={trap} className="text-[12px]" />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
