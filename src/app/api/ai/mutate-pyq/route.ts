import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, isAdminConfigured } from '@/lib/firebaseAdmin';
import { buildPyqMutationPrompts } from '@/lib/gateElitePrompts';
import { sanitizeAndParseJson } from '@/lib/jsonRepair';
import { callSubqChatCompletion, hasSubqApiKey } from '@/lib/subqClient';
import {
  MutatedPyqResult,
  MutationTwistLevel,
  QuestionType,
} from '@/types';

export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

interface MutatePyqBody {
  pyqId: string;
  questionText: string;
  options?: string[];
  subject: string;
  year?: number;
  twistLevel?: MutationTwistLevel;
}

interface RawMutatedPyq {
  mutatedQuestion?: string;
  questionType?: string;
  options?: string[];
  correctAnswer?: string | string[];
  natRange?: { min?: number; max?: number };
  whatChanged?: string;
  whyAnswerFlipped?: string;
  derivation?: string;
  gateTrap?: string;
  shortcut?: string;
}

function buildOfflineMutation(params: {
  pyqId: string;
  questionText: string;
  subject: string;
  year?: number;
  twistLevel: MutationTwistLevel;
}): MutatedPyqResult {
  const cacheKey = `${params.pyqId}_${params.twistLevel}`;
  const isChallenge = params.twistLevel === 'harvard_oxford_challenge';
  return {
    cacheKey,
    pyqId: params.pyqId,
    twistLevel: params.twistLevel,
    mutatedQuestion: isChallenge
      ? `**(Oxford / Harvard Twist on GATE ${params.year || 'PYQ'} · ${params.subject})**\n\nConsider the following constrained boundary variant of this ${params.subject} problem: suppose all tie-breaking rules invert strictly ($\\le$ becomes $<$) AND input sizes may be empty/zero-capacity.\n\nWhich boundary property STILL holds unconditionally across ALL adversarial inputs?`
      : `**(IIT Twist on GATE ${params.year || 'PYQ'} · ${params.subject})**\n\nKeeping the core ${params.subject} setup, replace the default greedy/FIFO assumption with worst-case adversarial tie-breaking and invert the key inequality boundary.\n\nHow does the invariant change under this strict boundary mutation?`,
    questionType: 'MCQ',
    options: [
      'Only the tight equality bound flips while asymptotic growth / feasibility invariant remains unchanged',
      'All edge-case inputs become equivalent to the average case',
      'The worst-case complexity degrades quadratically on every input',
      'The property becomes undecidable even on finite bounded inputs',
    ],
    correctAnswer: 'A',
    whatChanged: isChallenge
      ? 'Converted boundary <= to strict < and permitted zero/empty adversarial corner cases'
      : 'Twisted core constraint / replacement policy to invert tie-break boundary behavior',
    whyAnswerFlipped:
      'Connect SUBQ_API_KEY on the server to mutate the live GateR PYQ numbers and trace why the original choice flips.',
    derivation:
      'Check exact strict inequality cases first; equality boundaries often decide GATE 2-mark tie-breakers.',
    gateTrap:
      'Never assume original PYQ invariants survive when <= flips to < or empty inputs become valid.',
    shortcut: 'Test boundary n=0 and n=1 equality points before evaluating general inputs.',
    subject: params.subject,
    originalYear: params.year,
    createdAt: new Date().toISOString(),
  };
}

