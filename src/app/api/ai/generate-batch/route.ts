import { NextRequest, NextResponse } from 'next/server';
import { sampleRealPyqSeeds } from '@/lib/gateElitePrompts';
import {
  buildStrictUniqueFallback,
  describeDifficulty,
  normalizeAiQuestion,
  normalizeEndpoint,
  RawAiQuestion,
  resolveSubqModel,
} from '@/lib/generateTestServer';
import { sanitizeAndParseQuestionArray } from '@/lib/jsonRepair';
import { isDuplicateQuestionStem } from '@/lib/questionDedupe';
import {
  EliteModeKind,
  Question,
  SlotSpec,
  TestDifficulty,
} from '@/types';

export const runtime = 'nodejs';
export const maxDuration = 300;

interface GenerateMicroBatchRequest {
  slots: SlotSpec[];
  testId: string;
  crossoverTier?: string;
  difficulty?: TestDifficulty;
  avoidStems?: string[];
  customTopic?: string;
}

/**
 * Byte-identical static system prompt across all parallel wave workers
 * so SubQ savant-1.4 automatically hits prompt caching ($0.01/1M + lower TTFT).
 */
const STATIC_BATCH_SYSTEM_PROMPT = `You are ApnaNil AI — IIT Madras GATE CSE 2027 Senior Professor & Oxford/Harvard CS Examiner.
Generate original, high-rigor GATE CSE 2027 questions strictly aligned to each slot specification in the user prompt.

STRICT RULES:
1. Every generated question MUST be completely unique (distinct scenario, parameters, and wording) and MUST NOT repeat or paraphrase any avoided stem.
2. Official GATE CSE 2027 syllabus ONLY (General Aptitude, Engg Math, Discrete Math, Digital Logic, COA, Programming & DS, Algorithms, TOC, Compiler Design, OS, DBMS, Computer Networks).
3. Calibrate to authentic IIT Madras 2-mark trap density + Harvard/Oxford analytical edge cases, solvable cleanly in 1–3 minutes.
4. Format ALL mathematics cleanly in KaTeX LaTeX ($...$ inline, $$...$$ display) and ALL code inside fenced blocks. Double-escape JSON backslashes ("\\\\frac{1}{2}", "\\\\Sigma", "\\\\theta").
5. Options formatting:
   - MCQ: 4 distinct options ["Option A text", ...], correctAnswer = "A" | "B" | "C" | "D".
   - MSQ: 4 distinct options, correctAnswer = comma-separated capital letters like "A, C".
   - NAT: options = [], correctAnswer = clean number string like "42.5".
6. Include full-credit concise derivation in "explanation" (2–4 steps), 1-line "gateTrap", and 1-line "shortcutFormula".
7. Return strictly valid JSON matching the attached json_schema.`;

