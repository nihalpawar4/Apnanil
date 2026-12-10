import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, isAdminConfigured } from '@/lib/firebaseAdmin';
import { buildInstinctEvalPrompts } from '@/lib/gateElitePrompts';
import { sanitizeAndParseJson } from '@/lib/jsonRepair';
import { callSubqChatCompletion, hasSubqApiKey } from '@/lib/subqClient';
import { InstinctEvaluation, QuestionType } from '@/types';

export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

interface InstinctEvalBody {
  questionId?: string;
  questionText?: string;
  questionType?: QuestionType;
  options?: string[];
  marks?: 1 | 2;
  subject?: string;
  year?: number;
}

interface RawInstinctEval {
  recommendedCall?: string;
  estimatedSolveTimeSec?: number;
  timeToMarksVerdict?: string;
  thirtySecondShortcut?: string;
  redFlagsToSpot?: string;
  verifiedAnswer?: string | string[];
  solutionPreview?: string;
}

function normalizeRecommendedCall(
  raw?: string
): InstinctEvaluation['recommendedCall'] {
  const val = String(raw || '').toLowerCase();
  if (val.includes('skip') || val.includes('hard')) return 'hard_skip';
  if (val.includes('round') || val.includes('2') || val.includes('defer')) {
    return 'round_2';
  }
  return 'solve_now';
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

    const body = (await req.json()) as InstinctEvalBody;
    const questionId = String(body.questionId || '').trim();
    const questionText = String(body.questionText || '').trim();
    const questionType: QuestionType =
      body.questionType === 'MSQ' || body.questionType === 'NAT'
        ? body.questionType
        : 'MCQ';

    if (!questionId || !questionText) {
      return NextResponse.json(
        { error: 'questionId and questionText are required' },
        { status: 400 }
      );
    }

    if (!hasSubqApiKey()) {
      return NextResponse.json(
        {
          error:
            'SUBQ_API_KEY is missing on server — connect it in environment variables to evaluate Round-1 calls.',
        },
        { status: 503 }
      );
    }

    const { systemPrompt, userPrompt } = buildInstinctEvalPrompts({
      questionText,
      questionType,
      options: body.options,
      marks: body.marks,
      subject: body.subject,
      year: body.year,
    });

    let lastError = 'Unable to parse instinct evaluation JSON.';
    let lastStatus = 502;

    // SubQ rules: subq-savant-1.4, reasoning_effort="low", stream=true, NO response_format
    for (let attempt = 0; attempt < 2; attempt++) {
      if (req.signal?.aborted) {
        return NextResponse.json({ error: 'Request cancelled' }, { status: 499 });
      }

      const attemptPrompt =
        attempt === 0
          ? userPrompt
          : `${userPrompt}\n\nCRITICAL: Return ONLY a raw JSON object starting with { and ending with } containing recommendedCall, estimatedSolveTimeSec, timeToMarksVerdict, thirtySecondShortcut, redFlagsToSpot, verifiedAnswer, solutionPreview.`;

      const subqRes = await callSubqChatCompletion({
        systemPrompt,
        userPrompt: attemptPrompt,
        reasoningEffort: 'low',
        stream: true,
        timeoutMs: 45000,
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
        const parsed = sanitizeAndParseJson<RawInstinctEval>(subqRes.content);
        if (
          parsed &&
          (parsed.recommendedCall || parsed.timeToMarksVerdict)
        ) {
          const recommendedCall = normalizeRecommendedCall(
            parsed.recommendedCall
          );
          const rawSec = Number(parsed.estimatedSolveTimeSec);
          const estimatedSolveTimeSec =
            !Number.isNaN(rawSec) && rawSec >= 15 && rawSec <= 900
              ? Math.round(rawSec)
              : recommendedCall === 'solve_now'
                ? 85
                : recommendedCall === 'round_2'
                  ? 210
                  : 340;

          const evaluation: InstinctEvaluation = {
            questionId,
            recommendedCall,
            estimatedSolveTimeSec,
            timeToMarksVerdict:
              String(parsed.timeToMarksVerdict || '').trim() ||
              'Evaluated marks-to-time trade-off against GATE Round-1 pacing.',
            thirtySecondShortcut:
              String(parsed.thirtySecondShortcut || '').trim() ||
              'No shortcut exists — full trace required, which confirms Round 2 / Skip.',
            redFlagsToSpot:
              String(parsed.redFlagsToSpot || '').trim() ||
              'Watch for multi-case constraints or multi-step numerical units in first 10s.',
            verifiedAnswer: parsed.verifiedAnswer,
            solutionPreview: parsed.solutionPreview
              ? String(parsed.solutionPreview).trim()
              : undefined,
            cachedAt: new Date().toISOString(),
          };

          return NextResponse.json({
            evaluation,
            latencyMs: subqRes.latencyMs,
          });
        }
        lastError = 'SubQ returned incomplete instinct JSON — retrying cleanly.';
      } catch {
        lastError = 'Invalid JSON returned by instinct evaluator.';
      }
    }

    return NextResponse.json(
      { error: lastError, status: lastStatus },
      { status: lastStatus >= 400 ? lastStatus : 502 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Instinct eval failed' },
      { status: 500 }
    );
  }
}
