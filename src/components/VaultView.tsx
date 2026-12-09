'use client';

import React, { useState } from 'react';
import {
  Trash2,
  Plus,
  Sparkles,
  RotateCcw,
  BookOpen,
  MessageSquare,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { AISkill, Question, SavedNote, TestAttempt } from '@/types';
import { isKeyPendingQuestion, isQuestionCorrect } from '@/lib/scoring';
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
  const [section, setSection] = useState<'history' | 'bank' | 'notes' | 'skills'>(
    'history'
  );
  const [bankFilter, setBankFilter] = useState<'ALL' | 'VERIFIED_PYQ' | 'APNANIL_AI'>(
    'ALL'
  );

  const submittedTests = tests.filter((t) => t.status !== 'in_progress');
  const filteredBank = questionBank.filter((q) =>
    bankFilter === 'ALL' ? true : q.source === bankFilter
  );

  return (
    <div className="pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-10 space-y-4">
      <header className="pt-2">
        <h1 className="text-[22px] font-extrabold tracking-tight text-[#0E0E12]">
          Revision Vault
        </h1>
        <p className="text-[12.5px] text-[#84889C]">
          Past test reports, auto-saved question bank, trap notes &amp; custom skills
        </p>
      </header>

      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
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
            className={`h-9 px-3.5 rounded-full text-[12.5px] font-semibold shrink-0 transition-colors ${
              section === tab.id
                ? 'bg-[#0B0B0F] text-white'
                : 'bg-white text-[#2B2D38] border border-black/[0.06]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {section === 'history' && (
        <div className="space-y-2.5">
          {submittedTests.length === 0 ? (
            <div className="swiss-card p-6 text-center text-[13px] text-[#84889C]">
              No completed tests yet. Submit a mock or timed PYQ test to see your review history here.
            </div>
          ) : (
            submittedTests.map((attempt) => {
            const isEvaluating = attempt.evaluationStatus === 'evaluating';
            const isActivelyRunning = Boolean(evaluatingTestIds?.has(attempt.id));
            const evalDone = attempt.evaluatedCount ?? 0;
            const evalTotal = attempt.totalToEvaluate ?? attempt.totalQuestions;
            const wrongCount = attempt.questions.filter(
              (q) => !isKeyPendingQuestion(q) && !isQuestionCorrect(q, attempt.answers[q.id])
            ).length;
            return (
              <div
                key={attempt.id}
                className="swiss-card p-4 flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap"
              >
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
                      <span className="px-2 py-0.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[10.5px] font-bold flex items-center gap-1 animate-pulse">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Checking {evalDone}/{evalTotal}...
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-[#E7F8EE] text-[#177A48] text-[10.5px] font-bold">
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

                <div className="flex items-center gap-1.5 shrink-0">
                  {isEvaluating && !isActivelyRunning && onResumeEvaluation && (
                    <button
                      type="button"
                      onClick={() => onResumeEvaluation(attempt)}
                      className="h-8 px-3 rounded-full bg-[#0B0B0F] text-white text-[11.5px] font-bold flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Resume
                    </button>
                  )}
                  {!isEvaluating && wrongCount > 0 && (
                    <button
                      type="button"
                      onClick={() => onRetakeWrong(attempt)}
                      className="h-8 px-3 rounded-full bg-[#FCECF4] text-[#9F1764] text-[11.5px] font-bold flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Retake ({wrongCount})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenReview(attempt.id)}
                    className="h-8 px-3 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[11.5px] font-bold"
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

      {section === 'bank' && (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: 'All Saved' },
                { id: 'VERIFIED_PYQ', label: 'Verified PYQs' },
                { id: 'APNANIL_AI', label: 'ApnaNil AI Practice' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setBankFilter(f.id)}
                className={`h-8 px-3 rounded-full text-[11.5px] font-bold ${
                  bankFilter === f.id
                    ? 'bg-[#ECECFD] text-[#3A42F8]'
                    : 'bg-white text-[#84889C] border border-black/[0.05]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            {filteredBank.length === 0 ? (
              <div className="swiss-card p-6 text-center text-[13px] text-[#84889C]">
                Your question bank is empty. Bookmark PYQs or generate custom tests to save questions here automatically.
              </div>
            ) : (
              filteredBank.map((q) => (
              <div key={q.id} className="swiss-card p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      q.source === 'VERIFIED_PYQ'
                        ? 'bg-[#FCECF4] text-[#9F1764]'
                        : 'bg-[#EBF4FF] text-[#3A42F8]'
                    }`}
                  >
                    {q.source === 'VERIFIED_PYQ' && q.year
                      ? `Verified PYQ ${q.year}`
                      : 'ApnaNil AI Practice'}
                  </span>
                  <span className="text-[11px] font-semibold text-[#84889C]">
                    {q.subject} • {q.type} (+{q.marks})
                  </span>
                </div>

                <MathMarkdown
                  content={q.question}
                  isHtml={q.source === 'VERIFIED_PYQ' ? true : undefined}
                  className="text-[13px]"
                />

                <div className="rounded-[14px] bg-[#F4F5FA] p-2.5 text-[12px] space-y-0.5">
                  <span className="font-bold text-[#0E0E12] block">Trap:</span>
                  <MathMarkdown content={q.gateTrap} className="text-[12px]" />
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => onAskQuestionInAi(q)}
                    className="h-8 px-3 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[11.5px] font-bold flex items-center gap-1"
                  >
                    <MessageSquare className="w-3 h-3" />
                    Ask ApnaNil About This Q
                  </button>
                </div>
              </div>
            ))
            )}
          </div>
        </div>
      )}

      {section === 'notes' && (
        <div className="space-y-2.5">
          {notes.length === 0 ? (
            <div className="swiss-card p-6 text-center text-[13px] text-[#84889C]">
              No saved notes or trap cards yet. Save notes directly from ApnaNil AI or solved PYQs.
            </div>
          ) : (
            notes.map((n) => (
            <div key={n.id} className="swiss-card p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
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
                  onClick={() => onDeleteNote(n.id)}
                  aria-label={`Delete ${n.title}`}
                  className="w-7 h-7 rounded-full bg-[#F4F5FA] hover:bg-[#FCECF4] text-[#84889C] hover:text-[#9F1764] flex items-center justify-center"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <h3 className="text-[14.5px] font-bold text-[#0E0E12] flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-[#3A42F8]" />
                {n.title}
              </h3>

              <MathMarkdown content={n.content} className="text-[13px]" />
            </div>
          ))
          )}
        </div>
      )}

      {section === 'skills' && (
        <div className="space-y-2.5">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onOpenAddSkill}
              className="h-9 px-4 rounded-full bg-[#0B0B0F] text-white text-[12.5px] font-semibold flex items-center gap-1.5"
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
                <div className="flex items-center gap-2">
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
                    onClick={() => onDeleteSkill(skill.id)}
                    aria-label={`Delete ${skill.name}`}
                    className="w-8 h-8 rounded-full bg-[#FCECF4] text-[#9F1764] flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onUseSkillInAi(skill.id)}
                  className="h-8 px-3 rounded-full bg-[#0B0B0F] text-white text-[12px] font-semibold flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" />
                  Open
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
