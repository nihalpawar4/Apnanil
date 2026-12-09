import { NextRequest, NextResponse } from 'next/server';
import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import { VERIFIED_PYQ_FALLBACK_PACK } from '@/data/verifiedPyqs';
import { sanitizeAndParseJson } from '@/lib/jsonRepair';
import { Question, QuestionType, TestDifficulty } from '@/types';

export const runtime = 'nodejs';

interface GenerateBatchBody {
  mode: string;
  subject: string;
  topic: string;
  selectedTopics?: string[];
  customTopic?: string;
  difficulty?: TestDifficulty;
  mix: QuestionType[];
  batchIndex: number;
  batchSize: number;
}

interface RawAiQuestion {
  id?: string;
  type?: string;
  subject?: string;
  topic?: string;
  marks?: number;
  question?: string;
  options?: string[];
  correctAnswer?: string | string[];
  natRange?: { min?: number; max?: number };
  explanation?: string;
  wrongOptionReasons?: string | Record<string, string>;
  gateTrap?: string;
  shortcutFormula?: string;
  mermaidCode?: string;
}

function normalizeEndpoint(baseUrl: string): string {
  const clean = (baseUrl || 'https://api.subq.ai/v1').trim().replace(/\/+$/, '');
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`;
}

function normalizeAiQuestion(
  raw: RawAiQuestion,
  fallbackSubject: string,
  fallbackTopic: string,
  batchIndex: number,
  idx: number
): Question {
  const rawType = String(raw.type || 'MCQ').toUpperCase();
  const type: QuestionType =
    rawType === 'MSQ' || rawType === 'NAT' ? rawType : 'MCQ';
  const marks: 1 | 2 = raw.marks === 1 ? 1 : 2;

  const cleanOptions =
    type === 'NAT'
      ? undefined
      : Array.isArray(raw.options) && raw.options.length >= 4
        ? raw.options.slice(0, 4).map(String)
        : ['Option A', 'Option B', 'Option C', 'Option D'];

  const correctAnswer =
    type === 'MSQ'
      ? Array.isArray(raw.correctAnswer)
        ? raw.correctAnswer.map((s) => String(s).trim().toUpperCase())
        : [String(raw.correctAnswer || 'A').trim().toUpperCase()]
      : String(raw.correctAnswer ?? (type === 'NAT' ? '0' : 'A')).trim();

  const natRange =
    type === 'NAT' &&
    raw.natRange &&
    typeof raw.natRange.min === 'number' &&
    typeof raw.natRange.max === 'number'
      ? { min: raw.natRange.min, max: raw.natRange.max }
      : undefined;

  return {
    id: `ai-${Date.now()}-b${batchIndex}-q${idx + 1}`,
    type,
    subject: raw.subject || fallbackSubject,
    topic: raw.topic || fallbackTopic,
    marks,
    question: String(raw.question || 'Evaluate the GATE CSE problem carefully.'),
    options: cleanOptions,
    correctAnswer,
    natRange,
    explanation: String(raw.explanation || 'Step-by-step mathematical derivation.'),
    wrongOptionReasons:
      raw.wrongOptionReasons ||
      'Verify boundary conditions, quantifier scope, and units carefully.',
    gateTrap: String(raw.gateTrap || 'Verify boundary conditions and units first.'),
    shortcutFormula: String(
      raw.shortcutFormula || 'Check standard theorem preconditions.'
    ),
    mermaidCode: raw.mermaidCode ? String(raw.mermaidCode) : undefined,
    source: 'APNANIL_AI',
    createdAt: new Date().toISOString(),
  };
}

function buildOfflinePracticeBatch(
  subject: string,
  mix: QuestionType[],
  batchIndex: number,
  batchSize: number,
  customTopic?: string
): Question[] {
  const bySubject =
    subject === 'All Subjects (Full Mock)'
      ? VERIFIED_PYQ_FALLBACK_PACK
      : VERIFIED_PYQ_FALLBACK_PACK.filter(
          (q) => q.subject.toLowerCase() === subject.toLowerCase()
        );
  const pool = (bySubject.length > 0 ? bySubject : VERIFIED_PYQ_FALLBACK_PACK).filter(
    (q) => mix.includes(q.type)
  );
  const effective = pool.length > 0 ? pool : VERIFIED_PYQ_FALLBACK_PACK;

  return Array.from({ length: batchSize }, (_, i) => {
    const base = effective[(batchIndex * 5 + i) % effective.length];
    return {
      ...base,
      id: `practice-${Date.now()}-b${batchIndex}-q${i + 1}`,
      topic: customTopic?.trim() ? `${customTopic.trim()} (${base.topic})` : base.topic,
      source: 'APNANIL_AI',
      year: undefined,
      paperSet: undefined,
      questionNumber: undefined,
      gateOverflowLink: undefined,
    };
  });
}

function describeDifficulty(difficulty: TestDifficulty): string {
  switch (difficulty) {
    case 'Fundamentals':
      return 'Level 1 Fundamentals: crystal-clear conceptual checks and direct single-concept numericals.';
    case 'GATE Standard':
      return 'Level 2 GATE Standard: authentic IIT Madras GATE CSE exam difficulty with typical trap distractors.';
    case 'Hard / Tricky':
      return 'Level 3 Hard / Tricky: multi-concept synthesis, subtle edge cases, and high-trap MSQ/NAT items.';
    case 'IIT Tough (AIR 1–10)':
      return 'Level 4 IIT Tough (AIR 1–10): elite rank-decider problems requiring deep first-principles reasoning.';
    default:
      return 'Mixed: balanced real GATE CSE paper difficulty across 1-mark and 2-mark questions.';
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as GenerateBatchBody;
    const {
      mode = 'Subject-Wise',
      subject = 'Operating Systems',
      topic = 'All Topics',
      selectedTopics = [],
      customTopic = '',
      difficulty = 'GATE Standard',
      mix = ['MCQ', 'MSQ', 'NAT'],
      batchIndex = 0,
      batchSize = 5,
    } = body;

    // Exact requested count per batch, strictly <= 5
    const exactCount = Math.min(5, Math.max(1, Number(batchSize) || 1));

    const apiKey = (process.env.SUBQ_API_KEY || '').trim();
    const baseUrl = (process.env.SUBQ_BASE_URL || 'https://api.subq.ai/v1').trim();
    const model = (process.env.SUBQ_MODEL || 'subq-savant-1.4').trim();

    if (!apiKey) {
      return NextResponse.json({
        questions: buildOfflinePracticeBatch(
          subject,
          mix,
          batchIndex,
          exactCount,
          customTopic
        ),
        fallback: true,
      });
    }

    const subObj = GATE_CSE_2027_SUBJECTS.find((s) => s.name === subject);
    const syllabusScope = subObj
      ? subObj.topics.join(', ')
      : GATE_CSE_2027_SUBJECTS.map((s) => `${s.name} (${s.weightage})`).join('; ');

    const focusedTopics = [
      ...(selectedTopics || []),
      ...(customTopic?.trim() ? [`Custom Focus: ${customTopic.trim()}`] : []),
    ];
    const topicInstruction =
      focusedTopics.length > 0 ? focusedTopics.join('; ') : topic;

    const systemPrompt = `You are an IIT Madras GATE CSE 2027 question setter.
Generate ONLY a valid JSON array of EXACTLY ${exactCount} original GATE CSE practice question(s).
NEVER generate more or fewer than ${exactCount} item(s).
NEVER invent PYQ years or paper numbers; every item is original ApnaNil AI practice.
Escape all JSON backslashes cleanly (e.g. "\\\\frac{a}{b}", "\\\\theta", "\\\\Sigma", "\\\\log", "\\\\times").
Strict JSON schema per item:
{
  "id": "string",
  "type": "MCQ" | "MSQ" | "NAT",
  "subject": "string",
  "topic": "string",
  "marks": 1 | 2,
  "question": "Markdown + KaTeX ($...$, $$...$$) problem statement",
  "options": ["Option A text", "Option B text", "Option C text", "Option D text"] (omit for NAT),
  "correctAnswer": "A" | ["A","C"] | "42.5",
  "natRange": {"min": 42.4, "max": 42.6} (only for NAT),
  "explanation": "Complete step-by-step KaTeX derivation",
  "wrongOptionReasons": {"A": "Why A is wrong/correct", "B": "Why B fails", "C": "Why C fails", "D": "Why D fails"} (or common NAT error explanation string for NAT),
  "gateTrap": "1-2 sentence GATE examiner trap warning",
  "shortcutFormula": "Faster solving trick + when the shortcut is safe vs dangerous",
  "source": "APNANIL_AI"
}`;

    const userPrompt = `Batch #${batchIndex + 1} — Generate EXACTLY ${exactCount} question(s).
Mode: ${mode}
Subject: ${subject}
Topic Scope: ${topicInstruction}
Difficulty Level: ${describeDifficulty(difficulty)}
Allowed Formats: ${mix.join(', ')}
IIT Madras Syllabus Scope: ${syllabusScope}`;

    const endpoint = normalizeEndpoint(baseUrl);

    for (let attempt = 0; attempt < 3; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 24000);
      try {
        // SubQ reasoning model requirement: omit temperature, top_p, frequency_penalty, presence_penalty
        const response = await fetch(endpoint, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
          }),
        });
        clearTimeout(timeout);

        if (response.status === 429 || response.status >= 500) {
          await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)));
          continue;
        }
        if (!response.ok) {
          const errDetail = await response.text().catch(() => '');
          throw new Error(`HTTP ${response.status}: ${errDetail.slice(0, 120)}`);
        }

        const json = await response.json();
        const raw = json?.choices?.[0]?.message?.content || '';
        const parsed = sanitizeAndParseJson<RawAiQuestion[]>(raw);
        if (!Array.isArray(parsed) || parsed.length === 0) {
          throw new Error('Malformed JSON array');
        }

        const normalized = parsed
          .slice(0, exactCount)
          .map((item, idx) =>
            normalizeAiQuestion(
              item,
              subject,
              customTopic?.trim() || selectedTopics?.[0] || topic,
              batchIndex,
              idx
            )
          );

        return NextResponse.json({ questions: normalized, fallback: false });
      } catch {
        clearTimeout(timeout);
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 450 * Math.pow(2, attempt)));
        }
      }
    }

    return NextResponse.json({
      questions: buildOfflinePracticeBatch(
        subject,
        mix,
        batchIndex,
        exactCount,
        customTopic
      ),
      fallback: true,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Generate test error' },
      { status: 500 }
    );
  }
}
