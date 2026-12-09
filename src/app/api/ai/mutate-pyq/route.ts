import { NextRequest, NextResponse } from 'next/server';
import { buildPyqMutationPrompts } from '@/lib/gateElitePrompts';
import { sanitizeAndParseJson } from '@/lib/jsonRepair';
import {
  MutatedPyqResult,
  MutationTwistLevel,
  QuestionType,
} from '@/types';

export const runtime = 'nodejs';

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

function normalizeEndpoint(baseUrl: string): string {
  const clean = (baseUrl || 'https://api.subq.ai/v1').trim().replace(/\/+$/, '');
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`;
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
      'The optimal invariant flips strictly only at the boundary equality case',
      'All original asymptotic and exact bounds remain completely unchanged',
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

export async function POST(req: NextRequest) {
  try {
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
    const apiKey = (process.env.SUBQ_API_KEY || '').trim();
    const baseUrl = (process.env.SUBQ_BASE_URL || 'https://api.subq.ai/v1').trim();
    const model = (process.env.SUBQ_MODEL || 'subq-savant-1.4').trim();

    if (!apiKey) {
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

    const endpoint = normalizeEndpoint(baseUrl);

    for (let attempt = 0; attempt < 3; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 24000);
      try {
        // SubQ reasoning model requirement: omit temperature, top_p, frequency_penalty, presence_penalty
        const res = await fetch(endpoint, {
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

        if (res.status === 429 || res.status >= 500) {
          await new Promise((r) => setTimeout(r, 450 * Math.pow(2, attempt)));
          continue;
        }
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          return NextResponse.json(
            { error: `SubQ HTTP ${res.status}: ${errText.slice(0, 140)}` },
            { status: res.status }
          );
        }

        const data = await res.json();
        const content = data?.choices?.[0]?.message?.content || '';
        const parsed = sanitizeAndParseJson<RawMutatedPyq>(content);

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
              ? parsed.correctAnswer.map((s) => String(s).trim().toUpperCase())
              : [String(parsed.correctAnswer || 'A').trim().toUpperCase()]
            : String(
                parsed.correctAnswer ?? (questionType === 'NAT' ? '0' : 'A')
              ).trim();

        const natRange =
          questionType === 'NAT' &&
          parsed.natRange &&
          typeof parsed.natRange.min === 'number' &&
          typeof parsed.natRange.max === 'number'
            ? { min: parsed.natRange.min, max: parsed.natRange.max }
            : undefined;

        const mutation: MutatedPyqResult = {
          cacheKey,
          pyqId,
          twistLevel,
          mutatedQuestion: String(parsed.mutatedQuestion || '').trim() || questionText,
          questionType,
          options: cleanOptions,
          correctAnswer,
          natRange,
          whatChanged:
            parsed.whatChanged ||
            'Modified boundary condition / algorithmic assumption from original PYQ.',
          whyAnswerFlipped:
            parsed.whyAnswerFlipped ||
            'This parameter flip alters the critical constraint governing optimality/correctness.',
          derivation: parsed.derivation || 'Apply first-principles derivation step-by-step.',
          gateTrap:
            parsed.gateTrap || 'Re-evaluate invariants whenever a single PYQ parameter flips.',
          shortcut: parsed.shortcut || 'Check equality/boundary points directly.',
          subject,
          originalYear: year,
          createdAt: new Date().toISOString(),
        };

        return NextResponse.json({ mutation, fallback: false });
      } catch {
        clearTimeout(timeout);
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
        }
      }
    }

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
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Mutate PYQ failed' },
      { status: 500 }
    );
  }
}
