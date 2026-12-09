'use client';

import React, { useState, useEffect } from 'react';
import { Play, RefreshCw, Database, Check, Sparkles } from 'lucide-react';
import { Question, QuestionType, TestConfig, TestMode } from '@/types';
import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import { VERIFIED_PYQ_FALLBACK_PACK } from '@/data/verifiedPyqs';
import { MathMarkdown } from './MathMarkdown';

interface TestsHubViewProps {
  questionBank: Question[];
  onStartAiTest: (config: TestConfig) => void;
  onStartPreloadedTest: (config: TestConfig, questions: Question[]) => void;
}

export const TestsHubView: React.FC<TestsHubViewProps> = ({
  questionBank,
  onStartAiTest,
  onStartPreloadedTest,
}) => {
  const [subTab, setSubTab] = useState<'builder' | 'pyqs' | 'bank'>('builder');
  const [mode, setMode] = useState<TestMode>('Subject Test 25Q');
  const [subject, setSubject] = useState('Operating Systems');
  const [topic, setTopic] = useState('All Topics (High-Yield Mix)');
  const [mix, setMix] = useState<QuestionType[]>(['MCQ', 'MSQ', 'NAT']);

  // PYQ Auto-Loader state
  const [pyqs, setPyqs] = useState<Question[]>(VERIFIED_PYQ_FALLBACK_PACK);
  const [pyqSubject, setPyqSubject] = useState('ALL');
  const [pyqYear, setPyqYear] = useState('ALL');
  const [syncingPyqs, setSyncingPyqs] = useState(false);
  const [syncInfo, setSyncInfo] = useState(
    'Verified GATE CSE PYQ pack ready across all 12 subjects'
  );

  const loadPyqs = async (forceSync = false) => {
    setSyncingPyqs(true);
    try {
      const res = await fetch(`/api/pyqs${forceSync ? '?sync=1' : ''}`);
      const data = await res.json();
      if (Array.isArray(data.questions) && data.questions.length > 0) {
        setPyqs(data.questions);
        if (data.sourceInfo) setSyncInfo(data.sourceInfo);
      }
    } catch {
      setSyncInfo('Using curated verified PYQ fallback pack.');
    } finally {
      setSyncingPyqs(false);
    }
  };

  useEffect(() => {
    loadPyqs(false);
  }, []);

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

  const filteredPyqs = pyqs.filter((q) => {
    if (pyqSubject !== 'ALL' && q.subject !== pyqSubject) return false;
    if (pyqYear !== 'ALL' && String(q.year || '') !== pyqYear) return false;
    return true;
  });

  const uniqueYears = Array.from(
    new Set(pyqs.map((q) => q.year).filter((y): y is number => Boolean(y)))
  ).sort((a, b) => b - a);

  return (
    <div className="pb-28 md:pb-10 space-y-4">
      <header className="pt-2">
        <h1 className="text-[22px] font-extrabold tracking-tight text-[#0E0E12]">
          GATE CSE 2027 Test Arena
        </h1>
        <p className="text-[12.5px] text-[#84889C]">
          Parallel 5Q AI mocks, Open-Source Verified PYQs, and Zero-API Bank Drills
        </p>
      </header>

      {/* Pill Switcher */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        {[
          { id: 'builder', label: 'AI Test Builder' },
          { id: 'pyqs', label: `Verified PYQs (${pyqs.length})` },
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

      {subTab === 'pyqs' && (
        <div className="space-y-3">
          <div className="swiss-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p className="text-[14px] font-bold text-[#0E0E12]">
                  Open-Source GATE CSE PYQ Loader
                </p>
                <p className="text-[11.5px] text-[#84889C]">{syncInfo}</p>
              </div>
              <button
                type="button"
                disabled={syncingPyqs}
                onClick={() => loadPyqs(true)}
                className="h-9 px-3.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[12px] font-bold flex items-center gap-1.5"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${syncingPyqs ? 'animate-spin' : ''}`}
                />
                Sync Open-Source PYQs
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={pyqSubject}
                onChange={(e) => setPyqSubject(e.target.value)}
                className="h-10 px-3 rounded-[14px] bg-[#F4F5FA] text-[12.5px] font-semibold text-[#0E0E12] outline-none"
              >
                <option value="ALL">All 12 Subjects</option>
                {GATE_CSE_2027_SUBJECTS.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>

              <select
                value={pyqYear}
                onChange={(e) => setPyqYear(e.target.value)}
                className="h-10 px-3 rounded-[14px] bg-[#F4F5FA] text-[12.5px] font-semibold text-[#0E0E12] outline-none"
              >
                <option value="ALL">All Years</option>
                {uniqueYears.map((y) => (
                  <option key={y} value={String(y)}>
                    GATE {y}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={filteredPyqs.length === 0}
              onClick={() =>
                onStartPreloadedTest(
                  {
                    mode: 'Verified PYQ Test',
                    title: `Verified PYQ Drill (${filteredPyqs.length}Q)`,
                    subject: pyqSubject === 'ALL' ? 'Mixed PYQs' : pyqSubject,
                    topic: pyqYear === 'ALL' ? '2014–2023 Official Keys' : `GATE ${pyqYear}`,
                    questionCount: filteredPyqs.length,
                    questionMix: ['MCQ', 'MSQ', 'NAT'],
                    durationMinutes: Math.max(15, filteredPyqs.length * 2),
                  },
                  filteredPyqs
                )
              }
              className="w-full h-11 rounded-full bg-[#0B0B0F] text-white text-[13px] font-semibold flex items-center justify-center gap-2 disabled:opacity-40"
            >
              <Play className="w-4 h-4 fill-white" />
              Launch Verified PYQ CBT Test ({filteredPyqs.length} Qs)
            </button>
          </div>

          <div className="space-y-2.5">
            {filteredPyqs.slice(0, 10).map((q) => (
              <div key={q.id} className="swiss-card p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#FCECF4] text-[#9F1764] text-[11px] font-bold">
                    GATE {q.year} {q.paperSet || ''} {q.questionNumber || ''}
                  </span>
                  <span className="text-[11px] font-semibold text-[#84889C]">
                    {q.subject} • {q.type} (+{q.marks})
                  </span>
                </div>
                <MathMarkdown content={q.question} className="text-[13px]" />
              </div>
            ))}
          </div>
        </div>
      )}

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
