import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, isAdminConfigured } from '@/lib/firebaseAdmin';
import {
  IITM_2027_CALC_PREFIX,
  sampleRealPyqSeeds,
} from '@/lib/gateElitePrompts';
import {
  buildStrictUniqueFallback,
  describeDifficulty,
  normalizeAiQuestion,
  RawAiQuestion,
} from '@/lib/generateTestServer';
import { sanitizeAndParseQuestionArray } from '@/lib/jsonRepair';
import { isDuplicateQuestionStem } from '@/lib/questionDedupe';
import {
  callSubqChatCompletion,
  hasSubqApiKey,
  humanizeSubqError,
  SubqJsonSchemaFormat,
} from '@/lib/subqClient';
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
 * Ultra-lean cacheable system prompt (< 140 tokens) shared byte-for-byte across
 * all parallel workers so subq-savant-1.4 finishes low-effort reasoning fast.
 */
const STATIC_BATCH_SYSTEM_PROMPT = `IIT Madras GATE CSE 2027 Examiner. Generate unique, authentic analytical GATE questions matching the slot specs.
${IITM_2027_CALC_PREFIX}
Rules:
1. Never repeat avoided stems or trivial definitions; ensure IIT/Oxford 2-mark rigor inside GATE CSE 2027 syllabus.
2. Math MUST use KaTeX ($...$ / $$...$$); code MUST use fenced blocks; escape JSON backslashes ("\\\\frac", "\\\\Sigma").
3. MCQ/MSQ: 4 distinct options, correctAnswer "A"|"B"|"C"|"D" or "A, C". NAT: options=[], correctAnswer="number".
4. Keep "explanation" crisp (2–3 steps), plus 1-line "gateTrap" and "shortcutFormula". Return valid JSON only.`;

/**
 * Strict, flat SubQ json_schema:
 * Uses ONLY object, array, string, number, integer, enum (strings only).
 * Every object sets additionalProperties: false and lists every key in required.
 */
function buildStrictBatchJsonSchema(
  eliteMode: EliteModeKind
): SubqJsonSchemaFormat {
  const baseProps: Record<string, unknown> = {
    type: { type: 'string', enum: ['MCQ', 'MSQ', 'NAT'] },
    subject: { type: 'string' },
    topic: { type: 'string' },
    marks: { type: 'integer' },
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
      type: 'json_schema',
      json_schema: {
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
      },
    };
  }

  if (eliteMode === 'counterexample') {
    const props = {
      type: { type: 'string', enum: ['MCQ', 'MSQ'] },
      subject: { type: 'string' },
      topic: { type: 'string' },
      marks: { type: 'integer' },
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
      type: 'json_schema',
      json_schema: {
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
      },
    };
  }

  if (eliteMode === 'nat_precision') {
    const props = {
      type: { type: 'string', enum: ['NAT'] },
      subject: { type: 'string' },
      topic: { type: 'string' },
      marks: { type: 'integer' },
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
      type: 'json_schema',
      json_schema: {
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
      },
    };
  }

  if (eliteMode === 'step_lock') {
    const props = {
      type: { type: 'string', enum: ['MCQ', 'NAT'] },
      subject: { type: 'string' },
      topic: { type: 'string' },
      marks: { type: 'integer' },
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
      type: 'json_schema',
      json_schema: {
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
      },
    };
  }

  return {
    type: 'json_schema',
    json_schema: {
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
    },
  };
}

function buildCompactModeDirective(
  eliteMode: EliteModeKind,
  crossoverTier?: string
): string {
  switch (eliteMode) {
    case 'hybrid_crossover':
      return `Hybrid Crossover (${crossoverTier || 'IIT 2-Mark'}): synthesize BOTH subject and secondarySubject in one numerical/analytical Q; fill secondarySubject & twistNote.`;
    case 'counterexample':
      return `Break-It Mode: tempting claim/code failing an edge case; fill claimStatement, normalInputsPass, counterexampleTrace, acceptedCounterexamples[], msqImmunityRule.`;
    case 'nat_precision':
      return `NAT Trap Mode (options=[]): test unit/log/rounding trap; fill exact numeric correctAnswer, natRange {min,max}, commonWrongTraps[].`;
    case 'step_lock':
      return `Step-Lock Trace: include codeOrScenario + 2-3 sequential checkpoints[] with stepNumber, prompt, expectedAnswer, options[], catchBugMessage, stateSummaryAfterStep.`;
    case 'cure_traps':
      return `Cure-My-Traps Mutation: NEVER repeat old question text, numbers, or variable names verbatim! Create a brand-new problem targeting the recorded student trap.`;
    default:
      return `GATE CSE Standard: match each slot type (MCQ/MSQ/NAT) and marks (1 or 2).`;
  }
}

