'use client';

import React, { useState } from 'react';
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
} from 'lucide-react';
import { AISkill, Question, SavedNote, TestAttempt } from '@/types';
import { isKeyPendingQuestion, isQuestionCorrect } from '@/lib/scoring';
import { useBackgroundJobs } from '@/context/BackgroundJobsContext';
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
}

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
}) => {
  const {
    discardTestAttempt,
    deleteBankQuestion,
    dedupeQuestionBank,
    clearQuestionBank,
  } = useBackgroundJobs();

  const [section, setSection] = useState<'history' | 'bank' | 'notes' | 'skills'>(
    'history'
  );
  const [bankFilter, setBankFilter] = useState<
    'ALL' | 'VERIFIED_PYQ' | 'APNANIL_AI'
  >('ALL');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [cleaningAction, setCleaningAction] = useState<'dedupe' | 'clear' | null>(
    null
  );
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 2400);
  };

  const submittedTests = tests.filter((t) => t.status !== 'in_progress');
  const filteredBank = questionBank.filter((q) =>
    bankFilter === 'ALL' ? true : q.source === bankFilter
  );

  const filterLabel =
    bankFilter === 'ALL'
      ? 'All Saved'
      : bankFilter === 'VERIFIED_PYQ'
        ? 'Verified PYQs'
        : 'ApnaNil AI Practice';

  const handleRemoveDuplicates = async () => {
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
    <div className="pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-10 space-y-4 max-w-full min-w-0">
      <header className="pt-2">
        <h1 className="text-[22px] font-extrabold tracking-tight text-[#0E0E12]">
          Revision Vault
        </h1>
        <p className="text-[12.5px] text-[#84889C]">
          Past test reports, auto-saved question bank, trap notes &amp; custom skills
        </p>
      </header>

      {toastMsg && (
        <div className="rounded-[16px] bg-[#E7F8EE] border border-[#177A48]/15 px-3.5 py-2 text-[#177A48] text-[12px] font-bold flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Edge-to-edge scrolling horizontal section tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar flex-nowrap -mx-4 px-4 after:content-[''] after:w-2 after:shrink-0">
        {[
          { id: 'history', label: `History (${submittedTests.length})` },
          { id: 'bank', label: `Question Bank (${questionBank.length})` },
          { id: 'notes', label: `Notes & Traps (${notes.length})` },
          { id: 'skills', label: `Skills (${skills.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSection(tab.id as typeof section)}
            className={`h-9 px-3.5 rounded-full text-[12.5px] font-semibold shrink-0 whitespace-nowrap transition-colors ${
              section === tab.id
                ? 'bg-[#0B0B0F] text-white'
                : 'bg-white text-[#2B2D38] border border-black/[0.06]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 1. History Section (with individual delete) */}
      {section === 'history' && (
        <div className="space-y-2.5 min-w-0">
          {submittedTests.length === 0 ? (
            <div className="swiss-card p-6 text-center text-[13px] text-[#84889C]">
              No completed tests yet. Submit a mock or timed PYQ test to see your
              review history here.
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
                <div key={attempt.id} className="swiss-card p-4 space-y-2.5 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenReview(attempt.id)}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-[14.5px] font-bold text-[#0E0E12] truncate">
                          {attempt.title}
                        </p>
                        {isEvaluating ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[10.5px] font-bold inline-flex items-center gap-1 animate-pulse whitespace-nowrap">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Checking {evalDone}/{evalTotal}...
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-[#E7F8EE] text-[#177A48] text-[10.5px] font-bold whitespace-nowrap">
                            Result Ready • Score {attempt.score}/{attempt.maxScore}
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] text-[#84889C] mt-0.5 tabular-nums">
                        {isEvaluating
                          ? `Evaluating answers in background • ${attempt.totalQuestions} Qs`
                          : `Accuracy ${attempt.accuracy}% • ${attempt.totalQuestions} Qs`}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        await discardTestAttempt(attempt.id);
                        showToast('Deleted');
                      }}
                      aria-label={`Delete ${attempt.title}`}
                      className="w-8 h-8 rounded-full bg-[#F4F5FA] hover:bg-[#FCECF4] text-[#84889C] hover:text-[#9F1764] flex items-center justify-center shrink-0 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {isEvaluating && !isActivelyRunning && onResumeEvaluation && (
                      <button
                        type="button"
                        onClick={() => onResumeEvaluation(attempt)}
                        className="h-9 px-3 rounded-full bg-[#0B0B0F] text-white text-[11.5px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Resume
                      </button>
                    )}
                    {!isEvaluating && wrongCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onRetakeWrong(attempt)}
                        className="h-9 px-3 rounded-full bg-[#FCECF4] text-[#9F1764] text-[11.5px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Retake ({wrongCount})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenReview(attempt.id)}
                      className="h-9 px-3.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[11.5px] font-bold whitespace-nowrap"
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

      {/* 2. Question Bank Section (with Delete, Remove Duplicates & Clear All) */}
      {section === 'bank' && (
        <div className="space-y-3 min-w-0">
          {/* Edge-to-edge Filter Pills */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar flex-nowrap -mx-4 px-4 after:content-[''] after:w-2 after:shrink-0">
            {(
              [
                { id: 'ALL', label: `All Saved (${questionBank.length})` },
                {
                  id: 'VERIFIED_PYQ',
                  label: `Verified PYQs (${
                    questionBank.filter((q) => q.source === 'VERIFIED_PYQ').length
                  })`,
                },
                {
                  id: 'APNANIL_AI',
                  label: `ApnaNil AI Practice (${
                    questionBank.filter((q) => q.source === 'APNANIL_AI').length
                  })`,
                },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setBankFilter(f.id)}
                className={`h-9 px-3.5 rounded-full text-[12px] font-bold shrink-0 whitespace-nowrap transition-colors ${
                  bankFilter === f.id
                    ? 'bg-[#ECECFD] text-[#3A42F8]'
                    : 'bg-white text-[#84889C] border border-black/[0.05]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Cleanup Action Row */}
          {questionBank.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={Boolean(cleaningAction)}
                onClick={handleRemoveDuplicates}
                className="h-9 px-3.5 rounded-full bg-white border border-black/[0.06] text-[12px] font-semibold text-[#0E0E12] hover:bg-[#ECECFD] inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                {cleaningAction === 'dedupe' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3A42F8]" />
                ) : (
                  <CopyX className="w-3.5 h-3.5 text-[#3A42F8]" />
                )}
                Remove Duplicates
              </button>

              {filteredBank.length > 0 && (
                <button
                  type="button"
                  disabled={Boolean(cleaningAction)}
                  onClick={() => setClearConfirmOpen(true)}
                  className="h-9 px-3.5 rounded-full bg-[#FCECF4] text-[#9F1764] text-[12px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear All ({filteredBank.length})
                </button>
              )}
            </div>
          )}

          <div className="space-y-2.5 min-w-0">
            {filteredBank.length === 0 ? (
              <div className="swiss-card p-6 text-center text-[13px] text-[#84889C]">
                Your question bank is empty. Bookmark PYQs or generate custom tests
                to save questions here automatically.
              </div>
            ) : (
              filteredBank.map((q) => (
                <div key={q.id} className="swiss-card p-4 space-y-2.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${
                          q.source === 'VERIFIED_PYQ'
                            ? 'bg-[#FCECF4] text-[#9F1764]'
                            : 'bg-[#EBF4FF] text-[#3A42F8]'
                        }`}
                      >
                        {q.source === 'VERIFIED_PYQ' && q.year
                          ? `Verified PYQ ${q.year}`
                          : 'ApnaNil AI Practice'}
                      </span>
                      <span className="text-[11px] font-semibold text-[#84889C] truncate">
                        {q.subject} • {q.type} (+{q.marks})
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        await deleteBankQuestion(q.id);
                        showToast('Deleted');
                      }}
                      aria-label="Delete saved question"
                      className="w-8 h-8 rounded-full bg-[#F4F5FA] hover:bg-[#FCECF4] text-[#84889C] hover:text-[#9F1764] flex items-center justify-center shrink-0 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <MathMarkdown
                    content={q.question}
                    isHtml={q.source === 'VERIFIED_PYQ' ? true : undefined}
                    className="text-[13px]"
                  />

                  <div className="rounded-[14px] bg-[#F4F5FA] p-3 text-[12px] space-y-0.5 min-w-0">
                    <span className="font-bold text-[#0E0E12] block">Trap:</span>
                    <MathMarkdown content={q.gateTrap} className="text-[12px]" />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onAskQuestionInAi(q)}
                      className="h-9 px-3.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[12px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      Ask ApnaNil About This Q
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 3. Notes & Traps Section */}
      {section === 'notes' && (
        <div className="space-y-2.5 min-w-0">
          {notes.length === 0 ? (
            <div className="swiss-card p-6 text-center text-[13px] text-[#84889C]">
              No saved notes or trap cards yet. Save notes directly from ApnaNil AI
              or solved PYQs.
            </div>
          ) : (
            notes.map((n) => (
              <div key={n.id} className="swiss-card p-4 space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${
                        n.category === 'Trap'
                          ? 'bg-[#FCECF4] text-[#9F1764]'
                          : n.category === 'Formula'
                            ? 'bg-[#ECECFD] text-[#3A42F8]'
                            : 'bg-[#EBF4FF] text-[#2648B8]'
                      }`}
                    >
                      {n.category}
                    </span>
                    <span className="text-[11.5px] font-semibold text-[#84889C] truncate">
                      {n.subject}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onDeleteNote(n.id);
                      showToast('Deleted');
                    }}
                    aria-label={`Delete ${n.title}`}
                    className="w-8 h-8 rounded-full bg-[#F4F5FA] hover:bg-[#FCECF4] text-[#84889C] hover:text-[#9F1764] flex items-center justify-center shrink-0 transition-colors"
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

      {/* 4. Skills Section */}
      {section === 'skills' && (
        <div className="space-y-2.5 min-w-0">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onOpenAddSkill}
              className="h-9 px-4 rounded-full bg-[#0B0B0F] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add Custom Skill
            </button>
          </div>

          {skills.map((skill) => (
            <div
              key={skill.id}
              className="swiss-card p-4 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[11px] font-bold">
                    {skill.name}
                  </span>
                  {skill.isCustom && (
                    <span className="text-[11px] text-[#84889C]">Custom</span>
                  )}
                </div>
                <p className="text-[13px] font-semibold text-[#0E0E12] mt-1.5">
                  {skill.description}
                </p>
                <p className="text-[11.5px] text-[#84889C] mt-0.5 line-clamp-2">
                  {skill.prompt}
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
                    className="w-8 h-8 rounded-full bg-[#FCECF4] text-[#9F1764] flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onUseSkillInAi(skill.id)}
                  className="h-9 px-3 rounded-full bg-[#0B0B0F] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Sparkles className="w-3 h-3" />
                  Open
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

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
                <strong>{filterLabel}</strong>? This wipes them cleanly from both
                your device and Firestore.
              </p>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={cleaningAction === 'clear'}
                  onClick={() => setClearConfirmOpen(false)}
                  className="h-11 rounded-full bg-[#F4F5FA] text-[#0E0E12] text-[13px] font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={cleaningAction === 'clear'}
                  onClick={handleConfirmClearAll}
                  className="h-11 rounded-full bg-[#0B0B0F] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5"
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