function normalizeMutatedResult(
  parsed: RawMutatedPyq,
  params: {
    cacheKey: string;
    pyqId: string;
    twistLevel: MutationTwistLevel;
    questionText: string;
    subject: string;
    year?: number;
  }
): MutatedPyqResult {
  const rawType = String(parsed.questionType || 'MCQ').toUpperCase();
  const questionType: QuestionType =
    rawType === 'MSQ' || rawType === 'NAT' ? rawType : 'MCQ';

  const cleanOptions =
    questionType === 'NAT'
      ? undefined
      : Array.isArray(parsed.options) && parsed.options.length >= 2
        ? parsed.options.slice(0, 4).map(String)
        : ['Option A', 'Option B', 'Option C', 'Option D'];

  const correctAnswer =
    questionType === 'MSQ'
      ? Array.isArray(parsed.correctAnswer)
        ? parsed.correctAnswer
            .flatMap((s) => String(s).split(/[\s,;]+/))
            .map((s) => s.trim().toUpperCase())
            .filter((s) => /^[A-D]$/.test(s))
        : String(parsed.correctAnswer || 'A')
            .split(/[\s,;]+/)
            .map((s) => s.trim().toUpperCase())
            .filter((s) => /^[A-D]$/.test(s))
      : String(parsed.correctAnswer ?? (questionType === 'NAT' ? '0' : 'A')).trim();

  if (Array.isArray(correctAnswer) && correctAnswer.length === 0) {
    correctAnswer.push('A');
  }

  const natRange =
    questionType === 'NAT' &&
    parsed.natRange &&
    typeof parsed.natRange.min === 'number' &&
    typeof parsed.natRange.max === 'number'
      ? { min: parsed.natRange.min, max: parsed.natRange.max }
      : undefined;

  return {
    cacheKey: params.cacheKey,
    pyqId: params.pyqId,
    twistLevel: params.twistLevel,
    mutatedQuestion:
      String(parsed.mutatedQuestion || '').trim() || params.questionText,
    questionType,
    options: cleanOptions,
    correctAnswer,
    natRange,
    whatChanged:
      parsed.whatChanged ||
      'Modified boundary condition / algorithmic constraint from original PYQ.',
    whyAnswerFlipped:
      parsed.whyAnswerFlipped ||
      'This constraint twist alters the critical invariant governing optimality or correctness.',
    derivation:
      parsed.derivation || 'Apply first-principles GATE CSE derivation step-by-step.',
    gateTrap:
      parsed.gateTrap ||
      'Re-evaluate invariants whenever a core PYQ constraint flips.',
    shortcut:
      parsed.shortcut || 'Check equality bounds and resource boundaries first.',
    subject: params.subject,
    originalYear: params.year,
    createdAt: new Date().toISOString(),
  };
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

    const body = (await req.json()) as MutatePyqBody;
    const {
      pyqId,
      questionText,
      options,
      subject = 'Computer Science',
      year,
      twistLevel = 'iit_twist',
    } = body;

    if (!pyqId || !questionText) {
      return NextResponse.json(
        { error: 'pyqId and questionText are required' },
        { status: 400 }
      );
    }

    const cacheKey = `${pyqId}_${twistLevel}`;

    if (!hasSubqApiKey()) {
      return NextResponse.json({
        mutation: buildOfflineMutation({
          pyqId,
          questionText,
          subject,
          year,
          twistLevel,
        }),
        fallback: true,
      });
    }

    const { systemPrompt, userPrompt } = buildPyqMutationPrompts({
      questionText,
      options,
      subject,
      year,
      twistLevel,
    });

    let lastError = 'Unable to parse mutated question right now.';
    let lastStatus = 502;

    // Fast reliable SubQ call: model=subq-savant-1.4, reasoning_effort=low, stream=true, NO response_format
    // Automatic 1-time retry if JSON extraction fails
    for (let attempt = 0; attempt < 2; attempt++) {
      if (req.signal?.aborted) {
        return NextResponse.json(
          { error: 'Mutation request cancelled' },
          { status: 499 }
        );
      }

      const attemptUserPrompt =
        attempt === 0
          ? userPrompt
          : `${userPrompt}\n\nCRITICAL: Your prior response was not clean JSON. Output ONLY a single valid JSON object starting with { and ending with }. Derive step-by-step in "derivation" FIRST, then match "correctAnswer" strictly.`;

      const subqRes = await callSubqChatCompletion({
        systemPrompt,
        userPrompt: attemptUserPrompt,
        reasoningEffort: 'low',
        stream: true,
        timeoutMs: 55000,
        signal: req.signal,
      });

      if (req.signal?.aborted || subqRes.status === 499) {
        return NextResponse.json(
          { error: 'Mutation request cancelled' },
          { status: 499 }
        );
      }

      if (!subqRes.ok) {
        lastStatus = subqRes.status;
        lastError = subqRes.error || `SubQ HTTP ${subqRes.status}`;
        if (subqRes.status === 401 || subqRes.status === 403) {
          return NextResponse.json(
            { error: lastError },
            { status: subqRes.status }
          );
        }
        continue;
      }

      try {
        const parsed = sanitizeAndParseJson<RawMutatedPyq>(subqRes.content);
        if (
          parsed &&
          typeof parsed.mutatedQuestion === 'string' &&
          parsed.mutatedQuestion.trim().length >= 20
        ) {
          const mutation = normalizeMutatedResult(parsed, {
            cacheKey,
            pyqId,
            twistLevel,
            questionText,
            subject,
            year,
          });
          return NextResponse.json({
            mutation,
            fallback: false,
            latencyMs: subqRes.latencyMs,
          });
        }
        lastError = 'SubQ returned incomplete mutation JSON — retrying cleanly.';
      } catch {
        lastError = 'Invalid JSON returned by SubQ — tap Mutate Again.';
      }
    }

    return NextResponse.json(
      { error: lastError, status: lastStatus },
      { status: lastStatus >= 400 ? lastStatus : 502 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Mutate PYQ failed' },
      { status: 500 }
    );
  }
}