function buildStrictBatchJsonSchema(eliteMode: EliteModeKind): {
  name: string;
  strict: true;
  schema: Record<string, unknown>;
} {
  const baseProps: Record<string, unknown> = {
    type: { type: 'string', enum: ['MCQ', 'MSQ', 'NAT'] },
    subject: { type: 'string' },
    topic: { type: 'string' },
    marks: { type: 'integer', enum: [1, 2] },
    question: { type: 'string' },
    options: { type: 'array', items: { type: 'string' } },
    correctAnswer: { type: 'string' },
    wrongOptionReasons: { type: 'string' },
    explanation: { type: 'string' },
    gateTrap: { type: 'string' },
    shortcutFormula: { type: 'string' },
  };

  if (eliteMode === 'hybrid_crossover') {
    const props = {
      ...baseProps,
      secondarySubject: { type: 'string' },
      twistNote: { type: 'string' },
    };
    return {
      name: 'gate_hybrid_batch',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['questions'],
        properties: {
          questions: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: Object.keys(props),
              properties: props,
            },
          },
        },
      },
    };
  }

  if (eliteMode === 'counterexample') {
    const props = {
      type: { type: 'string', enum: ['MCQ', 'MSQ'] },
      subject: { type: 'string' },
      topic: { type: 'string' },
      marks: { type: 'integer', enum: [1, 2] },
      question: { type: 'string' },
      options: { type: 'array', items: { type: 'string' } },
      correctAnswer: { type: 'string' },
      claimStatement: { type: 'string' },
      normalInputsPass: { type: 'string' },
      counterexampleTrace: { type: 'string' },
      acceptedCounterexamples: { type: 'array', items: { type: 'string' } },
      msqImmunityRule: { type: 'string' },
      explanation: { type: 'string' },
      gateTrap: { type: 'string' },
      shortcutFormula: { type: 'string' },
    };
    return {
      name: 'gate_counterexample_batch',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['questions'],
        properties: {
          questions: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: Object.keys(props),
              properties: props,
            },
          },
        },
      },
    };
  }

  if (eliteMode === 'nat_precision') {
    const props = {
      type: { type: 'string', enum: ['NAT'] },
      subject: { type: 'string' },
      topic: { type: 'string' },
      marks: { type: 'integer', enum: [1, 2] },
      question: { type: 'string' },
      options: { type: 'array', items: { type: 'string' } },
      correctAnswer: { type: 'string' },
      natRange: {
        type: 'object',
        additionalProperties: false,
        required: ['min', 'max'],
        properties: {
          min: { type: 'number' },
          max: { type: 'number' },
        },
      },
      commonWrongTraps: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['wrongValue', 'tolerance', 'diagnosis'],
          properties: {
            wrongValue: { type: 'number' },
            tolerance: { type: 'number' },
            diagnosis: { type: 'string' },
          },
        },
      },
      explanation: { type: 'string' },
      gateTrap: { type: 'string' },
      shortcutFormula: { type: 'string' },
    };
    return {
      name: 'gate_nat_precision_batch',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['questions'],
        properties: {
          questions: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: Object.keys(props),
              properties: props,
            },
          },
        },
      },
    };
  }

  if (eliteMode === 'step_lock') {
    const props = {
      type: { type: 'string', enum: ['MCQ', 'NAT'] },
      subject: { type: 'string' },
      topic: { type: 'string' },
      marks: { type: 'integer', enum: [1, 2] },
      question: { type: 'string' },
      options: { type: 'array', items: { type: 'string' } },
      correctAnswer: { type: 'string' },
      codeOrScenario: { type: 'string' },
      checkpoints: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: [
            'stepNumber',
            'prompt',
            'expectedAnswer',
            'options',
            'catchBugMessage',
            'stateSummaryAfterStep',
          ],
          properties: {
            stepNumber: { type: 'integer' },
            prompt: { type: 'string' },
            expectedAnswer: { type: 'string' },
            options: { type: 'array', items: { type: 'string' } },
            catchBugMessage: { type: 'string' },
            stateSummaryAfterStep: { type: 'string' },
          },
        },
      },
      explanation: { type: 'string' },
      gateTrap: { type: 'string' },
      shortcutFormula: { type: 'string' },
    };
    return {
      name: 'gate_step_lock_batch',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['questions'],
        properties: {
          questions: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: Object.keys(props),
              properties: props,
            },
          },
        },
      },
    };
  }

  return {
    name: 'gate_standard_batch',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['questions'],
      properties: {
        questions: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: Object.keys(baseProps),
            properties: baseProps,
          },
        },
      },
    },
  };
}

