import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  ChatQuizCardSpec,
  LanguageMode,
  PracticeMarksFilter,
  PracticeQuestionType,
  QuestionType,
  ReasoningLevel,
  SubqReasoningEffort,
} from '@/types';
import { getAdminAuth, isAdminConfigured } from '@/lib/firebaseAdmin';
import {
  GATE_CSE_2027_TEXTBOOKS_PREFIX,
  IITM_2027_CALC_PREFIX,
  sampleRealPyqSeeds,
} from '@/lib/gateElitePrompts';
import { callSubqChatCompletion } from '@/lib/subqClient';
import {
  normalizeMathText,
  sanitizeAndParseQuizJson,
} from '@/lib/sanitizeQuizJson';
import { VERIFIED_PYQ_FALLBACK_PACK } from '@/data/verifiedPyqs';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

interface PracticeNextRequestBody {
  topic?: string;
  questionType?: PracticeQuestionType;
  marks?: PracticeMarksFilter;
  language?: LanguageMode;
  reasoningEffort?: SubqReasoningEffort | ReasoningLevel | 'turbo' | 'deep';
  thinkPreset?: 'turbo' | 'deep' | 'max';
  avoidSnippets?: string[];
}

function mapPracticeReasoningEffort(
  reasoningEffort?: string | null,
  thinkPreset?: string | null
): SubqReasoningEffort {
  if (
    thinkPreset === 'max' ||
    reasoningEffort === 'max' ||
    reasoningEffort === 'high'
  ) {
    return 'high';
  }
  if (
    thinkPreset === 'deep' ||
    reasoningEffort === 'deep' ||
    reasoningEffort === 'medium'
  ) {
    return 'medium';
  }
  return 'low';
}

// Static <450-token cacheable prefix MUST remain first
const STATIC_PRACTICE_SYSTEM_PROMPT = `You are ApnaNil's fast IIT Madras GATE CSE 2027 Practice Question Engine.
${GATE_CSE_2027_TEXTBOOKS_PREFIX}
${IITM_2027_CALC_PREFIX}
Output ONLY ONE valid raw JSON object (no markdown fences, no commentary outside JSON):
{"type":"MCQ"|"MSQ"|"NAT","marks":1|2,"subject":"<Official GATE CSE Subject>","topic":"<Short Concept Title>","question":"<Self-contained IITM GATE question in KaTeX>","options":["...","...","...","..."],"solution":"<3-4 crisp step-by-step KaTeX derivation lines>","correctAnswer":"B"|["A","C"]|"120","tolerance":0.02,"gateTrap":"<1 concise examiner trap note>"}
CRITICAL JSON & MATH RULES:
1. Compute "solution" BEFORE "correctAnswer" in the JSON so the math guarantees 100% key accuracy.
2. Double-escape EVERY LaTeX backslash inside JSON strings ("\\\\to", "\\\\in", "\\\\text{...}", "\\\\frac{a}{b}", "\\\\times", "\\\\beta", "\\\\neq", "\\\\subseteq", "\\\\alpha").
3. NEVER wrap English prose sentences inside $...$ delimiters! Keep regular English words outside $...$ and wrap ONLY mathematical expressions/symbols (e.g., Write "SLR(1)'s FOLLOW-based reduce lookaheads fail because $= \\\\in \\\\text{FOLLOW}(R)$", NEVER "$SLR(1)'s \\\\text{FOLLOW}-based...$").
4. For NAT: omit "options" (or pass []), set "correctAnswer" to a pure numeric string ("42" or "12.50") + "tolerance".
5. For MCQ: exactly 4 distinct options and "correctAnswer" in "A"-"D". For MSQ: 4 distinct options and non-empty array of letters.`;

