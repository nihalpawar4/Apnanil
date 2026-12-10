'use client';

import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Trash2,
  Plus,
  Sparkles,
  RotateCcw,
  BookOpen,
  MessageSquare,
  Loader2,
  RefreshCw,
  CopyX,
  Check,
  X,
  AlertTriangle,
  ChevronDown,
  MoreVertical,
  Flame,
  Play,
} from 'lucide-react';
import { AISkill, Question, SavedNote, TestAttempt, TrapRecord } from '@/types';
import { isKeyPendingQuestion, isQuestionCorrect } from '@/lib/scoring';
import {
  COMPLETED_PYQS_UPDATED_EVENT,
  TRAPS_UPDATED_EVENT,
  loadAndSyncTraps,
} from '@/lib/storageService';
import { buildCureTrapsTestConfig } from '@/lib/trapTracker';
import { useBackgroundJobs } from '@/context/BackgroundJobsContext';
import { useToast } from '@/context/ToastContext';
import { MathMarkdown } from './MathMarkdown';

interface VaultViewProps {
  tests: TestAttempt[];
  evaluatingTestIds?: Set<string>;
  questionBank: Question[];
  notes: SavedNote[];
  skills: AISkill[];
  onOpenReview: (testId: string) => void;
  onRetakeWrong: (attempt: TestAttempt) => void;
  onResumeEvaluation?: (attempt: TestAttempt) => void;
  onDeleteNote: (noteId: string) => void;
  onOpenAddSkill: () => void;
  onDeleteSkill: (skillId: string) => void;
  onUseSkillInAi: (skillId: string) => void;
  onAskQuestionInAi: (q: Question) => void;
  onStartedCureRetest?: () => void;
}

type BankFilter = 'ALL' | 'VERIFIED_PYQ' | 'APNANIL_AI';

