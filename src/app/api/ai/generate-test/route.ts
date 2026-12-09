import { NextRequest, NextResponse } from 'next/server';
import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import { VERIFIED_PYQ_FALLBACK_PACK } from '@/data/verifiedPyqs';
import { sanitizeAndParseQuestionArray } from '@/lib/jsonRepair';
import {
  createUniqueQuestionId,
  isDuplicateQuestionStem,
} from '@/lib/questionDedupe';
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
  testId?: string;
  startNumber?: number;
  avoidStems?: string[];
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
  testId: string,
  zeroBasedIndex: number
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
    id: createUniqueQuestionId(testId, zeroBasedIndex),
    questionNumber: String(zeroBasedIndex + 1),
    type,
    subject: raw.subject || fallbackSubject,
    topic: raw.topic || fallbackTopic,
    marks,
    question: String(raw.question || '').trim(),
    options: cleanOptions,
    correctAnswer,
    natRange,
    explanation: String(
      raw.explanation || 'Apply first-principles GATE CSE derivation cleanly.'
    ),
    wrongOptionReasons:
      raw.wrongOptionReasons ||
      'Verify boundary conditions, quantifier scope, and units.',
    gateTrap: String(raw.gateTrap || 'Verify units and boundary constraints.'),
    shortcutFormula: String(
      raw.shortcutFormula || 'Check standard theorem preconditions.'
    ),
    mermaidCode: raw.mermaidCode ? String(raw.mermaidCode) : undefined,
    source: 'APNANIL_AI',
    createdAt: new Date().toISOString(),
  };
}

/**
 * Strictly non-cloning unique fallback selector used ONLY when SUBQ_API_KEY is absent.
 * Never clones/repeats questions[0] or reuses stems already in usedStems.
 */
function buildStrictUniqueFallback(
  subject: string,
  mix: QuestionType[],
  needed: number,
  usedStems: string[],
  testId: string,
  startZeroIndex: number,
  customTopic?: string
): Question[] {
  const bySubject =
    subject === 'All Subjects (Full Mock)'
      ? VERIFIED_PYQ_FALLBACK_PACK
      : [
          ...VERIFIED_PYQ_FALLBACK_PACK.filter(
            (q) => q.subject.toLowerCase() === subject.toLowerCase()
          ),
          ...VERIFIED_PYQ_FALLBACK_PACK.filter(
            (q) => q.subject.toLowerCase() !== subject.toLowerCase()
          ),
        ];

  const mixFiltered = bySubject.filter((q) => mix.includes(q.type));
  const pool = [...mixFiltered, ...bySubject.filter((q) => !mix.includes(q.type))];

  const out: Question[] = [];
  for (const base of pool) {
    if (out.length >= needed) break;
    if (isDuplicateQuestionStem(base.question, usedStems, 0.65)) continue;

    usedStems.push(base.question);
    const idx = startZeroIndex + out.length;
    out.push({
      ...base,
      id: createUniqueQuestionId(testId, idx),
      questionNumber: String(idx + 1),
      topic: customTopic?.trim() ? `${customTopic.trim()} (${base.topic})` : base.topic,
      source: 'APNANIL_AI',
      year: undefined,
      paperSet: undefined,
      gateOverflowLink: undefined,
      createdAt: new Date().toISOString(),
    });
  }
  return out;
}

function describeDifficulty(difficulty: TestDifficulty): string {
  switch (difficulty) {
    case 'Fundamentals':
      return 'Level 1 Fundamentals: clear conceptual checks and direct numericals.';
    case 'GATE Standard':
      return 'Level 2 GATE Standard: authentic IIT Madras GATE CSE exam difficulty.';
    case 'Hard / Tricky':
      return 'Level 3 Hard / Tricky: multi-concept synthesis and subtle edge cases.';
    case 'IIT Tough (AIR 1–10)':
      return 'Level 4 IIT Tough (AIR 1–10): elite rank-decider problems.';
    default:
      return 'Mixed: balanced 1-mark and 2-mark GATE CSE distribution.';
  }
}