export async function POST(req: NextRequest) {
  try {
    const authHeader =
      req.headers.get('authorization') ||
      req.headers.get('Authorization') ||
      '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (isAdminConfigured()) {
      if (!token) {
        return NextResponse.json(
          { error: 'Missing Firebase auth token' },
          { status: 401 }
        );
      }
      try {
        await getAdminAuth().verifyIdToken(token);
      } catch {
        return NextResponse.json(
          { error: 'Session expired — refreshing...' },
          { status: 401 }
        );
      }
    }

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
    const usedStems = [
      ...(Array.isArray(body.avoidStems) ? body.avoidStems : []),
      ...rawSlots
        .map((s) => s.trapQuestionExcerpt || '')
        .filter((s) => s.trim().length > 12),
    ];

    if (!hasSubqApiKey()) {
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
            ...(slot.sourceTrapId ? { sourceTrapId: slot.sourceTrapId } : {}),
          });
        }
      }
      if (offlineList.length === 0) {
        return NextResponse.json(
          {
            error: 'Missing SUBQ_API_KEY in server environment.',
            status: 503,
            detail: 'Set SUBQ_API_KEY in .env.local or Vercel Environment Variables.',
          },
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
    // Keep 1 compact PYQ seed snippet (< 140 chars) so total prompt stays < 350 tokens
    const seeds = sampleRealPyqSeeds(
      seedSubjects,
      1,
      rawSlots[0].slotNumber || 0
    );
    const seedLine =
      seeds.length > 0
        ? `\nPYQ Anchor (${seeds[0].year} ${seeds[0].subject}): ${seeds[0].excerpt.slice(0, 140)}`
        : '';

    const jsonSchemaSpec = buildStrictBatchJsonSchema(eliteMode);
    const slotLines = rawSlots
      .map(
        (slot, idx) =>
          `${idx + 1}. Slot#${slot.slotNumber}(${slot.section}) type=${slot.type} marks=${slot.marks} sub="${slot.subject}"${slot.secondarySubject ? ` x "${slot.secondarySubject}"` : ''} topic="${slot.topic}" angle="${slot.angleHint}"${slot.trapSummary ? ` targetTrap="${slot.trapSummary.slice(0, 120)}"` : ''}${slot.trapQuestionExcerpt ? ` doNotCopyOldQuestion="${slot.trapQuestionExcerpt.slice(0, 140)}"` : ''}`
      )
      .join('\n');

    const avoidBlock =
      usedStems.length > 0
        ? `\nAvoid repeating: ${usedStems
            .slice(-8)
            .map((s) => `"${s.slice(0, 65)}"`)
            .join('; ')}`
        : '';

    const customLine = body.customTopic?.trim()
      ? `\nFocus: ${body.customTopic.trim()}`
      : '';

    const userPrompt = `${buildCompactModeDirective(eliteMode, body.crossoverTier)}
Level: ${describeDifficulty(difficulty)}${customLine}${seedLine}
Generate ${rawSlots.length} Q(s) in "questions":
${slotLines}${avoidBlock}`;

    const subqRes = await callSubqChatCompletion({
      systemPrompt: STATIC_BATCH_SYSTEM_PROMPT,
      userPrompt,
      reasoningEffort: 'low',
      responseFormat: jsonSchemaSpec,
      timeoutMs: 45000,
      stream: true,
      signal: req.signal,
      rawJsonInstruction:
        'Return strictly valid JSON {"questions":[...]} matching the exact slot keys. Escape backslashes as \\\\.',
    });

    if (req.signal?.aborted || subqRes.status === 499) {
      return NextResponse.json(
        { error: 'Request cancelled by user.', status: 499 },
        { status: 499 }
      );
    }

    if (!subqRes.ok) {
      return NextResponse.json(
        {
          error: subqRes.error || humanizeSubqError(subqRes.status),
          status: subqRes.status,
          detail: subqRes.detail || subqRes.error,
          latencyMs: subqRes.latencyMs,
        },
        { status: subqRes.status >= 400 ? subqRes.status : 502 }
      );
    }

    const parsed = sanitizeAndParseQuestionArray<RawAiQuestion>(subqRes.content);
    const accepted: Question[] = [];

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
        ...(slot.sourceTrapId ? { sourceTrapId: slot.sourceTrapId } : {}),
      });
    }

    if (accepted.length === 0) {
      return NextResponse.json(
        {
          error: 'SubQ returned 0 valid unique questions (JSON parse/dedupe miss).',
          status: 502,
          detail: subqRes.content.slice(0, 200),
          latencyMs: subqRes.latencyMs,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      questions: accepted,
      requestedCount: rawSlots.length,
      generatedCount: accepted.length,
      fallback: false,
      usedSchemaFallback: subqRes.usedSchemaFallback,
      latencyMs: subqRes.latencyMs,
      finishReason: subqRes.finishReason,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Internal batch generation error';
    return NextResponse.json(
      { error: message, status: 500, detail: message },
      { status: 500 }
    );
  }
}