export const VaultView: React.FC<VaultViewProps> = ({
  tests,
  evaluatingTestIds,
  questionBank,
  notes,
  skills,
  onOpenReview,
  onRetakeWrong,
  onResumeEvaluation,
  onDeleteNote,
  onOpenAddSkill,
  onDeleteSkill,
  onUseSkillInAi,
  onAskQuestionInAi,
  onStartedCureRetest,
}) => {
  const {
    uid,
    discardTestAttempt,
    deleteBankQuestion,
    dedupeQuestionBank,
    clearQuestionBank,
    startTestGenerationJob,
  } = useBackgroundJobs();

  const [section, setSection] = useState<'history' | 'bank' | 'notes'>('history');
  const [traps, setTraps] = useState<TrapRecord[]>([]);
  const [cureCount, setCureCount] = useState<5 | 10>(5);
  const [launchingCure, setLaunchingCure] = useState(false);
  const { showToast: pushGlobalToast } = useToast();

  useEffect(() => {
    let active = true;
    const syncNow = async () => {
      const synced = await loadAndSyncTraps({ uid, tests, notes });
      if (active) setTraps(synced);
    };
    void syncNow();

    const onTrapsUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<TrapRecord[]>)?.detail;
      if (Array.isArray(detail)) setTraps(detail);
      else void syncNow();
    };
    const onPyqUpdated = () => {
      void syncNow();
    };
    window.addEventListener(TRAPS_UPDATED_EVENT, onTrapsUpdated);
    window.addEventListener(COMPLETED_PYQS_UPDATED_EVENT, onPyqUpdated);
    return () => {
      active = false;
      window.removeEventListener(TRAPS_UPDATED_EVENT, onTrapsUpdated);
      window.removeEventListener(COMPLETED_PYQS_UPDATED_EVENT, onPyqUpdated);
    };
  }, [uid, tests, notes]);

  const activeTraps = traps.filter((t) => t.status === 'active');
  const curedTraps = traps.filter((t) => t.status === 'cured');

  const handleStartCureRetest = () => {
    if (launchingCure) return;
    if (activeTraps.length === 0) {
      pushGlobalToast(
        'No active mistakes yet — solve PYQs or a test first.',
        'info'
      );
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(12);
      }
    } catch {
      // ignore unsupported
    }
    setLaunchingCure(true);
    const cfg = buildCureTrapsTestConfig({
      activeTraps,
      requestedCount: cureCount,
    });
    void startTestGenerationJob(cfg, { openArena: false });
    pushGlobalToast(`Starting ${cureCount}-Q Fix My Mistakes retest...`, 'info');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    setTimeout(() => setLaunchingCure(false), 600);
    onStartedCureRetest?.();
  };
  const [bankFilter, setBankFilter] = useState<BankFilter>('ALL');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [skillsSheetOpen, setSkillsSheetOpen] = useState(false);
  const [cleaningAction, setCleaningAction] = useState<'dedupe' | 'clear' | null>(
    null
  );
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  const showToast = (msg: string) => {
    pushGlobalToast(msg, 'success');
  };

  const submittedTests = tests.filter((t) => t.status !== 'in_progress');
  const filteredBank = questionBank.filter((q) =>
    bankFilter === 'ALL' ? true : q.source === bankFilter
  );

  const filterCounts: Record<BankFilter, number> = {
    ALL: questionBank.length,
    VERIFIED_PYQ: questionBank.filter((q) => q.source === 'VERIFIED_PYQ').length,
    APNANIL_AI: questionBank.filter((q) => q.source === 'APNANIL_AI').length,
  };

  const filterLabels: Record<BankFilter, string> = {
    ALL: 'All Saved',
    VERIFIED_PYQ: 'Verified PYQs',
    APNANIL_AI: 'ApnaNil AI Practice',
  };

  const activeFilterLabel = filterLabels[bankFilter];

  const handleRemoveDuplicates = async () => {
    setMenuOpen(false);
    if (cleaningAction) return;
    setCleaningAction('dedupe');
    try {
      const removed = await dedupeQuestionBank();
      showToast(
        removed > 0
          ? `Removed ${removed} duplicate question${removed === 1 ? '' : 's'}`
          : 'No duplicate questions found'
      );
    } finally {
      setCleaningAction(null);
    }
  };

  const handleConfirmClearAll = async () => {
    setCleaningAction('clear');
    try {
      const deleted = await clearQuestionBank(bankFilter);
      setClearConfirmOpen(false);
      showToast(
        deleted > 0
          ? `Cleared ${deleted} question${deleted === 1 ? '' : 's'}`
          : 'Question bank is already empty'
      );
    } finally {
      setCleaningAction(null);
    }
  };

  return (
    <div className="pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-10 space-y-3.5 max-w-full min-w-0">
      <header className="pt-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[22px] font-extrabold tracking-tight text-[#0E0E12]">
            Revision Vault
          </h1>
          <p className="text-[12.5px] text-[#84889C] truncate">
            Test reports, saved questions &amp; notes
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSkillsSheetOpen(true)}
          className="h-9 px-3 rounded-xl bg-white/90 border border-[#E6E8F2] text-[12px] font-semibold text-[#2B2D38] hover:bg-white inline-flex items-center gap-1.5 shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#3A42F8]" />
          <span>Skills</span>
          <span className="text-[11px] font-bold text-[#84889C] tabular-nums">
            {skills.length}
          </span>
        </button>
      </header>

      {/* Row 1 — Full-Width 3-Tab Segmented Control */}
      <div className="bg-white/80 dark:bg-[#171722] p-1 rounded-2xl border border-[#EAEBF4] dark:border-white/[0.08] grid grid-cols-3 gap-1">
        {(
          [
            { id: 'history', label: 'History', count: submittedTests.length },
            { id: 'bank', label: 'Bank', count: questionBank.length },
            { id: 'notes', label: 'Notes', count: notes.length },
          ] as const
        ).map((tab) => {
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSection(tab.id);
                setMenuOpen(false);
              }}
              className={`h-9 px-2 rounded-xl text-[12.5px] font-semibold flex items-center justify-center gap-1.5 transition-all ui-press ${
                active
                  ? 'bg-[#0E0E12] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] shadow-sm'
                  : 'text-[#62667A] dark:text-[#A1A6BE] hover:text-[#0E0E12] dark:hover:text-[#F4F5FA]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[11px] font-bold tabular-nums ${
                  active ? 'text-white/75 dark:text-[#08080C]/70' : 'text-[#84889C] dark:text-[#6E738D]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* 1. History Section */}
      {section === 'history' && (
        <div key="history" className="ui-tab-enter space-y-3 min-w-0">
          {submittedTests.length === 0 ? (
            <div className="bg-white dark:bg-[#12121A] rounded-[24px] border border-black/[0.04] dark:border-white/[0.08] p-6 text-center space-y-1">
              <p className="text-[14px] font-bold text-[#0E0E12] dark:text-[#F4F5FA]">
                No completed tests yet
              </p>
              <p className="text-[12.5px] text-[#84889C] dark:text-[#A1A6BE]">
                Submit a custom test in the Tests tab or a timed PYQ drill to view full reports here.
              </p>
            </div>
          ) : (
            submittedTests.map((attempt) => {
              const isEvaluating = attempt.evaluationStatus === 'evaluating';
              const isActivelyRunning = Boolean(evaluatingTestIds?.has(attempt.id));
              const evalDone = attempt.evaluatedCount ?? 0;
              const evalTotal = attempt.totalToEvaluate ?? attempt.totalQuestions;
              const wrongCount = attempt.questions.filter(
                (q) =>
                  !isKeyPendingQuestion(q) &&
                  !isQuestionCorrect(q, attempt.answers[q.id])
              ).length;

              return (
                <div
                  key={attempt.id}
                  className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-4 space-y-2.5 min-w-0"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenReview(attempt.id)}
                      className="text-left min-w-0 flex-1 space-y-1"
                    >
                      <div className="flex items-center gap-2 text-[11.5px] font-semibold text-[#84889C]">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isEvaluating ? 'bg-[#3A42F8] animate-pulse' : 'bg-[#177A48]'
                          }`}
                        />
                        <span className="truncate">
                          {isEvaluating
                            ? `Checking ${evalDone}/${evalTotal}...`
                            : `Score ${attempt.score}/${attempt.maxScore} · ${attempt.accuracy}% Accuracy · ${attempt.totalQuestions} Qs`}
                        </span>
                      </div>
                      <p className="text-[14.5px] font-bold text-[#0E0E12] truncate">
                        {attempt.title}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        await discardTestAttempt(attempt.id);
                        showToast('Deleted');
                      }}
                      aria-label={`Delete ${attempt.title}`}
                      className="w-8 h-8 rounded-xl bg-[#F4F5FA] hover:bg-[#FCECF4] text-[#84889C] hover:text-[#9F1764] flex items-center justify-center shrink-0 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {isEvaluating && !isActivelyRunning && onResumeEvaluation && (
                      <button
                        type="button"
                        onClick={() => onResumeEvaluation(attempt)}
                        className="h-8 px-3 rounded-xl bg-[#0B0B0F] text-white text-[12px] font-semibold inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Resume
                      </button>
                    )}
                    {!isEvaluating && wrongCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onRetakeWrong(attempt)}
                        className="h-8 px-3 rounded-xl bg-[#FCECF4]/80 text-[#9F1764] text-[12px] font-semibold inline-flex items-center gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Retake ({wrongCount})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenReview(attempt.id)}
                      className="h-8 px-3.5 rounded-xl bg-[#F4F5FA] hover:bg-[#ECECFD] text-[#3A42F8] text-[12px] font-semibold"
                    >
                      Review
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Fix My Mistakes Card at Top of Bank & Notes */}
      {(section === 'bank' || section === 'notes') && (
        <div className="bg-white dark:bg-[#12121A] rounded-[24px] border border-black/[0.05] dark:border-white/[0.08] shadow-sm p-4 space-y-2.5 min-w-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#FCECF4] dark:bg-rose-500/15 text-[#EA36A5] dark:text-rose-300 flex items-center justify-center shrink-0">
                <Flame className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-extrabold text-[#0E0E12] dark:text-[#F4F5FA] truncate">
                  Fix My Mistakes
                </p>
                <p className="text-[11.5px] font-semibold text-[#84889C] dark:text-[#A1A6BE] tabular-nums truncate">
                  {activeTraps.length} Active Mistakes · {curedTraps.length} Fixed
                </p>
              </div>
            </div>

            {activeTraps.length > 0 && (
              <div className="flex items-center gap-2 shrink-0">
                <div className="bg-[#F4F5FA] dark:bg-[#1A1A26] p-0.5 rounded-xl grid grid-cols-2 gap-0.5">
                  {([5, 10] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setCureCount(cnt)}
                      className={`h-7 px-2 rounded-lg text-[11px] font-bold transition-colors ui-press ${
                        cureCount === cnt
                          ? 'bg-white dark:bg-[#2A2A3B] text-[#0E0E12] dark:text-[#F4F5FA] shadow-sm'
                          : 'text-[#84889C] dark:text-[#A1A6BE]'
                      }`}
                    >
                      {cnt}Q
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={launchingCure}
                  onClick={handleStartCureRetest}
                  className="h-8 px-3 rounded-xl bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[11.5px] font-bold inline-flex items-center gap-1.5 disabled:opacity-65 ui-press"
                >
                  {launchingCure ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Starting...
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3 fill-current" />
                      Start Retest
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {activeTraps.length === 0 ? (
            <p className="text-[12px] text-[#84889C] dark:text-[#A1A6BE]">
              No active mistakes queued yet — solve PYQs or a test first. Wrong attempts and saved Trap notes appear here automatically.
            </p>
          ) : (
            <p className="text-[11.5px] text-[#2B2D38] dark:text-[#CBD0E3]">
              Fresh questions built only from your wrong answers — solve each correctly across 2 separate days to mark it Fixed.
            </p>
          )}
        </div>
      )}

      {/* 2. Question Bank Section (Row 2 slim Filter + Overflow Menu + Lighter Editorial Cards) */}
      {section === 'bank' && (
        <div key="bank" className="ui-tab-enter space-y-3 min-w-0">
          {/* Row 2 — Single Slim Filter + ⋮ Overflow Menu */}
          <div className="flex items-center justify-between gap-2 relative">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setFilterSheetOpen(true);
              }}
              className="h-9 px-3 rounded-xl bg-white border border-[#E6E8F2] text-[12.5px] font-semibold text-[#0E0E12] inline-flex items-center gap-1.5 shadow-sm"
            >
              <span>
                {activeFilterLabel} ({filteredBank.length})
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-[#84889C]" />
            </button>

            <div className="relative">
              <button
                type="button"
                disabled={questionBank.length === 0 && !menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Question bank actions"
                className="w-9 h-9 rounded-xl bg-white border border-[#E6E8F2] flex items-center justify-center text-[#2B2D38] shadow-sm disabled:opacity-40"
              >
                {cleaningAction === 'dedupe' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#3A42F8]" />
                ) : (
                  <MoreVertical className="w-4 h-4" />
                )}
              </button>

              {menuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setMenuOpen(false)}
                  />
                  <div className="absolute right-0 mt-1.5 w-52 bg-white rounded-2xl border border-[#EAEBF4] shadow-floating p-1.5 z-40 space-y-1">
                    <button
                      type="button"
                      onClick={handleRemoveDuplicates}
                      className="w-full px-3 py-2 rounded-xl text-left text-[12.5px] font-semibold text-[#0E0E12] hover:bg-[#F4F5FA] flex items-center gap-2"
                    >
                      <CopyX className="w-4 h-4 text-[#3A42F8]" />
                      <span>Remove Duplicates</span>
                    </button>

                    <button
                      type="button"
                      disabled={filteredBank.length === 0}
                      onClick={() => {
                        setMenuOpen(false);
                        setClearConfirmOpen(true);
                      }}
                      className="w-full px-3 py-2 rounded-xl text-left text-[12.5px] font-semibold text-[#C81E4B] hover:bg-[#FCECF4]/70 flex items-center gap-2 disabled:opacity-40"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Clear All ({activeFilterLabel})</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Question Cards */}
          <div className="space-y-3 min-w-0">
            {filteredBank.length === 0 ? (
              <div className="bg-white dark:bg-[#12121A] rounded-[24px] border border-black/[0.04] dark:border-white/[0.08] p-6 text-center space-y-1">
                <p className="text-[14px] font-bold text-[#0E0E12] dark:text-[#F4F5FA]">
                  No saved questions in {activeFilterLabel}
                </p>
                <p className="text-[12.5px] text-[#84889C] dark:text-[#A1A6BE]">
                  Bookmark tricky questions from PYQs or Test Review to build your revision deck.
                </p>
              </div>
            ) : (
              filteredBank.map((q) => {
                const isPyq = q.source === 'VERIFIED_PYQ';
                const subjectLabel = q.secondarySubject
                  ? `${q.subject} × ${q.secondarySubject}`
                  : q.subject;
                const metaLabel = `${
                  isPyq && q.year ? `PYQ ${q.year}` : 'ApnaNil AI'
                } · ${subjectLabel} · ${q.type} (+${q.marks})`;

                return (
                  <div
                    key={q.id}
                    className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-4 space-y-2.5 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isPyq ? 'bg-[#EA36A5]' : 'bg-[#3A42F8]'
                          }`}
                        />
                        <span className="text-[11.5px] font-semibold text-[#84889C] truncate">
                          {metaLabel}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={async () => {
                          await deleteBankQuestion(q.id);
                          showToast('Deleted');
                        }}
                        aria-label="Delete saved question"
                        className="w-8 h-8 rounded-xl bg-[#F4F5FA]/80 hover:bg-[#FCECF4] text-[#84889C] hover:text-[#9F1764] flex items-center justify-center shrink-0 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <MathMarkdown
                      content={q.question}
                      isHtml={isPyq ? true : undefined}
                      className="text-[13.5px]"
                    />

                    {q.gateTrap && (
                      <div className="rounded-2xl bg-[#F7F8FC] p-3 text-[12px] space-y-0.5 min-w-0">
                        <span className="font-semibold text-[#0E0E12] block">
                          Trap note
                        </span>
                        <MathMarkdown content={q.gateTrap} className="text-[12px]" />
                      </div>
                    )}

                    <div className="flex items-center justify-end pt-0.5">
                      <button
                        type="button"
                        onClick={() => onAskQuestionInAi(q)}
                        className="h-8 px-3 rounded-xl bg-[#F4F5FA] hover:bg-[#ECECFD] text-[#3A42F8] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Ask ApnaNil About This Q
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 3. Notes & Traps Section */}
      {section === 'notes' && (
        <div key="notes" className="ui-tab-enter space-y-3 min-w-0">
          {notes.length === 0 ? (
            <div className="bg-white dark:bg-[#12121A] rounded-[24px] border border-black/[0.04] dark:border-white/[0.08] p-6 text-center space-y-1">
              <p className="text-[14px] font-bold text-[#0E0E12] dark:text-[#F4F5FA]">
                No saved notes or trap cards yet
              </p>
              <p className="text-[12.5px] text-[#84889C] dark:text-[#A1A6BE]">
                Tap Save to Notes in ApnaNil AI Chat or inside any solved PYQ explanation.
              </p>
            </div>
          ) : (
            notes.map((n) => (
              <div
                key={n.id}
                className="bg-white rounded-[24px] border border-black/[0.05] shadow-sm p-4 space-y-2 min-w-0"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        n.category === 'Trap'
                          ? 'bg-[#EA36A5]'
                          : n.category === 'Formula'
                            ? 'bg-[#3A42F8]'
                            : 'bg-[#177A48]'
                      }`}
                    />
                    <span className="text-[11.5px] font-semibold text-[#84889C] truncate">
                      {n.category} · {n.subject}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onDeleteNote(n.id);
                      showToast('Deleted');
                    }}
                    aria-label={`Delete ${n.title}`}
                    className="w-8 h-8 rounded-xl bg-[#F4F5FA]/80 hover:bg-[#FCECF4] text-[#84889C] hover:text-[#9F1764] flex items-center justify-center shrink-0 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <h3 className="text-[14.5px] font-bold text-[#0E0E12] flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-[#3A42F8] shrink-0" />
                  <span className="truncate">{n.title}</span>
                </h3>

                <MathMarkdown content={n.content} className="text-[13px]" />
              </div>
            ))
          )}
        </div>
      )}

      {/* Bank Source Filter Bottom Sheet */}
      <AnimatePresence>
        {filterSheetOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setFilterSheetOpen(false)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[420px] bg-white rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-floating space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[16px] font-bold text-[#0E0E12]">
                  Filter Question Bank
                </h3>
                <button
                  type="button"
                  onClick={() => setFilterSheetOpen(false)}
                  className="w-8 h-8 rounded-full bg-[#F4F5FA] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5">
                {(['ALL', 'VERIFIED_PYQ', 'APNANIL_AI'] as const).map((fid) => {
                  const selected = bankFilter === fid;
                  return (
                    <button
                      key={fid}
                      type="button"
                      onClick={() => {
                        setBankFilter(fid);
                        setFilterSheetOpen(false);
                      }}
                      className={`w-full px-3.5 py-3 rounded-2xl flex items-center justify-between text-[13.5px] font-semibold transition-colors ${
                        selected
                          ? 'bg-[#0E0E12] text-white'
                          : 'bg-[#F4F5FA] text-[#0E0E12] hover:bg-[#ECECFD]'
                      }`}
                    >
                      <span>{filterLabels[fid]}</span>
                      <span
                        className={`text-[12px] font-bold tabular-nums ${
                          selected ? 'text-white/75' : 'text-[#84889C]'
                        }`}
                      >
                        {filterCounts[fid]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* AI Skills Management Bottom Sheet */}
      <AnimatePresence>
        {skillsSheetOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setSkillsSheetOpen(false)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[430px] bg-white rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-floating space-y-3 max-h-[85dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[17px] font-bold text-[#0E0E12]">
                  ApnaNil Skills ({skills.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setSkillsSheetOpen(false)}
                  className="w-8 h-8 rounded-full bg-[#F4F5FA] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSkillsSheetOpen(false);
                  onOpenAddSkill();
                }}
                className="w-full h-10 rounded-xl bg-[#0E0E12] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Create Custom Skill
              </button>

              <div className="space-y-2">
                {skills.map((skill) => (
                  <div
                    key={skill.id}
                    className="rounded-2xl bg-[#F7F8FC] border border-black/[0.04] p-3.5 flex items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-bold text-[#0E0E12] truncate">
                        {skill.name}
                      </p>
                      <p className="text-[12px] text-[#84889C] mt-0.5 line-clamp-2">
                        {skill.description}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {skill.isCustom && (
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteSkill(skill.id);
                            showToast('Deleted');
                          }}
                          aria-label={`Delete ${skill.name}`}
                          className="w-8 h-8 rounded-xl bg-[#FCECF4] text-[#9F1764] flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setSkillsSheetOpen(false);
                          onUseSkillInAi(skill.id);
                        }}
                        className="h-8 px-3 rounded-xl bg-white border border-[#E6E8F2] text-[#0E0E12] text-[12px] font-semibold"
                      >
                        Use
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Clear All Confirmation Modal */}
      <AnimatePresence>
        {clearConfirmOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() =>
              cleaningAction !== 'clear' && setClearConfirmOpen(false)
            }
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[380px] bg-white rounded-[28px] p-5 shadow-floating space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[#9F1764]">
                  <AlertTriangle className="w-5 h-5" />
                  <h3 className="text-[16px] font-bold text-[#0E0E12]">
                    Clear Question Bank?
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={cleaningAction === 'clear'}
                  onClick={() => setClearConfirmOpen(false)}
                  className="w-8 h-8 rounded-full bg-[#F4F5FA] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-[13px] text-[#2B2D38] leading-relaxed">
                Delete all <strong>{filteredBank.length}</strong> questions in{' '}
                <strong>{activeFilterLabel}</strong>? This wipes them cleanly from
                both your device and Firestore.
              </p>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={cleaningAction === 'clear'}
                  onClick={() => setClearConfirmOpen(false)}
                  className="h-11 rounded-2xl bg-[#F4F5FA] text-[#0E0E12] text-[13px] font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={cleaningAction === 'clear'}
                  onClick={handleConfirmClearAll}
                  className="h-11 rounded-2xl bg-[#0B0B0F] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5"
                >
                  {cleaningAction === 'clear' && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  Delete All
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
