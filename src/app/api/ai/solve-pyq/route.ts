import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, isAdminConfigured } from '@/lib/firebaseAdmin';
import { IITM_2027_CALC_PREFIX } from '@/lib/gateElitePrompts';
import { normalizeEndpoint, resolveSubqModel } from '@/lib/generateTestServer';
import { sanitizeAndParseJson } from '@/lib/jsonRepair';
import { PyqSolution } from '@/types';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

interface SolvePyqBody {
  pyqId: string;
  title?: string;
  subject?: string;
  year?: number;
  type?: string;
  marks?: number;
  question: string;
  options?: string[];
  link?: string;
}

interface RawSolvedPyq {
  finalAnswer?: string | string[];
  stepByStepSolution?: string;
  wrongOptionReasons?: string | Record<string, string>;
  gateTrapAlert?: string;
  shortcutTrickAndFormula?: string;
  shortRevisionNote?: string;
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

    const body = (await req.json()) as SolvePyqBody;
    const {
      pyqId,
      title = 'GATE CSE PYQ',
      subject = 'Computer Science',
      year = 2023,
      type = 'MCQ',
      marks = 2,
      question,
      options,
    } = body;

    const apiKey = (process.env.SUBQ_API_KEY || '').trim();
    const baseUrl = (process.env.SUBQ_BASE_URL || 'https://api.subq.ai/v1').trim();
    const model = resolveSubqModel();

    if (!apiKey) {
      const offline: PyqSolution = {
        pyqId,
        finalAnswer: 'Set SUBQ_API_KEY for AI Solve — Verify on GateOverflow',
        stepByStepSolution: `Connect \`SUBQ_API_KEY\` in \`.env.local\` or Vercel Environment Variables to run live SubQ derivation for **${title}** (${subject}). Meanwhile, tap **GateOverflow Discussion ↗** to review the official community solution.`,
        wrongOptionReasons:
          'Option-by-option analysis is unlocked when SubQ API is connected.',
        gateTrapAlert: `Always double-check ${subject} boundary conditions, quantifier scope, and unit conversions before locking your answer.`,
        shortcutTrickAndFormula:
          'Check extreme/minimal base cases first to eliminate invalid options rapidly.',
        shortRevisionNote: `${title} (${subject} • ${marks}M): Cross-verify final answer via GateOverflow Discussion.`,
        solvedAt: new Date().toISOString(),
      };
      return NextResponse.json({ solution: offline, fallback: true });
    }

    const systemPrompt = `You are ApnaNil, an IIT Madras GATE CSE 2027 professor & AIR 10 mentor.
${IITM_2027_CALC_PREFIX}
Solve the given GATE Previous Year Question with complete mathematical rigor and return ONLY valid JSON.
Escape all JSON backslashes properly (e.g., "\\\\frac{a}{b}", "\\\\Sigma", "\\\\theta").
Strict JSON schema:
{
  "finalAnswer": "A" (for MCQ) | "A, C" (for MSQ) | "42.5" (for NAT),
  "stepByStepSolution": "Crisp step-by-step KaTeX derivation, zero skipped steps",
  "wrongOptionReasons": {"A":"...","B":"...","C":"...","D":"..."} (for MCQ/MSQ) or concise common-error string (for NAT),
  "gateTrapAlert": "1-2 sentence warning highlighting the exact examiner trap",
  "shortcutTrickAndFormula": "Fastest exam-hall trick + key KaTeX shortcut formula",
  "shortRevisionNote": "2-line high-yield short revision takeaway"
}`;

    const optionsBlock =
      options && options.length > 0
        ? `\nOptions:\n${options
            .map((o, idx) => `${String.fromCharCode(65 + idx)}. ${o}`)
            .join('\n')}`
        : '';

    const userPrompt = `PYQ Metadata: ${title} | Subject: ${subject} | Year: ${year} | Type: ${type} | Marks: ${marks}

Question:
${question}${optionsBlock}`;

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
            reasoning_effort: 'low',
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
          }),
        });
        clearTimeout(timeout);

        if (res.status === 429 || res.status >= 500) {
          await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)));
          continue;
        }
        if (!res.ok) {
          const txt = await res.text().catch(() => '');
          return NextResponse.json(
            { error: `SubQ HTTP ${res.status}: ${txt.slice(0, 140)}` },
            { status: res.status }
          );
        }

        const data = await res.json();
        const raw = data?.choices?.[0]?.message?.content || '';
        const parsed = sanitizeAndParseJson<RawSolvedPyq>(raw);

        const finalAns = Array.isArray(parsed.finalAnswer)
          ? parsed.finalAnswer.join(', ')
          : String(parsed.finalAnswer || 'See derivation');

        const solution: PyqSolution = {
          pyqId,
          finalAnswer: finalAns,
          stepByStepSolution: String(
            parsed.stepByStepSolution || 'Step-by-step derivation.'
          ),
          wrongOptionReasons:
            parsed.wrongOptionReasons ||
            'Check boundary cases and quantifier scope carefully.',
          gateTrapAlert: String(
            parsed.gateTrapAlert || 'Verify units and boundary constraints first.'
          ),
          shortcutTrickAndFormula: String(
            parsed.shortcutTrickAndFormula || 'Test with minimal edge cases first.'
          ),
          shortRevisionNote: String(
            parsed.shortRevisionNote || `${title}: Verify key invariants.`
          ),
          solvedAt: new Date().toISOString(),
        };

        return NextResponse.json({ solution, fallback: false });
      } catch (err) {
        clearTimeout(timeout);
        if (attempt === 2) {
          return NextResponse.json(
            { error: err instanceof Error ? err.message : 'Solve PYQ failed' },
            { status: 500 }
          );
        }
      }
    }

    return NextResponse.json({ error: 'Unable to solve PYQ' }, { status: 502 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Solve PYQ API error' },
      { status: 500 }
    );
  }
}
