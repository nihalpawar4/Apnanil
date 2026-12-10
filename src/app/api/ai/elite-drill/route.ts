import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, isAdminConfigured } from '@/lib/firebaseAdmin';
import {
  GenerateBatchBody,
  generateTestBatch,
  normalizeEndpoint,
  resolveSubqModel,
} from '@/lib/generateTestServer';
import { sanitizeAndParseJson } from '@/lib/jsonRepair';

export const runtime = 'nodejs';

interface VerifyCounterexampleBody {
  action: 'verify_counterexample';
  claim: string;
  question: string;
  typedInput: string;
  subject?: string;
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

    const body = (await req.json()) as
      | GenerateBatchBody
      | VerifyCounterexampleBody;

    if ('action' in body && body.action === 'verify_counterexample') {
      const apiKey = (process.env.SUBQ_API_KEY || '').trim();
      const baseUrl = (
        process.env.SUBQ_BASE_URL || 'https://api.subq.ai/v1'
      ).trim();
      const model = resolveSubqModel();

      if (!apiKey) {
        return NextResponse.json({
          breaksClaim: false,
          explanation:
            'Exact key not matched locally; connect SUBQ_API_KEY for semantic counterexample checking or pick from the options.',
        });
      }

      const systemPrompt = `You are a formal computer science verifier.
Evaluate whether the student's proposed counterexample input legitimately breaks the claim within the context of the GATE CSE question.
Return ONLY valid JSON:
{
  "breaksClaim": true | false,
  "explanation": "1-2 concise sentences tracing why this input does or does not violate the claim."
}`;

      const userPrompt = `Subject: ${body.subject || 'CS'}\nQuestion: ${body.question}\nClaim: ${body.claim}\nStudent Counterexample Input: ${body.typedInput}`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 16000);
      try {
        // SubQ reasoning model requirement: omit temperature, top_p, frequency_penalty, presence_penalty
        const res = await fetch(normalizeEndpoint(baseUrl), {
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
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        const raw = data?.choices?.[0]?.message?.content || '';
        const parsed = sanitizeAndParseJson<{
          breaksClaim?: boolean;
          explanation?: string;
        }>(raw);

        return NextResponse.json({
          breaksClaim: Boolean(parsed.breaksClaim),
          explanation:
            parsed.explanation ||
            'Compare your input directly against the official edge-case trace.',
        });
      } catch {
        clearTimeout(timeout);
        return NextResponse.json({
          breaksClaim: false,
          explanation:
            'Could not verify custom expression remotely right now — pick a listed option or check the trace.',
        });
      }
    }

    const { status, payload } = await generateTestBatch(body as GenerateBatchBody);
    return NextResponse.json(payload, { status });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Elite drill route failed' },
      { status: 500 }
    );
  }
}