function inferSubjectHint(topic: string): string {
  const lower = (topic || '').toLowerCase();
  if (/\b(os|paging|virtual memory|deadlock|semaphore|mutex|cpu|schedul|process|thread|fork|page fault|tlb|inode)\b/.test(lower)) {
    return 'Operating Systems';
  }
  if (/\b(dbms|sql|normal|bcnf|3nf|serializ|b-?tree|b\+|transaction|acid|relational algebra|lock)\b/.test(lower)) {
    return 'Databases';
  }
  if (/\b(cn|tcp|udp|ip|cidr|subnet|arp|bgp|ospf|routing|sliding window|ethernet|csma|http|dns)\b/.test(lower)) {
    return 'Computer Networks';
  }
  if (/\b(toc|dfa|nfa|regex|cfg|pda|turing|decidab|undecid|regular|context[- ]free|pumping|myhill|rice)\b/.test(lower)) {
    return 'Theory of Computation';
  }
  if (/\b(compiler|lr|slr|lalr|ll\(1\)|first|follow|parser|parsing|three address|ssa|liveness|syntax|lex)\b/.test(lower)) {
    return 'Compiler Design';
  }
  if (/\b(algo|dp|dynamic programming|greedy|dijkstra|bellman|mst|kruskal|prim|recurrence|master theorem|asymptotic|fft|hashing|sort)\b/.test(lower)) {
    return 'Algorithms';
  }
  if (/\b(c |pointer|recursion|struct|array|stack|queue|linked list|bst|avl|heap|tree|graph|dfs|bfs|ds)\b/.test(lower)) {
    return 'Programming & Data Structures';
  }
  if (/\b(coa|cache|pipeline|hazard|stall|isa|ieee|floating|addressing|micro|alu|memory hierarchy)\b/.test(lower)) {
    return 'Computer Organization & Architecture';
  }
  if (/\b(digital|k-?map|boolean|flip[- ]flop|mux|adder|sequential|combinational|counter|fsm|verilog|gate)\b/.test(lower)) {
    return 'Digital Logic';
  }
  if (/\b(discrete|poset|lattice|group|graph theory|chromatic|planar|logic|predicate|quantifier|combinatorics|generating)\b/.test(lower)) {
    return 'Discrete Mathematics';
  }
  if (/\b(linear|matrix|eigen|calculus|probability|bayes|random variable|poisson|normal distribution|engg math)\b/.test(lower)) {
    return 'Engineering Mathematics';
  }
  if (/\b(aptitude|verbal|quant|percentage|ratio|syllogism|spatial)\b/.test(lower)) {
    return 'General Aptitude';
  }
  return '';
}

function normalizeQuizCardPayload(
  rawObj: Record<string, unknown>,
  requestedType?: PracticeQuestionType,
  requestedMarks?: PracticeMarksFilter
): ChatQuizCardSpec | null {
  const question = normalizeMathText(
    String(rawObj.question || rawObj.questionText || '').trim()
  );
  if (!question || question.length < 12) return null;

  let rawType = String(rawObj.type || rawObj.questionType || 'MCQ')
    .toUpperCase()
    .trim();
  if (rawType !== 'MCQ' && rawType !== 'MSQ' && rawType !== 'NAT') {
    rawType = 'MCQ';
  }
  let type = rawType as QuestionType;
  if (requestedType && requestedType !== 'MIX') {
    // Only coerce when shape supports it (options exist for MCQ/MSQ, or NAT requested)
    if (requestedType === 'NAT') {
      type = 'NAT';
    } else if (Array.isArray(rawObj.options) && rawObj.options.length >= 2) {
      type = requestedType;
    }
  }

  let rawOptions = Array.isArray(rawObj.options)
    ? rawObj.options.map((o) => normalizeMathText(String(o || '').trim())).filter(Boolean)
    : [];

  if ((type === 'MCQ' || type === 'MSQ') && rawOptions.length < 2) {
    type = 'NAT';
    rawOptions = [];
  }

  const letters = ['A', 'B', 'C', 'D'];
  let correctAnswer: string | string[] = '';
  if (type === 'NAT') {
    if (Array.isArray(rawObj.correctAnswer)) {
      correctAnswer = String(rawObj.correctAnswer[0] ?? '0').trim();
    } else {
      correctAnswer = String(rawObj.correctAnswer ?? '0').trim();
    }
  } else if (type === 'MSQ') {
    if (Array.isArray(rawObj.correctAnswer)) {
      correctAnswer = rawObj.correctAnswer
        .map((c) => String(c).trim().toUpperCase())
        .filter((c) => letters.includes(c));
    } else {
      correctAnswer = String(rawObj.correctAnswer || '')
        .toUpperCase()
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter((s) => letters.includes(s));
    }
    if ((correctAnswer as string[]).length === 0) correctAnswer = ['A'];
  } else {
    const first = Array.isArray(rawObj.correctAnswer)
      ? String(rawObj.correctAnswer[0] || 'A')
      : String(rawObj.correctAnswer || 'A');
    const clean = first.trim().toUpperCase().slice(0, 1);
    correctAnswer = letters.includes(clean) ? clean : 'A';
  }

  const marks: 1 | 2 =
    requestedMarks === 1
      ? 1
      : requestedMarks === 2
        ? 2
        : Number(rawObj.marks) === 1
          ? 1
          : 2;

  const solution = normalizeMathText(String(rawObj.solution || '').trim());
  const gateTrap = rawObj.gateTrap
    ? normalizeMathText(String(rawObj.gateTrap).trim())
    : undefined;

  return {
    id: `pq_${crypto.randomUUID().slice(0, 8)}`,
    type,
    marks,
    subject: String(rawObj.subject || 'GATE CSE').trim() || 'GATE CSE',
    topic: String(rawObj.topic || 'Concept Drill').trim() || 'Concept Drill',
    question,
    options: type === 'NAT' ? undefined : rawOptions.slice(0, 4),
    solution,
    correctAnswer,
    tolerance:
      typeof rawObj.tolerance === 'number' &&
      Number.isFinite(rawObj.tolerance) &&
      rawObj.tolerance > 0
        ? rawObj.tolerance
        : 0.02,
    gateTrap,
  };
}