function buildSlotModeNotes(
  eliteMode: EliteModeKind,
  crossoverTier?: string
): string {
  switch (eliteMode) {
    case 'hybrid_crossover':
      return `MODE: Hybrid Crossover (2-Mark IIT Madras/Oxford Synthesis). Tie BOTH primary and secondarySubject into a unified quantitative problem (${crossoverTier || 'IIT 2-Mark Standard'}). Populate secondarySubject & twistNote.`;
    case 'counterexample':
      return `MODE: Break It With a Counterexample. Present a tempting claim/code/SQL snippet that passes normal inputs cleanly but fails a subtle edge case. Include claimStatement, normalInputsPass, counterexampleTrace, acceptedCounterexamples (3–4 short forms), and msqImmunityRule.`;
    case 'nat_precision':
      return `MODE: NAT Precision Traps (Strict NAT, options: []). Target unit conversion / log base / indexing / rounding traps. Provide exact numeric correctAnswer, tight natRange {min, max}, and 2–3 realistic commonWrongTraps.`;
    case 'step_lock':
      return `MODE: Step-Lock Dry-Run. Build a concrete multi-step execution trace with 2–3 ordered checkpoints (stepNumber 1..3), clean options (or [] for numeric step), exact expectedAnswer, catchBugMessage, and stateSummaryAfterStep.`;
    default:
      return `MODE: Authentic GATE CSE 2027 Question. Match exact slot type (MCQ/MSQ/NAT) and marks (1 or 2).`;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as GenerateMicroBatchRequest;
    const rawSlots = Array.isArray(body.slots) ? body.slots.slice(0, 5) : [];
    if (rawSlots.length === 0) {
      return NextResponse.json(
        { error: 'slots array is required (1–5 slots per micro-batch).' },
        { status: 400 }
      );
    }

    const testId = body.testId || `batch_${Date.now()}`;
    const difficulty = body.difficulty || 'GATE Standard';
    const eliteMode: EliteModeKind = rawSlots[0].eliteMode || 'standard';
    const usedStems = [...(Array.isArray(body.avoidStems) ? body.avoidStems : [])];

    const apiKey = (process.env.SUBQ_API_KEY || '').trim();
    const baseUrl = (process.env.SUBQ_BASE_URL || 'https://api.subq.ai/v1').trim();
    const model = resolveSubqModel();

    if (!apiKey) {
      const offlineList: Question[] = [];
      for (const slot of rawSlots) {
        const piece = buildStrictUniqueFallback(
          slot.eliteMode,
          slot.subject,
          slot.secondarySubject,
          [slot.type],
          1,
          usedStems,
          testId,
          slot.slotNumber - 1,
          body.customTopic
        );
        if (piece[0]) {
          offlineList.push({
            ...piece[0],
            id: `${piece[0].id}_s${slot.slotNumber}`,
            questionNumber: String(slot.slotNumber),
            marks: slot.marks,
          });
        }
      }
      if (offlineList.length === 0) {
        return NextResponse.json(
          { error: 'SUBQ_API_KEY missing and unique offline pack exhausted.' },
          { status: 503 }
        );
      }
      return NextResponse.json({
        questions: offlineList,
        requestedCount: rawSlots.length,
        generatedCount: offlineList.length,
        fallback: true,
      });
    }

    const seedSubjects = Array.from(
      new Set(
        rawSlots.flatMap((s) =>
          s.secondarySubject ? [s.subject, s.secondarySubject] : [s.subject]
        )
      )
    );
    const seeds = sampleRealPyqSeeds(
      seedSubjects,
      2,
      rawSlots[0].slotNumber || 0
    );
    const seedContext =
      seeds.length > 0
        ? `\nReal GateR PYQ Structural Seeds (elevate & twist beyond these, NEVER copy verbatim):\n${seeds
            .map(
              (s, i) =>
                `Seed ${i + 1} [GATE ${s.year} | ${s.subject} | ${s.topics}]: ${s.excerpt}`
            )
            .join('\n')}`
        : '';

    const endpoint = normalizeEndpoint(baseUrl);
    const jsonSchemaSpec = buildStrictBatchJsonSchema(eliteMode);
    const accepted: Question[] = [];
    let allowJsonSchema = true;

    for (let pass = 0; pass < 2 && accepted.length < rawSlots.length; pass++) {
      const remainingSlots = rawSlots.slice(accepted.length);
      const slotLines = remainingSlots
        .map(
          (slot, idx) =>
            `Item ${idx + 1} (Slot #${slot.slotNumber}, ${slot.section}): type=${slot.type}, marks=${slot.marks}, subject="${slot.subject}"${slot.secondarySubject ? `, secondarySubject="${slot.secondarySubject}"` : ''}, topic="${slot.topic}", angle="${slot.angleHint}"`
        )
        .join('\n');

      const avoidBlock =
        usedStems.length > 0
          ? `\nALREADY USED STEMS (DO NOT REPEAT OR REPHRASE):\n${usedStems
              .slice(-16)
              .map((s, i) => `${i + 1}. ${s.slice(0, 120)}`)
              .join('\n')}`
          : '';

      const customTopicLine = body.customTopic?.trim()
        ? `\nCustom Micro-Topic Focus: ${body.customTopic.trim()}`
        : '';

      const userPrompt = `${buildSlotModeNotes(eliteMode, body.crossoverTier)}
Difficulty Target: ${describeDifficulty(difficulty)}${customTopicLine}${seedContext}

Generate EXACTLY ${remainingSlots.length} distinct question(s) in the "questions" array matching these slots in exact order:
${slotLines}${avoidBlock}`;

      const payload: Record<string, unknown> = {
        model,
        reasoning_effort: 'low',
        messages: [
          { role: 'system', content: STATIC_BATCH_SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
      };

      if (allowJsonSchema) {
        payload.response_format = {
          type: 'json_schema',
          json_schema: jsonSchemaSpec,
        };
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 36000);

      try {
        const upstream = await fetch(endpoint, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(payload),
        });
        clearTimeout(timeout);

        if (
          upstream.status === 400 &&
          allowJsonSchema
        ) {
          const errText = await upstream.text().catch(() => '');
          if (/response_format|json_schema|schema/i.test(errText)) {
            allowJsonSchema = false;
            continue;
          }
          return NextResponse.json(
            { error: `SubQ HTTP 400: ${errText.slice(0, 160)}` },
            { status: 400 }
          );
        }

        if (upstream.status === 429 || upstream.status === 502 || upstream.status === 504) {
          const errText = await upstream.text().catch(() => '');
          if (accepted.length > 0) break;
          return NextResponse.json(
            {
              error: `SubQ upstream HTTP ${upstream.status}: ${errText.slice(0, 140)}`,
              retryable: true,
            },
            { status: upstream.status }
          );
        }

        if (!upstream.ok) {
          const errText = await upstream.text().catch(() => '');
          if (accepted.length > 0) break;
          return NextResponse.json(
            { error: `SubQ HTTP ${upstream.status}: ${errText.slice(0, 140)}` },
            { status: upstream.status }
          );
        }

        const data = await upstream.json();
        const rawContent = data?.choices?.[0]?.message?.content || '';
        const parsed = sanitizeAndParseQuestionArray<RawAiQuestion>(rawContent);

        for (const item of parsed) {
          if (accepted.length >= rawSlots.length) break;
          const stem = String(item.question || '').trim();
          if (!stem || stem.length < 15) continue;
          if (isDuplicateQuestionStem(stem, usedStems, 0.65)) continue;

          usedStems.push(stem);
          const slot = rawSlots[accepted.length];
          const normalized = normalizeAiQuestion(
            {
              ...item,
              type: slot.eliteMode === 'nat_precision' ? 'NAT' : item.type || slot.type,
              marks: slot.marks,
              subject: item.subject || slot.subject,
              secondarySubject: slot.secondarySubject || item.secondarySubject,
              topic: item.topic || slot.topic,
            },
            slot.subject,
            slot.topic,
            testId,
            slot.slotNumber - 1,
            slot.eliteMode,
            slot.secondarySubject,
            slot.marks
          );
          accepted.push({
            ...normalized,
            questionNumber: String(slot.slotNumber),
          });
        }
      } catch (err) {
        clearTimeout(timeout);
        if (accepted.length > 0) break;
        const msg = err instanceof Error ? err.message : 'Batch request failed';
        return NextResponse.json(
          { error: msg, retryable: true },
          { status: 504 }
        );
      }
    }

    if (accepted.length === 0) {
      return NextResponse.json(
        {
          error:
            'SubQ returned zero unique non-duplicate questions for this batch.',
          retryable: true,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      questions: accepted,
      requestedCount: rawSlots.length,
      generatedCount: accepted.length,
      fallback: false,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Internal batch generation error',
      },
      { status: 500 }
    );
  }
}
