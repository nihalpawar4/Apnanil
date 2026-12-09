'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Play,
  RefreshCw,
  Database,
  Check,
  Sparkles,
  Search,
  ExternalLink,
  Bookmark,
  MessageSquare,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from 'lucide-react';
import { Question, QuestionType, TestConfig, TestMode } from '@/types';
import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import {
  GateRPyqItem,
  gaterItemToExamQuestion,
  loadGateRPyqs,
} from '@/lib/pyqLoader';
import { MathContent } from './MathContent';

interface TestsHubViewProps {
  questionBank: Question[];
  initialSubTab?: 'builder' | 'pyqs' | 'bank';
  onStartAiTest: (config: TestConfig) => void;
  onStartPreloadedTest: (config: TestConfig, questions: Question[]) => void;
  onAskPyqInAi: (pyq: GateRPyqItem) => void;
  onBookmarkPyq: (question: Question) => void;
}

const PAGE_SIZE = 15;

export const TestsHubView: React.FC<TestsHubViewProps> = ({
  questionBank,
  initialSubTab = 'pyqs',
  onStartAiTest,
  onStartPreloadedTest,
  onAskPyqInAi,
  onBookmarkPyq,
}) => {
  const [subTab, setSubTab] = useState<'builder' | 'pyqs' | 'bank'>(initialSubTab);
  const [mode, setMode] = useState<TestMode>('Subject Test 25Q');
  const [subject, setSubject] = useState('Operating Systems');
  const [topic, setTopic] = useState('All Topics (High-Yield Mix)');
  const [mix, setMix] = useState<QuestionType[]>(['MCQ', 'MSQ', 'NAT']);

  // GateR PYQs state
  const [allPyqs, setAllPyqs] = useState<GateRPyqItem[]>([]);
  const [loadingPyqs, setLoadingPyqs] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [pyqSubject, setPyqSubject] = useState('ALL');
  const [pyqYear, setPyqYear] = useState('ALL');
  const [pyqMarks, setPyqMarks] = useState<'ALL' | '1' | '2'>('ALL');
  const [pyqTopicTag, setPyqTopicTag] = useState('ALL');
  const [page, setPage] = useState(1);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    setBookmarkedIds(new Set(questionBank.map((q) => q.id)));
  }, [questionBank]);

  const fetchPyqBank = async (force = false) => {
    setLoadingPyqs(true);
    try {
      const loaded = await loadGateRPyqs(force);
      setAllPyqs(loaded);
    } finally {
      setLoadingPyqs(false);
    }
  };

  useEffect(() => {
    fetchPyqBank(false);
  }, []);

  const availableYears = useMemo(() => {
    const years = Array.from(new Set(allPyqs.map((q) => q.year).filter(Boolean)));
    return years.sort((a, b) => b - a);
  }, [allPyqs]);

  const availableTopicTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of allPyqs) {
      if (pyqSubject !== 'ALL' && q.subject !== pyqSubject) continue;
      for (const t of q.topicTags) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 80)
      .map(([tag, cnt]) => ({ tag, cnt }));
  }, [allPyqs, pyqSubject]);

  const filteredPyqs = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return allPyqs.filter((item) => {
      if (pyqSubject !== 'ALL' && item.subject !== pyqSubject) return false;
      if (pyqYear !== 'ALL' && String(item.year) !== pyqYear) return false;
      if (pyqMarks !== 'ALL' && String(item.marks) !== pyqMarks) return false;
      if (pyqTopicTag !== 'ALL' && !item.topicTags.includes(pyqTopicTag)) return false;
      if (qLower) {
        const hay = `${item.title} ${item.subject} ${item.topicTags.join(' ')} ${item.stemHtml}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
  }, [allPyqs, pyqSubject, pyqYear, pyqMarks, pyqTopicTag, searchQuery]);

  useEffect(() => {
    setPage(1);
  }, [pyqSubject, pyqYear, pyqMarks, pyqTopicTag, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredPyqs.length / PAGE_SIZE));
  const pagedPyqs = filteredPyqs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const subjectObj = GATE_CSE_2027_SUBJECTS.find((s) => s.name === subject);
  const toggleMix = (t: QuestionType) => {
    setMix((prev) =>
      prev.includes(t)
        ? prev.length > 1
          ? prev.filter((i) => i !== t)
          : prev
        : [...prev, t]
    );
  };

  const count =
    mode === 'Full Mock 65Q' ? 65 : mode === 'Subject Test 25Q' ? 25 : 15;
  const duration =
    mode === 'Full Mock 65Q' ? 180 : mode === 'Subject Test 25Q' ? 60 : 30;

  return (
    <div className="pb-28 md:pb-10 space-y-4 max-w-full min-w-0">
      <header className="pt-2">
        <h1 className="text-[22px] font-extrabold tracking-tight text-[#0E0E12]">
          PYQs &amp; GATE CBT Tests
        </h1>
        <p className="text-[12.5px] text-[#84889C]">
          {allPyqs.length > 0
            ? `${allPyqs.length.toLocaleString()} GateR / GateOverflow PYQs + SubQ Parallel Mock Engine`
            : 'Loading official GateR PYQ archive...'}
        </p>
      </header>

      {/* Sub-Tab Switcher */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        {[
          { id: 'pyqs', label: `PYQ Archive (${allPyqs.length || '...'})` },
          { id: 'builder', label: 'AI Test Builder' },
          { id: 'bank', label: `Saved Bank (${questionBank.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as typeof subTab)}
            className={`h-9 px-3.5 rounded-full text-[12.5px] font-semibold shrink-0 transition-colors ${
              subTab === t.id
                ? 'bg-[#0B0B0F] text-white'
                : 'bg-white text-[#2B2D38] border border-black/[0.06]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. Complete GateR PYQ Browser */}
      {subTab === 'pyqs' && (
        <div className="space-y-3 min-w-0">
          <div className="swiss-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p className="text-[14px] font-bold text-[#0E0E12]">
                  GateR PYQ Explorer ({filteredPyqs.length.toLocaleString()} matching)
                </p>
                <p className="text-[11.5px] text-[#84889C]">
                  IndexedDB cached • Instant filter across all 12 subjects
                </p>
              </div>
              <button
                type="button"
                disabled={loadingPyqs}
                onClick={() => fetchPyqBank(true)}
                className="h-9 px-3.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[12px] font-bold flex items-center gap-1.5"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingPyqs ? 'animate-spin' : ''}`}
                />
                Sync Open-Source PYQs
              </button>
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="w-4 h-4 text-[#84889C] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search keywords, formulas, year, or topic tag..."
                className="w-full h-10 pl-10 pr-3.5 rounded-[14px] bg-[#F4F5FA] text-[13px] text-[#0E0E12] placeholder:text-[#84889C] outline-none"
              />
            </div>

            {/* 4 Filters: Subject (12), Year, Marks (1M/2M), Topic Tag */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <select
                aria-label="Filter by subject"
                value={pyqSubject}
                onChange={(e) => {
                  setPyqSubject(e.target.value);
                  setPyqTopicTag('ALL');
                }}
                className="h-10 px-3 rounded-[14px] bg-[#F4F5FA] text-[12px] font-semibold text-[#0E0E12] outline-none"
              >
                <option value="ALL">All 12 Subjects</option>
                {GATE_CSE_2027_SUBJECTS.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by year"
                value={pyqYear}
                onChange={(e) => setPyqYear(e.target.value)}
                className="h-10 px-3 rounded-[14px] bg-[#F4F5FA] text-[12px] font-semibold text-[#0E0E12] outline-none"
              >
                <option value="ALL">All Years</option>
                {availableYears.map((y) => (
                  <option key={y} value={String(y)}>
                    GATE {y}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by marks"
                value={pyqMarks}
                onChange={(e) => setPyqMarks(e.target.value as 'ALL' | '1' | '2')}
                className="h-10 px-3 rounded-[14px] bg-[#F4F5FA] text-[12px] font-semibold text-[#0E0E12] outline-none"
              >
                <option value="ALL">1M &amp; 2M</option>
                <option value="1">1-Mark Only</option>
                <option value="2">2-Marks Only</option>
              </select>

              <select
                aria-label="Filter by topic tag"
                value={pyqTopicTag}
                onChange={(e) => setPyqTopicTag(e.target.value)}
                className="h-10 px-3 rounded-[14px] bg-[#F4F5FA] text-[12px] font-semibold text-[#0E0E12] outline-none"
              >
                <option value="ALL">All Topic Tags</option>
                {availableTopicTags.map((t) => (
                  <option key={t.tag} value={t.tag}>
                    {t.tag} ({t.cnt})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={filteredPyqs.length === 0}
              onClick={() => {
                const slice = filteredPyqs.slice(0, 25).map(gaterItemToExamQuestion);
                onStartPreloadedTest(
                  {
                    mode: 'Verified PYQ Test',
                    title:
                      pyqSubject === 'ALL'
                        ? `GATE PYQ Timed Test (${slice.length}Q)`
                        : `${pyqSubject} PYQs (${slice.length}Q)`,
                    subject: pyqSubject === 'ALL' ? 'Mixed PYQs' : pyqSubject,
                    topic:
                      pyqYear === 'ALL' ? 'GateR Filtered Archive' : `GATE ${pyqYear}`,
                    questionCount: slice.length,
                    questionMix: ['MCQ', 'MSQ', 'NAT'],
                    durationMinutes: Math.max(15, slice.length * 2),
                  },
                  slice
                );
              }}
              className="w-full h-11 rounded-full bg-[#0B0B0F] text-white text-[13px] font-semibold flex items-center justify-center gap-2 disabled:opacity-40"
            >
              <Play className="w-4 h-4 fill-white" />
              Start Timed PYQ Test ({Math.min(25, filteredPyqs.length)} Qs from filter)
            </button>
          </div>

          {loadingPyqs ? (
            <div className="swiss-card p-8 flex flex-col items-center justify-center text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#3A42F8] mb-2" />
              <p className="text-[13px] font-semibold text-[#0E0E12]">
                Loading 3,158 GateR PYQs...
              </p>
            </div>
          ) : pagedPyqs.length === 0 ? (
            <div className="swiss-card p-6 text-center text-[13px] text-[#84889C]">
              No PYQs match your current filter combination.
            </div>
          ) : (
            <div className="space-y-3 min-w-0">
              {pagedPyqs.map((pyq) => {
                const isSaved = bookmarkedIds.has(pyq.id);
                return (
                  <article
                    key={pyq.id}
                    className="swiss-card p-4 sm:p-5 space-y-3 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#FCECF4] text-[#9F1764] text-[11px] font-bold">
                          GATE {pyq.year}
                          {pyq.paperSet ? ` • ${pyq.paperSet}` : ''}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[11px] font-bold">
                          {pyq.subject}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[#EBF4FF] text-[#2648B8] text-[11px] font-bold">
                          {pyq.type} • {pyq.marks}M
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold text-[#84889C]">
                        {pyq.title}
                      </span>
                    </div>

                    <MathContent content={pyq.stemHtml} />

                    {pyq.optionsHtml && (
                      <div className="grid grid-cols-1 gap-2 pt-1">
                        {pyq.optionsHtml.map((optHtml, i) => {
                          const letter = String.fromCharCode(65 + i);
                          return (
                            <div
                              key={letter}
                              className="rounded-[16px] bg-[#F4F5FA] px-3.5 py-2.5 flex items-start gap-2.5 min-w-0"
                            >
                              <span className="w-6 h-6 rounded-full bg-white text-[11.5px] font-bold text-[#0E0E12] flex items-center justify-center shrink-0 mt-0.5 border border-black/[0.06]">
                                {letter}
                              </span>
                              <div className="flex-1 min-w-0">
                                <MathContent content={optHtml} className="text-[13px]" />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {pyq.topicTags.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {pyq.topicTags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setPyqTopicTag(tag)}
                            className="px-2 py-0.5 rounded-full bg-[#F4F5FA] hover:bg-[#ECECFD] text-[10.5px] font-semibold text-[#84889C] hover:text-[#3A42F8]"
                          >
                            #{tag}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-2 flex-wrap pt-1.5 border-t border-black/[0.05]">
                      {pyq.link && (
                        <a
                          href={pyq.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-3 rounded-full bg-[#F4F5FA] hover:bg-[#ECECFD] text-[11.5px] font-semibold text-[#0E0E12] flex items-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-[#3A42F8]" />
                          Solution / GateOverflow
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => onAskPyqInAi(pyq)}
                        className="h-8 px-3 rounded-full bg-[#0B0B0F] text-white text-[11.5px] font-semibold flex items-center gap-1.5"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Ask ApnaNil AI (8-Point)
                      </button>

                      <button
                        type="button"
                        onClick={() => onBookmarkPyq(gaterItemToExamQuestion(pyq))}
                        className={`h-8 px-3 rounded-full text-[11.5px] font-semibold flex items-center gap-1.5 ml-auto ${
                          isSaved
                            ? 'bg-[#E7F8EE] text-[#177A48]'
                            : 'bg-[#ECECFD] text-[#3A42F8]'
                        }`}
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                        {isSaved ? 'Bookmarked' : 'Bookmark'}
                      </button>
                    </div>
                  </article>
                );
              })}

              {/* Pagination */}
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1));
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="h-10 px-4 rounded-full bg-white border border-black/[0.06] text-[12.5px] font-semibold text-[#0E0E12] flex items-center gap-1 disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Prev
                </button>
                <span className="text-[12px] font-bold text-[#84889C] tabular-nums">
                  Page {page} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => {
                    setPage((p) => Math.min(totalPages, p + 1));
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="h-10 px-4 rounded-full bg-white border border-black/[0.06] text-[12.5px] font-semibold text-[#0E0E12] flex items-center gap-1 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. AI Test Builder */}
      {subTab === 'builder' && (
        <div className="swiss-card p-5 space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'Full Mock 65Q', label: 'Full Mock', sub: '65Q • 180m' },
                { id: 'Subject Test 25Q', label: 'Subject Test', sub: '25Q • 60m' },
                { id: 'Topic Drill 15Q', label: 'Topic Drill', sub: '15Q • 30m' },
              ] as const
            ).map((item) => {
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMode(item.id);
                    if (item.id === 'Full Mock 65Q') {
                      setSubject('All Subjects (Full Mock)');
                      setTopic('Official GATE CSE 2027 Pattern');
                    } else if (subject === 'All Subjects (Full Mock)') {
                      setSubject('Operating Systems');
                      setTopic('All Topics (High-Yield Mix)');
                    }
                  }}
                  className={`p-3 rounded-[18px] border text-left transition-colors ${
                    active
                      ? 'bg-[#0B0B0F] text-white border-[#0B0B0F]'
                      : 'bg-[#F4F5FA] text-[#0E0E12] border-transparent'
                  }`}
                >
                  <p className="text-[13px] font-bold">{item.label}</p>
                  <p
                    className={`text-[11px] mt-0.5 ${
                      active ? 'text-[#FCECF4]' : 'text-[#84889C]'
                    }`}
                  >
                    {item.sub}
                  </p>
                </button>
              );
            })}
          </div>

          {mode !== 'Full Mock 65Q' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                  Subject
                </label>
                <select
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    setTopic('All Topics (High-Yield Mix)');
                  }}
                  className="w-full h-11 px-3.5 rounded-[16px] bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                >
                  {GATE_CSE_2027_SUBJECTS.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name} ({s.weightage})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[12px] font-semibold text-[#84889C] block mb-1">
                  Subtopic
                </label>
                <select
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[16px] bg-[#F4F5FA] text-[13px] font-medium text-[#2B2D38] outline-none"
                >
                  <option value="All Topics (High-Yield Mix)">
                    All Topics (High-Yield Mix)
                  </option>
                  {subjectObj?.topics.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div>
            <label className="text-[12px] font-semibold text-[#84889C] block mb-1.5">
              Question Mix
            </label>
            <div className="flex gap-2">
              {(['MCQ', 'MSQ', 'NAT'] as QuestionType[]).map((t) => {
                const selected = mix.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => toggleMix(t)}
                    className={`flex-1 h-10 rounded-full text-[13px] font-bold flex items-center justify-center gap-1.5 border ${
                      selected
                        ? 'bg-[#ECECFD] text-[#3A42F8] border-[#3A42F8]/25'
                        : 'bg-[#F4F5FA] text-[#84889C] border-transparent'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5" />}
                    {t}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              onStartAiTest({
                mode,
                title:
                  mode === 'Full Mock 65Q'
                    ? 'GATE CSE 2027 Full Mock'
                    : `${subject} (${count}Q)`,
                subject,
                topic,
                questionCount: count,
                questionMix: mix,
                durationMinutes: duration,
              })
            }
            className="w-full h-12 rounded-full bg-[#0B0B0F] text-white font-semibold text-[14px] flex items-center justify-center gap-2"
          >
            <Play className="w-4 h-4 fill-white" />
            Launch Parallel CBT Exam ({count}Q • {duration}m)
          </button>
        </div>
      )}

      {/* 3. Saved Bank */}
      {subTab === 'bank' && (
        <div className="swiss-card p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-full bg-[#EBF4FF] text-[#3A42F8] flex items-center justify-center">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-[#0E0E12]">
                Zero-API Saved Bank Revision Test
              </h2>
              <p className="text-[12px] text-[#84889C]">
                {questionBank.length} questions stored in Firestore Question Bank
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={questionBank.length === 0}
            onClick={() => {
              const slice = questionBank.slice(0, 20);
              onStartPreloadedTest(
                {
                  mode: 'Saved Bank Revision',
                  title: `Saved Bank Revision (${slice.length}Q)`,
                  subject: 'Saved Bank',
                  topic: 'Bookmarked PYQs & AI Practice',
                  questionCount: slice.length,
                  questionMix: ['MCQ', 'MSQ', 'NAT'],
                  durationMinutes: Math.max(12, slice.length * 2),
                },
                slice
              );
            }}
            className="w-full h-11 rounded-full bg-[#0B0B0F] text-white text-[13.5px] font-semibold flex items-center justify-center gap-2 disabled:opacity-40"
          >
            <Sparkles className="w-4 h-4" />
            Start Zero-Cost Revision Test ({Math.min(20, questionBank.length)} Qs)
          </button>
        </div>
      )}
    </div>
  );
};
