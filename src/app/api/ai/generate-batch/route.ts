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
import {
  normalizeMathText,
  sanitizeAndParseBatchQuestions,
} from '@/lib/sanitizeQuizJson';
import { isDuplicateQuestionStem } from '@/lib/questionDedupe';
import {
  callSubqChatCompletion,
  hasSubqApiKey,
  humanizeSubqError,
} from '@/lib/subqClient';
import {
  EliteModeKind,
  Question,
  SlotSpec,
  TestDifficulty,
} from '@/types';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

interface GenerateMicroBatchRequest {
  slots: SlotSpec[];
  testId: string;
  crossoverTier?: string;
  difficulty?: TestDifficulty;
  avoidStems?: string[];
  customTopic?: string;
  workerTopicHint?: string;
}

/**
 * Ultra-lean cacheable system prompt shared byte-for-byte across parallel
 * micro-workers so subq-savant-1.4 finishes low-effort reasoning fast.
 * Computes crisp 2-4 line "solution" BEFORE locking "correctAnswer" and keeps C snippets < 15 lines.
 */
const STATIC_BATCH_SYSTEM_PROMPT = `IIT Madras GATE CSE 2027 Examiner. Generate unique, authentic analytical GATE questions matching the slot specs.
${IITM_2027_CALC_PREFIX}
Rules:
1. Never repeat avoided stems or trivial definitions; enforce strict IIT Madras 2027 syllabus & standard textbook rigor.
2. Keep Programming & DS C/pseudocode valid and concise (< 15 lines) so generation stays fast.
3. Math MUST use KaTeX ($...$ / $$...$$); code MUST use fenced blocks; escape JSON backslashes ("\\\\frac", "\\\\Sigma").
4. MCQ/MSQ: 4 distinct options, correctAnswer "A"|"B"|"C"|"D" or "A, C". NAT: options=[], correctAnswer="number".
5. Compute a crisp 2-4 line "solution" BEFORE locking "correctAnswer" in each object, plus a 1-line "gateTrap".
6. Return ONLY valid JSON object {"questions":[{ "questionText", "questionType", "marks", "subject", "topic", "options", "solution", "correctAnswer", "gateTrap", ...extraModeFields }]} with no markdown outside JSON.`;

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

    const slotLines = rawSlots
      .map((s, idx) => {
        const pair = s.secondarySubject
          ? `${s.subject} x ${s.secondarySubject}`
          : s.subject;
        const trap = s.trapSummary
          ? ` | Trap: ${s.trapSummary.slice(0, 100)}`
          : '';
        return `${idx + 1}. [${s.type} | ${s.marks}M | ${pair} | ${s.topic}] Angle: ${s.angleHint}${trap}`;
      })
      .join('\n');

    const compactAvoid = usedStems
      .filter((s) => s.trim().length > 10)
      .slice(-8)
      .map((s) => s.replace(/\s+/g, ' ').trim().slice(0, 95));
    const avoidBlock =
      compactAvoid.length > 0
        ? `\nAvoid repeating stems/numbers from:\n- ${compactAvoid.join('\n- ')}`
        : '';

    const customLine = body.customTopic?.trim()
      ? `\nFocus: ${body.customTopic.trim()}`
      : '';
    const workerHintLine = body.workerTopicHint?.trim()
      ? `\nAssigned Worker Angles (keep strictly disjoint): ${body.workerTopicHint.trim().slice(0, 220)}`
      : '';

    const userPrompt = `${buildCompactModeDirective(eliteMode, body.crossoverTier)}
Level: ${describeDifficulty(difficulty)}${customLine}${workerHintLine}${seedLine}
Generate ${rawSlots.length} Q(s) in "questions" (each JSON object ordered: questionText, questionType, marks, subject, topic, options, solution, correctAnswer, gateTrap):
${slotLines}${avoidBlock}`;

    const wantsNdjsonStream =
      req.headers.get('x-batch-stream') === '1' ||
      req.nextUrl.searchParams.get('stream') === '1';

    const buildNormalizedResult = (
      subqContent: string,
      latencyMs: number,
      usedSchemaFallback: boolean,
      finishReason: string | null
    ) => {
      const parsed = sanitizeAndParseBatchQuestions<RawAiQuestion>(subqContent);
      const accepted: Question[] = [];

      for (const item of parsed) {
        if (accepted.length >= rawSlots.length) break;
        const stem = String(item.questionText || item.question || '').trim();
        if (!stem || stem.length < 15) continue;

        const nextSlot = rawSlots[accepted.length];
        const effectiveType =
          nextSlot.eliteMode === 'nat_precision'
            ? 'NAT'
            : String(item.questionType || item.type || nextSlot.type)
                .toUpperCase()
                .trim();

        // Validate non-empty options (4 options required for MCQ/MSQ) & valid correctAnswer
        if (effectiveType === 'NAT') {
          const ansStr = String(item.correctAnswer ?? '').trim();
          const hasRange =
            item.natRange &&
            typeof item.natRange.min === 'number' &&
            typeof item.natRange.max === 'number';
          if (!ansStr && !hasRange) continue;
        } else {
          const validOpts = Array.isArray(item.options)
            ? item.options.map((o) => String(o || '').trim()).filter(Boolean)
            : [];
          if (validOpts.length < 4) continue;
          const ansList = Array.isArray(item.correctAnswer)
            ? item.correctAnswer
                .flatMap((s) => String(s).split(/[\s,;]+/))
                .map((s) => s.trim().toUpperCase())
                .filter((s) => /^[A-D]$/.test(s))
            : String(item.correctAnswer || '')
                .split(/[\s,;]+/)
                .map((s) => s.trim().toUpperCase())
                .filter((s) => /^[A-D]$/.test(s));
          if (ansList.length === 0) continue;
        }

        if (isDuplicateQuestionStem(stem, usedStems, 0.65)) continue;

        usedStems.push(stem);
        const normalized = normalizeAiQuestion(
          {
            ...item,
            question: stem,
            type:
              nextSlot.eliteMode === 'nat_precision'
                ? 'NAT'
                : item.questionType || item.type || nextSlot.type,
            marks: nextSlot.marks,
            subject: item.subject || nextSlot.subject,
            secondarySubject:
              nextSlot.secondarySubject || item.secondarySubject,
            topic: item.topic || nextSlot.topic,
          },
          nextSlot.subject,
          nextSlot.topic,
          testId,
          nextSlot.slotNumber - 1,
          nextSlot.eliteMode,
          nextSlot.secondarySubject,
          nextSlot.marks
        );
        accepted.push({
          ...normalized,
          question: normalizeMathText(normalized.question),
          options: normalized.options
            ? normalized.options.map((o) => normalizeMathText(o))
            : undefined,
          explanation: normalizeMathText(normalized.explanation),
          gateTrap: normalized.gateTrap
            ? normalizeMathText(normalized.gateTrap)
            : normalized.gateTrap,
          questionNumber: String(nextSlot.slotNumber),
          ...(nextSlot.sourceTrapId
            ? { sourceTrapId: nextSlot.sourceTrapId }
            : {}),
        });
      }

      if (accepted.length === 0) {
        return {
          status: 502,
          payload: {
            error: 'SubQ returned 0 valid unique questions (JSON parse/dedupe miss).',
            status: 502,
            detail: subqContent.slice(0, 200),
            latencyMs,
          },
        };
      }

      return {
        status: 200,
        payload: {
          questions: accepted,
          requestedCount: rawSlots.length,
          generatedCount: accepted.length,
          partial: accepted.length < rawSlots.length,
          fallback: false,
          usedSchemaFallback,
          latencyMs,
          finishReason,
        },
      };
    };

    if (wantsNdjsonStream) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          let closed = false;
          let lastTickMs = 0;
          const pushLine = (obj: unknown) => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`));
            } catch {
              // stream already closed
            }
          };

          pushLine({ tick: 1 });
          lastTickMs = Date.now();
          const heartbeat = setInterval(() => {
            const now = Date.now();
            if (now - lastTickMs >= 2800) {
              lastTickMs = now;
              pushLine({ tick: 1 });
            }
          }, 2800);

          try {
            // Stream upstream with 28s idle-between-tokens timeout + 55s hard ceiling
            const subqRes = await callSubqChatCompletion({
              systemPrompt: STATIC_BATCH_SYSTEM_PROMPT,
              userPrompt,
              reasoningEffort: 'low',
              idleTimeoutMs: 28000,
              timeoutMs: 55000,
              stream: true,
              signal: req.signal,
              onTokenActivity: () => {
                const now = Date.now();
                if (now - lastTickMs >= 1500) {
                  lastTickMs = now;
                  pushLine({ tick: 1 });
                }
              },
            });

            if (req.signal?.aborted || subqRes.status === 499) {
              pushLine({ error: 'Request cancelled by user.', status: 499 });
            } else if (!subqRes.ok) {
              pushLine({
                error: subqRes.error || humanizeSubqError(subqRes.status),
                status: subqRes.status >= 400 ? subqRes.status : 502,
                detail: subqRes.detail || subqRes.error,
                latencyMs: subqRes.latencyMs,
              });
            } else {
              const out = buildNormalizedResult(
                subqRes.content,
                subqRes.latencyMs,
                subqRes.usedSchemaFallback,
                subqRes.finishReason
              );
              pushLine(out.payload);
            }
          } catch (streamErr) {
            const msg =
              streamErr instanceof Error
                ? streamErr.message
                : 'Internal batch generation error';
            pushLine({ error: msg, status: 500, detail: msg });
          } finally {
            clearInterval(heartbeat);
            if (!closed) {
              closed = true;
              try {
                controller.close();
              } catch {
                // already closed
              }
            }
          }
        },
      });

      return new NextResponse(stream, {
        headers: {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no',
        },
      });
    }

    // Standard JSON fallback path with 28s idle-between-tokens + 55s hard ceiling
    const subqRes = await callSubqChatCompletion({
      systemPrompt: STATIC_BATCH_SYSTEM_PROMPT,
      userPrompt,
      reasoningEffort: 'low',
      idleTimeoutMs: 28000,
      timeoutMs: 55000,
      stream: true,
      signal: req.signal,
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

    const out = buildNormalizedResult(
      subqRes.content,
      subqRes.latencyMs,
      subqRes.usedSchemaFallback,
      subqRes.finishReason
    );
    return NextResponse.json(out.payload, { status: out.status });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Internal batch generation error';
    return NextResponse.json(
      { error: message, status: 500, detail: message },
      { status: 500 }
    );
  }
}