function pickOfflineFallbackCard(
  requestedType?: PracticeQuestionType,
  requestedMarks?: PracticeMarksFilter
): ChatQuizCardSpec {
  const pool = VERIFIED_PYQ_FALLBACK_PACK.filter((q) => {
    if (requestedType && requestedType !== 'MIX' && q.type !== requestedType) {
      return false;
    }
    if (requestedMarks && requestedMarks !== 'MIX' && q.marks !== requestedMarks) {
      return false;
    }
    return true;
  });
  const src = pool.length > 0 ? pool : VERIFIED_PYQ_FALLBACK_PACK;
  const pick = src[Math.floor(Math.random() * src.length)] || src[0];
  return {
    id: `pq_${crypto.randomUUID().slice(0, 8)}`,
    type: pick.type,
    marks: pick.marks,
    subject: pick.subject,
    topic: pick.topic,
    question: normalizeMathText(pick.question),
    options:
      pick.type === 'NAT'
        ? undefined
        : pick.options?.map((o) => normalizeMathText(o)),
    solution: normalizeMathText(pick.explanation),
    correctAnswer: pick.correctAnswer,
    tolerance: 0.02,
    gateTrap: pick.gateTrap ? normalizeMathText(pick.gateTrap) : undefined,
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

    const body = (await req.json()) as PracticeNextRequestBody;
    const topic = String(body.topic || 'Operating Systems').trim() || 'Operating Systems';
    const questionType: PracticeQuestionType = body.questionType || 'MIX';
    const marks: PracticeMarksFilter = body.marks || 'MIX';
    const language: LanguageMode = body.language === 'Hinglish' ? 'Hinglish' : 'English';

    const reasoningEffort: SubqReasoningEffort = mapPracticeReasoningEffort(
      body.reasoningEffort,
      body.thinkPreset
    );

    const subjectHint = inferSubjectHint(topic);
    const seedList = sampleRealPyqSeeds(
      subjectHint ? [subjectHint] : [],
      1,
      Math.floor(Math.random() * 97)
    );
    const seedLine = seedList[0]
      ? `PYQ Style Anchor (${seedList[0].subject} ${seedList[0].year}): ${seedList[0].excerpt.slice(0, 220)}`
      : '';

    const avoidList = Array.isArray(body.avoidSnippets)
      ? body.avoidSnippets
          .map((s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 140))
          .filter(Boolean)
          .slice(-6)
      : [];

    const userPrompt = [
      `Target Topic/Request: ${topic}`,
      subjectHint ? `Inferred Subject: ${subjectHint}` : '',
      `Question Type: ${questionType === 'MIX' ? 'Pick best GATE fit (MCQ, MSQ, or NAT)' : `STRICTLY ${questionType}`}`,
      `Marks: ${marks === 'MIX' ? '1 or 2 Marks (prefer 2M analytical)' : `STRICTLY ${marks} Mark${marks === 1 ? '' : 's'}`}`,
      `Language: ${language === 'Hinglish' ? 'Hinglish explanation/trap (technical CS terms & stem in clean English)' : 'Crisp English only'}`,
      seedLine,
      avoidList.length > 0
        ? `ALREADY SERVED (DO NOT REPEAT OR MINOR-REPHRASE):\n- ${avoidList.join('\n- ')}`
        : '',
      `Generate ONE brand-new, authentic IIT Madras GATE CSE 2027 question now as raw JSON only.`,
    ]
      .filter(Boolean)
      .join('\n');

    const encoder = new TextEncoder();
    const streamAbortCtrl = new AbortController();
    const onReqAbort = () => streamAbortCtrl.abort();
    req.signal?.addEventListener('abort', onReqAbort, { once: true });

    const stream = new ReadableStream({
      async start(controller) {
        let closed = false;
        const safeEnqueue = (payload: Record<string, unknown>) => {
          if (closed || streamAbortCtrl.signal.aborted) return;
          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
          } catch {
            closed = true;
          }
        };
        const safeClose = () => {
          if (closed) return;
          closed = true;
          try {
            controller.close();
          } catch {
            // already closed
          }
        };

        // Send initial + 3s NDJSON keepalive pings so mobile/Vercel connections never idle out
        safeEnqueue({ type: 'ping' });
        const pingTimer = setInterval(() => {
          safeEnqueue({ type: 'ping' });
        }, 3000);

        try {
          const result = await callSubqChatCompletion({
            systemPrompt: STATIC_PRACTICE_SYSTEM_PROMPT,
            userPrompt,
            reasoningEffort,
            stream: true,
            timeoutMs: 57000,
            idleTimeoutMs: 35000,
            signal: streamAbortCtrl.signal,
            noStore: true,
          });

          if (!result.keyConfigured) {
            safeEnqueue({
              type: 'card',
              ok: true,
              card: pickOfflineFallbackCard(questionType, marks),
              latencyMs: 0,
              offlineFallback: true,
            });
            return;
          }

          if (
            result.status === 499 ||
            req.signal?.aborted ||
            streamAbortCtrl.signal.aborted
          ) {
            safeEnqueue({
              type: 'error',
              status: 499,
              error: 'Practice request cancelled',
            });
            return;
          }

          if (!result.ok || !result.content) {
            safeEnqueue({
              type: 'error',
              status: result.status >= 400 ? result.status : 502,
              error:
                result.error || 'Failed to generate next practice question',
            });
            return;
          }

          const parsed = sanitizeAndParseQuizJson<Record<string, unknown>>(
            result.content
          );
          const card = parsed
            ? normalizeQuizCardPayload(parsed, questionType, marks)
            : null;

          if (!card) {
            safeEnqueue({
              type: 'error',
              status: 502,
              error: 'AI returned malformed practice JSON. Try again.',
            });
            return;
          }

          safeEnqueue({
            type: 'card',
            ok: true,
            card,
            latencyMs: result.latencyMs,
          });
        } catch (err) {
          if (!streamAbortCtrl.signal.aborted) {
            safeEnqueue({
              type: 'error',
              status: 500,
              error:
                err instanceof Error
                  ? err.message
                  : 'Unexpected practice stream error',
            });
          }
        } finally {
          clearInterval(pingTimer);
          req.signal?.removeEventListener('abort', onReqAbort);
          safeClose();
        }
      },
      cancel() {
        streamAbortCtrl.abort();
        req.signal?.removeEventListener('abort', onReqAbort);
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return NextResponse.json({ error: 'Cancelled' }, { status: 499 });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Unexpected practice route error',
      },
      { status: 500 }
    );
  }
}
