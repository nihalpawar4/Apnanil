'use client';

import React from 'react';
import {
  X,
  Home,
  FileCheck2,
  BookOpen,
  Sparkles,
  Bookmark,
  ArrowRight,
  GitBranch,
  AlertTriangle,
  Crosshair,
  ListChecks,
  Timer,
  Flame,
  ShieldCheck,
  TrendingDown,
  Layers,
  Terminal,
} from 'lucide-react';
import { AppTab } from '@/types';

export type QuickGuideDrillKind =
  | 'standard'
  | 'hybrid_crossover'
  | 'counterexample'
  | 'nat_precision'
  | 'step_lock'
  | 'cure_traps'
  | 'instinct_25s';

export interface QuickGuideTarget {
  tab: AppTab;
  drillKind?: QuickGuideDrillKind;
}

interface QuickGuideSheetProps {
  open: boolean;
  onClose: () => void;
  onTryFeature: (target: QuickGuideTarget) => void;
}

const TAB_GUIDE: Array<{
  tab: AppTab;
  title: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
  tintClass: string;
}> = [
  {
    tab: 'home',
    title: 'Home — Sprint Dashboard',
    desc: 'Track your 50-day countdown, accuracy chart, weak subjects, syllabus stages, and today’s recommended step.',
    icon: Home,
    tintClass:
      'bg-[#FCECF4] text-[#9F1764] dark:bg-rose-500/15 dark:text-rose-300',
  },
  {
    tab: 'tests',
    title: 'Tests — Custom Mocks & Drills',
    desc: 'Create 1–65Q GATE mocks, targeted 2-mark skill drills, Fix My Mistakes retests, and 25s Skip or Solve sprints.',
    icon: FileCheck2,
    tintClass:
      'bg-[#ECECFD] text-[#3A42F8] dark:bg-indigo-500/15 dark:text-indigo-300',
  },
  {
    tab: 'pyqs',
    title: 'PYQs — Past Paper Bank',
    desc: 'Practice real GateOverflow PYQs with filters, automatic Completed tracking, AI solutions, and Study Tools.',
    icon: BookOpen,
    tintClass:
      'bg-[#EBF4FF] text-[#1D4ED8] dark:bg-sky-500/15 dark:text-sky-300',
  },
  {
    tab: 'ai',
    title: 'AI — ApnaNil Personal Tutor',
    desc: 'Solve doubts with steps, LaTeX math, visual diagrams, photo uploads, and automatic memory of your mistakes.',
    icon: Sparkles,
    tintClass:
      'bg-[#EEF0FF] text-[#3A42F8] dark:bg-violet-500/15 dark:text-violet-300',
  },
  {
    tab: 'vault',
    title: 'Vault — Mistakes, History & Notes',
    desc: 'Review past reports, bookmark tricky questions, and clear wrong-answer mistakes with Fix My Mistakes.',
    icon: Bookmark,
    tintClass:
      'bg-[#ECFDF5] text-[#047857] dark:bg-emerald-500/15 dark:text-emerald-300',
  },
];

