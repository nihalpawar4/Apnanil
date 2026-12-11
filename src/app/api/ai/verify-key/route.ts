import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, isAdminConfigured } from '@/lib/firebaseAdmin';
import { buildBlindKeyVerifierPrompts } from '@/lib/gateElitePrompts';
import { sanitizeAndParseJson } from '@/lib/jsonRepair';
import {
  compareVerifiedAnswerWithOriginal,
  normalizeVerifiedKey,
} from '@/lib/keyVerifyHelper';
import { callSubqChatCompletion, hasSubqApiKey } from '@/lib/subqClient';
import { KeyVerificationResult, QuestionType } from '@/types';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

interface VerifyKeyRequestBody {
  questionText?: string;
  questionType?: QuestionType;
  options?: string[];
  originalAnswer?: string | string[];
  originalNatRange?: { min: number; max: number };
  subject?: string;
  marks?: number;
  testId?: string;
  questionId?: string;
}

interface RawBlindVerification {
  verifiedExplanation?: string;
  confidence?: string;
  verifiedAnswer?: string | string[];
  natRange?: { min?: number; max?: number };
}

function normalizeConfidence(raw?: string): KeyVerificationResult['confidence'] {
  const val = String(raw || '').toLowerCase();
  if (val.includes('low')) return 'Low';
  if (val.includes('med')) return 'Medium';
  return 'High';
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

    const body = (await req.json()) as VerifyKeyRequestBody;
    const questionText = String(body.questionText || '').trim();
    const questionType: QuestionType =
      body.questionType === 'MSQ' || body.questionType === 'NAT'
        ? body.questionType
        : 'MCQ';
    const options = Array.isArray(body.options) ? body.options : undefined;
    const originalAnswer = body.originalAnswer ?? (questionType === 'MSQ' ? [] : '');

    if (!questionText) {
      return NextResponse.json(
        { error: 'questionText is required for verification' },
        { status: 400 }
      );
    }

    if (!hasSubqApiKey()) {
      return NextResponse.json(
        {
          error:
            'SUBQ_API_KEY is missing on the server — set it in environment variables to run Deep Mode Key Verification.',
        },
        { status: 503 }
      );
    }

    // STRICT BLIND PASS: buildBlindKeyVerifierPrompts never accepts originalAnswer or originalNatRange
    const { systemPrompt, userPrompt } = buildBlindKeyVerifierPrompts({
      questionText,
      questionType,
      options,
      subject: body.subject,
      marks: body.marks,
    });

    let lastError = 'Unable to parse deep verification JSON.';
    let lastStatus = 502;

    // Call SubQ subq-savant-1.4 with reasoning_effort="high", stream=true, NO response_format
    for (let attempt = 0; attempt < 2; attempt++) {
      if (req.signal?.aborted) {
        return NextResponse.json(
          { error: 'Verification request cancelled' },
          { status: 499 }
        );
      }

      const attemptUserPrompt =
        attempt === 0
          ? userPrompt
          : `${userPrompt}\n\nCRITICAL: Return ONLY a single raw JSON object starting with { and ending with }. Derive in "verifiedExplanation" first, then output "confidence" and "verifiedAnswer".`;

      const subqRes = await callSubqChatCompletion({
        systemPrompt,
        userPrompt: attemptUserPrompt,
        reasoningEffort: 'high',
        stream: true,
        timeoutMs: attempt === 0 ? 54000 : 20000,
        signal: req.signal,
      });

      if (req.signal?.aborted || subqRes.status === 499) {
        return NextResponse.json(
          { error: 'Verification request cancelled' },
          { status: 499 }
        );
      }

      if (!subqRes.ok) {
        lastStatus = subqRes.status;
        lastError = subqRes.error || `SubQ HTTP ${subqRes.status}`;
        if (
          subqRes.status === 401 ||
          subqRes.status === 403 ||
          subqRes.latencyMs > 38000
        ) {
          return NextResponse.json(
            { error: lastError },
            { status: subqRes.status }
          );
        }
        continue;
      }

      try {
        const parsed = sanitizeAndParseJson<RawBlindVerification>(subqRes.content);
        if (
          parsed &&
          parsed.verifiedAnswer !== undefined &&
          String(parsed.verifiedExplanation || '').trim().length > 10
        ) {
          const { verifiedAnswer, verifiedNatRange } = normalizeVerifiedKey(
            questionType,
            parsed.verifiedAnswer,
            parsed.natRange
          );

          const status = compareVerifiedAnswerWithOriginal({
            questionType,
            originalAnswer,
            originalNatRange: body.originalNatRange,
            verifiedAnswer,
            verifiedNatRange,
          });

          const verification: KeyVerificationResult = {
            status,
            originalAnswer,
            verifiedAnswer,
            ...(verifiedNatRange ? { verifiedNatRange } : {}),
            confidence: normalizeConfidence(parsed.confidence),
            verifiedExplanation: String(parsed.verifiedExplanation || '').trim(),
            keyApplied: false,
            verifiedAt: new Date().toISOString(),
          };

          return NextResponse.json({
            verification,
            testId: body.testId,
            questionId: body.questionId,
            latencyMs: subqRes.latencyMs,
          });
        }
        lastError = 'SubQ returned incomplete verification JSON — retrying cleanly.';
      } catch {
        lastError = 'Invalid JSON returned during deep verification.';
      }
    }

    return NextResponse.json(
      { error: lastError, status: lastStatus },
      { status: lastStatus >= 400 ? lastStatus : 502 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Verify Key failed' },
      { status: 500 }
    );
  }
}