function buildSlotAngles(
  subject: string,
  selectedTopics: string[],
  customTopic: string,
  topicFallback: string,
  batchIndex: number,
  needed: number
): string[] {
  const subObj = GATE_CSE_2027_SUBJECTS.find((s) => s.name === subject);
  const allSubjectPool =
    subject === 'All Subjects (Full Mock)'
      ? GATE_CSE_2027_SUBJECTS.flatMap((s) =>
          s.topics.slice(0, 2).map((t) => `${s.name}: ${t}`)
        )
      : subObj?.topics || [topicFallback];

  const baseAngles =
    selectedTopics.length > 0
      ? selectedTopics
      : customTopic.trim()
        ? [
            `${customTopic.trim()} — Core Definition & Intuition`,
            `${customTopic.trim()} — Edge Case / Boundary Analysis`,
            `${customTopic.trim()} — Quantitative Calculation`,
            `${customTopic.trim()} — Multi-Concept Tradeoff`,
            `${customTopic.trim()} — Common Examiner Trap`,
          ]
        : allSubjectPool;

  const angles: string[] = [];
  for (let i = 0; i < needed; i++) {
    const idx = (batchIndex * 5 + i) % baseAngles.length;
    angles.push(
      `Q${i + 1} Angle: Focus on "${baseAngles[idx]}" with distinct scenario #${batchIndex * 5 + i + 1}`
    );
  }
  return angles;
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
      testId = `t${Date.now()}`,
      startNumber = batchIndex * 5 + 1,
      avoidStems = [],
    } = body;

    const exactCount = Math.min(5, Math.max(1, Number(batchSize) || 1));
    const apiKey = (process.env.SUBQ_API_KEY || '').trim();
    const baseUrl = (process.env.SUBQ_BASE_URL || 'https://api.subq.ai/v1').trim();
    const model = (process.env.SUBQ_MODEL || 'subq-savant-1.4').trim();

    const usedStems = [...(Array.isArray(avoidStems) ? avoidStems : [])];

    if (!apiKey) {
      const offlineUnique = buildStrictUniqueFallback(
        subject,
        mix,
        exactCount,
        usedStems,
        testId,
        startNumber - 1,
        customTopic
      );
      if (offlineUnique.length === 0) {
        return NextResponse.json(
          { error: 'SUBQ_API_KEY missing and unique offline pack exhausted.' },
          { status: 503 }
        );
      }
      return NextResponse.json({ questions: offlineUnique, fallback: true });
    }

    const subObj = GATE_CSE_2027_SUBJECTS.find((s) => s.name === subject);
    const syllabusScope = subObj
      ? subObj.topics.join(', ')
      : GATE_CSE_2027_SUBJECTS.map((s) => `${s.name}`).join(', ');

    const focusedTopics = [
      ...(selectedTopics || []),
      ...(customTopic?.trim() ? [`Custom Focus: ${customTopic.trim()}`] : []),
    ];
    const topicInstruction =
      focusedTopics.length > 0 ? focusedTopics.join('; ') : topic;

    const endpoint = normalizeEndpoint(baseUrl);
    const accepted: Question[] = [];

    // Exact-count deduplication + top-up loop (max 3 tries)
    for (let pass = 0; pass < 3 && accepted.length < exactCount; pass++) {
      const needed = exactCount - accepted.length;
      const slotAngles = buildSlotAngles(
        subject,
        selectedTopics,
        customTopic,
        topic,
        batchIndex + pass,
        needed
      );

      // Lean fast JSON schema for quicker SubQ latency while keeping quality sharp
      const systemPrompt = `You are an IIT Madras GATE CSE 2027 question setter.
Return ONLY a valid JSON array of EXACTLY ${needed} distinct original GATE CSE question(s).
STRICT DIVERSITY RULE: Every question MUST test a DIFFERENT concept, DIFFERENT scenario, and DIFFERENT numerical values. NEVER clone, repeat, or slightly rephrase any question.
NEVER invent PYQ years/numbers. Escape all JSON backslashes cleanly ("\\\\frac", "\\\\theta", "\\\\Sigma", "\\\\log", "\\\\times").
Schema per object:
{
  "type": "MCQ" | "MSQ" | "NAT",
  "subject": "string",
  "topic": "string",
  "marks": 1 | 2,
  "question": "Crisp Markdown + KaTeX ($...$, $$...$$) problem statement",
  "options": ["A text", "B text", "C text", "D text"] (omit for NAT),
  "correctAnswer": "A" | ["A","C"] | "42.5",
  "natRange": {"min": 42.4, "max": 42.6} (only for NAT),
  "explanation": "Concise 2-line KaTeX solution",
  "wrongOptionReasons": {"A": "Brief note", "B": "Brief note", "C": "Brief note", "D": "Brief note"} (or brief NAT note),
  "gateTrap": "1-sentence GATE trap warning",
  "shortcutFormula": "Core formula + quick check",
  "source": "APNANIL_AI"
}`;

      const avoidBlock =
        usedStems.length > 0
          ? `\n\nALREADY USED — DO NOT REPEAT OR REPHRASE:\n${usedStems
              .slice(-20)
              .map((s, idx) => `${idx + 1}. ${s.replace(/\s+/g, ' ').slice(0, 140)}`)
              .join('\n')}`
          : '';

      const userPrompt = `Pass #${pass + 1} (Batch #${batchIndex + 1}) — Generate EXACTLY ${needed} UNIQUE question(s).
Mode: ${mode}
Subject: ${subject}
Topic Scope: ${topicInstruction}
Difficulty: ${describeDifficulty(difficulty)}
Allowed Formats: ${mix.join(', ')}
Distinct Slot Assignments:\n${slotAngles.join('\n')}
Syllabus: ${syllabusScope}${avoidBlock}`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 28000);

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
          await new Promise((r) => setTimeout(r, 450 * Math.pow(2, pass)));
          continue;
        }
        if (!response.ok) {
          const errDetail = await response.text().catch(() => '');
          throw new Error(`HTTP ${response.status}: ${errDetail.slice(0, 120)}`);
        }

        const json = await response.json();
        const rawContent = json?.choices?.[0]?.message?.content || '';
        const parsed = sanitizeAndParseQuestionArray<RawAiQuestion>(rawContent);

        for (const item of parsed) {
          if (accepted.length >= exactCount) break;
          const candidateStem = String(item.question || '').trim();
          if (!candidateStem || candidateStem.length < 15) continue;
          if (isDuplicateQuestionStem(candidateStem, usedStems, 0.65)) continue;

          usedStems.push(candidateStem);
          const zeroIdx = startNumber - 1 + accepted.length;
          accepted.push(
            normalizeAiQuestion(
              item,
              subject,
              customTopic?.trim() || selectedTopics?.[0] || topic,
              testId,
              zeroIdx
            )
          );
        }
      } catch {
        clearTimeout(timeout);
        if (pass < 2) {
          await new Promise((r) => setTimeout(r, 400 * Math.pow(2, pass)));
        }
      }
    }

    if (accepted.length === 0) {
      return NextResponse.json(
        {
          error:
            'SubQ could not generate unique non-duplicate questions right now. Please retry.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      questions: accepted.slice(0, exactCount),
      requestedCount: exactCount,
      generatedCount: Math.min(accepted.length, exactCount),
      fallback: false,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Generate test error' },
      { status: 500 }
    );
  }
}