const TOOL_GUIDE: Array<{
  id: string;
  title: string;
  whatItDoes: string;
  whenToUse: string;
  icon: React.FC<{ className?: string }>;
  target: QuickGuideTarget;
  ctaLabel?: string;
}> = [
  {
    id: 'fix-mistakes',
    title: 'Fix My Mistakes',
    whatItDoes:
      'Builds fresh twisted questions strictly from your own wrong PYQs and tests. Solve a mistake correctly across 2 separate days to mark it Fixed.',
    whenToUse: 'Best at the start or end of your study day when you have unresolved wrong answers.',
    icon: Flame,
    target: { tab: 'tests', drillKind: 'cure_traps' },
  },
  {
    id: 'skip-solve',
    title: '25s Skip or Solve',
    whatItDoes:
      '25-second flash-card trainer for Round-1 exam judgment: Solve Now (<2m), Mark Round 2, or Hard Skip — with a 30s shortcut check.',
    whenToUse: 'Use when you spend too long on tough questions inside mocks.',
    icon: Timer,
    target: { tab: 'tests', drillKind: 'instinct_25s' },
  },
  {
    id: 'two-subject-combo',
    title: '2-Subject Combo',
    whatItDoes:
      'Generates 2-mark questions linking two GATE subjects together (e.g. OS paging inside C arrays, or DBMS + Algorithms).',
    whenToUse: 'Great for practicing genuine IIT Madras 2-mark rank-decider problems.',
    icon: Layers,
    target: { tab: 'tests', drillKind: 'hybrid_crossover' },
  },
  {
    id: 'edge-case',
    title: 'Find the Edge Case',
    whatItDoes:
      'Asks you to find the boundary input (NULL, empty graph, ε, self-loop, overflow) that breaks a tempting statement.',
    whenToUse: 'Ideal before attempting MSQs where one false boundary choice costs all marks.',
    icon: AlertTriangle,
    target: { tab: 'tests', drillKind: 'counterexample' },
  },
  {
    id: 'nat-precision',
    title: 'NAT Unit & Rounding',
    whatItDoes:
      'Targets numerical problems packed with 1024 vs 1000, Mbps vs MBps, 0-based vs 1-based, and rounding traps.',
    whenToUse: 'Use whenever silly unit slips keep ruining your NAT accuracy.',
    icon: Crosshair,
    target: { tab: 'tests', drillKind: 'nat_precision' },
  },
  {
    id: 'step-trace',
    title: 'Step-by-Step Trace',
    whatItDoes:
      'Walks you through C pointer states, 5-stage pipelines, TCP cwnd, or page frames checkpoint by checkpoint.',
    whenToUse: 'Best when tracing loops, fork(), or pipelined hazards mentally feels shaky.',
    icon: ListChecks,
    target: { tab: 'tests', drillKind: 'step_lock' },
  },
  {
    id: 'trace-code',
    title: 'Trace Code',
    whatItDoes:
      'Interactive line-by-line debugger for C, pointers, recursion, linked lists & fork() with Play/Pause, Test Me checks, What-If twists, and Time/Space X-Ray.',
    whenToUse:
      'Appears automatically on code questions inside PYQs, Test Review, and AI Chat.',
    icon: Terminal,
    target: { tab: 'pyqs' },
    ctaLabel: 'Open PYQs',
  },
  {
    id: 'twist-pyq',
    title: 'Twist This PYQ',
    whatItDoes:
      'Takes any real GATE PYQ and changes 1–2 constraints (e.g. LRU -> Optimal or static -> dynamic scoping) with a fresh key.',
    whenToUse: 'Found under Study Tools on every PYQ card — stops you from memorizing past answers.',
    icon: GitBranch,
    target: { tab: 'pyqs' },
    ctaLabel: 'Open PYQs',
  },
  {
    id: 'why-options-fail',
    title: 'Why Options Fail',
    whatItDoes:
      'Explains the exact mistake behind every wrong option — and the exact rule change that would make it true.',
    whenToUse: 'Tap inside PYQ Study Tools or Test Review right after getting an MCQ/MSQ wrong.',
    icon: Sparkles,
    target: { tab: 'pyqs' },
    ctaLabel: 'Open PYQs',
  },
  {
    id: 'double-check-key',
    title: 'Double-Check Key',
    whatItDoes:
      'Re-solves a question from scratch in Deep Mode without peeking at the stored key, flagging any discrepancy.',
    whenToUse: 'Tap on any Test Review question if you suspect the stored answer key might be off.',
    icon: ShieldCheck,
    target: { tab: 'vault' },
    ctaLabel: 'Open Vault',
  },
  {
    id: 'risk-audit',
    title: 'Negative-Marking Risk Audit',
    whatItDoes:
      'Splits marks earned from marks lost on wrong MCQs (-1/3 and -2/3) and estimates marks saved without risky guesses.',
    whenToUse: 'Appears automatically near the top of every Test Review report.',
    icon: TrendingDown,
    target: { tab: 'vault' },
    ctaLabel: 'View Reports',
  },
];

