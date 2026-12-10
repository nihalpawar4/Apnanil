import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, isAdminConfigured } from '@/lib/firebaseAdmin';
import { buildDistractorAnatomyPrompts } from '@/lib/gateElitePrompts';
import { sanitizeAndParseJson } from '@/lib/jsonRepair';
import { isKeyPendingQuestion } from '@/lib/scoring';
import { callSubqChatCompletion, hasSubqApiKey } from '@/lib/subqClient';
import { DistractorAnatomyItem, DistractorAnatomyResult, Question } from '@/types';

export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

interface DistractorRequestBody {
  questionId?: string;
  questionText?: string;
  questionType?: 'MCQ' | 'MSQ' | 'NAT';
  options?: string[];
  correctAnswer?: string | string[];
  subject?: string;
}

interface RawDistractorResponse {
  instantEliminationCue?: string;
  distractors?: Array<{
    optionLabel?: string;
    examinerTrap?: string;
    whyItFailsHere?: string;
    whenItWouldBeTrue?: string;
  }>;
}

function resolveWrongOptionLetters(
  options: string[],
  questionType: 'MCQ' | 'MSQ',
  correctAnswer?: string | string[]
): { wrongLetters: string[]; correctLabel?: string } {
  const letters = options.map((_, i) => String.fromCharCode(65 + i));
  const synthetic = { correctAnswer: correctAnswer || '' } as Pick<
    Question,
    'correctAnswer'
  >;
  if (!correctAnswer || isKeyPendingQuestion(synthetic as Question)) {
    return { wrongLetters: [] };
  }

  const rawList = Array.isArray(correctAnswer)
    ? correctAnswer
    : String(correctAnswer).split(/[\s,;]+/);
  const correctSet = new Set(
    rawList
      .flatMap((token) =>
        Array.from(
          String(token).toUpperCase().matchAll(/\b([A-D])\b/g),
          (m) => m[1]
        )
      )
      .filter(Boolean)
  );

  if (correctSet.size === 0) return { wrongLetters: [] };

  const wrongLetters = letters.filter((l) => !correctSet.has(l));
  const correctLabel =
    questionType === 'MSQ'
      ? Array.from(correctSet).sort().join(', ')
      : Array.from(correctSet)[0];

  return { wrongLetters, correctLabel };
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

    const body = (await req.json()) as DistractorRequestBody;
    const questionId = String(body.questionId || '').trim();
    const questionText = String(body.questionText || '').trim();
    const questionType = body.questionType;
    const options = Array.isArray(body.options) ? body.options : [];

    if (!questionId || !questionText) {
      return NextResponse.json(
        { error: 'questionId and questionText are required' },
        { status: 400 }
      );
    }

    if (questionType !== 'MCQ' && questionType !== 'MSQ') {
      return NextResponse.json(
        { error: 'Distractor Anatomy supports MCQ and MSQ questions only.' },
        { status: 400 }
      );
    }

    if (options.length < 2) {
      return NextResponse.json(
        { error: 'At least 2 options are required for distractor analysis.' },
        { status: 400 }
      );
    }

    if (!hasSubqApiKey()) {
      return NextResponse.json(
        {
          error:
            'SUBQ_API_KEY is missing on the server — set it in environment variables to analyze wrong options.',
        },
        { status: 503 }
      );
    }

    const { wrongLetters, correctLabel } = resolveWrongOptionLetters(
      options,
      questionType,
      body.correctAnswer
    );

    const { systemPrompt, userPrompt } = buildDistractorAnatomyPrompts({
      questionText,
      questionType,
      options,
      wrongOptionLetters: wrongLetters,
      correctAnswerLabel: correctLabel,
      subject: body.subject,
    });

    let lastError = 'Unable to parse distractor anatomy JSON.';
    let lastStatus = 502;

    // SubQ constraints: model=subq-savant-1.4, reasoning_effort="low", stream=true, NO response_format
    for (let attempt = 0; attempt < 2; attempt++) {
      if (req.signal?.aborted) {
        return NextResponse.json({ error: 'Request cancelled' }, { status: 499 });
      }

      const attemptUserPrompt =
        attempt === 0
          ? userPrompt
          : `${userPrompt}\n\nCRITICAL: Output ONLY a raw JSON object starting with { and ending with }. Include "instantEliminationCue" and "distractors" array with optionLabel, examinerTrap, whyItFailsHere, whenItWouldBeTrue.`;

      const subqRes = await callSubqChatCompletion({
        systemPrompt,
        userPrompt: attemptUserPrompt,
        reasoningEffort: 'low',
        stream: true,
        timeoutMs: 55000,
        signal: req.signal,
      });

      if (req.signal?.aborted || subqRes.status === 499) {
        return NextResponse.json({ error: 'Request cancelled' }, { status: 499 });
      }

      if (!subqRes.ok) {
        lastStatus = subqRes.status;
        lastError = subqRes.error || `SubQ HTTP ${subqRes.status}`;
        if (subqRes.status === 401 || subqRes.status === 403) {
          return NextResponse.json({ error: lastError }, { status: subqRes.status });
        }
        continue;
      }

      try {
        const parsed = sanitizeAndParseJson<RawDistractorResponse>(subqRes.content);
        const rawItems = Array.isArray(parsed?.distractors)
          ? parsed.distractors
          : [];

        if (rawItems.length > 0) {
          const seenLabels = new Set<string>();
          const normalizedDistractors: DistractorAnatomyItem[] = [];

          for (const item of rawItems) {
            const labelMatch = String(item.optionLabel || '')
              .toUpperCase()
              .match(/[A-D]/);
            const optionLabel = labelMatch ? labelMatch[0] : '';
            if (!optionLabel || seenLabels.has(optionLabel)) continue;
            if (wrongLetters.length > 0 && !wrongLetters.includes(optionLabel)) {
              continue;
            }
            seenLabels.add(optionLabel);
            normalizedDistractors.push({
              optionLabel,
              examinerTrap:
                String(item.examinerTrap || '').trim() ||
                'Skipped boundary check or misapplied base formula.',
              whyItFailsHere:
                String(item.whyItFailsHere || '').trim() ||
                'Contradicts the stated problem constraints.',
              whenItWouldBeTrue:
                String(item.whenItWouldBeTrue || '').trim() ||
                'Would only hold if the underlying boundary condition or addressing rule flipped.',
            });
          }

          if (normalizedDistractors.length > 0) {
            const anatomy: DistractorAnatomyResult = {
              questionId,
              instantEliminationCue:
                String(parsed.instantEliminationCue || '').trim() ||
                'Check units, extreme/empty boundary values, and monotonicity first to drop 2 options rapidly.',
              distractors: normalizedDistractors,
              cachedAt: new Date().toISOString(),
            };
            return NextResponse.json({
              anatomy,
              latencyMs: subqRes.latencyMs,
            });
          }
        }
        lastError = 'SubQ returned incomplete distractor JSON — retrying cleanly.';
      } catch {
        lastError = 'Invalid JSON returned by SubQ — tap Retry.';
      }
    }

    return NextResponse.json(
      { error: lastError, status: lastStatus },
      { status: lastStatus >= 400 ? lastStatus : 502 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Distractor anatomy failed' },
      { status: 500 }
    );
  }
}