export const QuickGuideSheet: React.FC<QuickGuideSheetProps> = ({
  open,
  onClose,
  onTryFeature,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4 ui-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="How ApnaNil Works"
        className="ui-sheet-panel w-full max-w-[460px] max-h-[88dvh] flex flex-col bg-white dark:bg-[#12121A] rounded-t-[28px] md:rounded-[28px] border border-black/[0.06] dark:border-white/[0.08] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-b border-black/[0.05] dark:border-white/[0.08] bg-white dark:bg-[#12121A]">
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold tracking-tight text-[#0E0E12] dark:text-[#F4F5FA]">
              How ApnaNil Works
            </h2>
            <p className="text-[12px] text-[#84889C] dark:text-[#A1A6BE]">
              Tap any tab or tool below to jump right in.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="w-8 h-8 rounded-full bg-[#F4F5FA] dark:bg-white/[0.08] flex items-center justify-center text-[#52566B] dark:text-[#A1A6BE] shrink-0 ui-press"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-5">
          {/* Section 1: 5 Tabs */}
          <section className="space-y-2.5">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[#84889C] dark:text-[#A1A6BE] px-1">
              1. Five Main Tabs
            </h3>
            <div className="space-y-2">
              {TAB_GUIDE.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.tab}
                    className="rounded-[18px] bg-[#FAF9FC] dark:bg-[#1A1A26] border border-black/[0.04] dark:border-white/[0.08] p-3 flex items-start gap-3"
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${item.tintClass}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-bold text-[#0E0E12] dark:text-[#F4F5FA]">
                        {item.title}
                      </p>
                      <p className="text-[11.5px] leading-snug text-[#52566B] dark:text-[#A1A6BE] mt-0.5">
                        {item.desc}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onTryFeature({ tab: item.tab });
                        onClose();
                      }}
                      className="shrink-0 h-7 px-2.5 rounded-full bg-white dark:bg-[#12121A] border border-black/[0.08] dark:border-white/[0.12] text-[11px] font-bold text-[#0E0E12] dark:text-[#F4F5FA] inline-flex items-center gap-1 ui-press"
                    >
                      Open
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 2: Practice Drills & AI Power Tools */}
          <section className="space-y-2.5 pb-2">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[#84889C] dark:text-[#A1A6BE] px-1">
              2. Drills & AI Study Tools
            </h3>
            <div className="space-y-2">
              {TOOL_GUIDE.map((tool) => {
                const Icon = tool.icon;
                return (
                  <div
                    key={tool.id}
                    className="rounded-[20px] bg-white dark:bg-[#1A1A26] border border-black/[0.06] dark:border-white/[0.08] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-7 h-7 rounded-xl bg-[#ECECFD] dark:bg-indigo-500/15 text-[#3A42F8] dark:text-indigo-300 flex items-center justify-center shrink-0">
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        <h4 className="text-[13.5px] font-bold text-[#0E0E12] dark:text-[#F4F5FA] truncate">
                          {tool.title}
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onTryFeature(tool.target);
                          onClose();
                        }}
                        className="shrink-0 h-7 px-2.5 rounded-full bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[11px] font-bold inline-flex items-center gap-1 ui-press"
                      >
                        {tool.ctaLabel || 'Try'}
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                    <p className="text-[12px] leading-relaxed text-[#2B2D38] dark:text-[#CBD0E3]">
                      {tool.whatItDoes}
                    </p>
                    <p className="text-[11px] text-[#84889C] dark:text-[#A1A6BE] bg-[#F5F6FC] dark:bg-white/[0.04] rounded-xl px-2.5 py-1.5">
                      <span className="font-bold text-[#0E0E12] dark:text-[#F4F5FA]">
                        When to use:{' '}
                      </span>
                      {tool.whenToUse}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
