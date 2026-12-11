import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, isAdminConfigured } from '@/lib/firebaseAdmin';
import {
  CodeTraceLanguage,
  CodeTraceResult,
  CodeTraceStep,
  CodeTraceVisualMode,
  GateKillerTag,
  TraceVariableState,
  WhatIfResult,
  decodeHtmlEntities,
  extractCleanCode,
} from '@/lib/codeDetect';
import { sanitizeAndParseJson } from '@/lib/jsonRepair';
import { callSubqChatCompletion, hasSubqApiKey } from '@/lib/subqClient';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

interface TraceRequestBody {
  action?: 'trace' | 'what_if';
  codeText?: string;
  questionText?: string;
  subject?: string;
  questionContext?: string;
  codeLines?: string[];
  originalOutput?: string;
  mutationPrompt?: string;
}

const VALID_KILLER_TAGS: GateKillerTag[] = [
  'Output Flipped',
  'Off-by-One',
  'Infinite Loop / Recursion',
  'Undefined Behavior / Segfault',
  'Complexity Degraded',
  'Same Output (Invariant)',
];

function extractFirstBalancedObject(raw: string): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';

  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch?.[1]?.trim() || cleaned;

  const start = candidate.indexOf('{');
  if (start === -1) return candidate;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return candidate.slice(start, i + 1);
      }
    }
  }

  return candidate.slice(start);
}

/**
 * Strips fences, locates the outermost balanced JSON object, repairs common
 * LaTeX / C-string escape collisions, and strips stray control chars.
 */
function safeParseTraceJson<T>(raw: string): T {
  const balanced = extractFirstBalancedObject(raw);
  try {
    return sanitizeAndParseJson<T>(balanced);
  } catch {
    const sanitizedCtrl = balanced.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ' ');
    return sanitizeAndParseJson<T>(sanitizedCtrl);
  }
}

function asCleanString(val: unknown, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  try {
    return JSON.stringify(val);
  } catch {
    return fallback;
  }
}

function clampLine(lineNum: unknown, maxLine: number): number {
  const n = Math.round(Number(lineNum));
  if (!Number.isFinite(n) || n < 1) return 1;
  if (n > maxLine) return maxLine;
  return n;
}

function normalizeCodeLines(rawLines: unknown, fallbackSource: string): string[] {
  let lines: string[] = [];
  if (Array.isArray(rawLines)) {
    lines = rawLines.flatMap((item) => {
      const s = decodeHtmlEntities(
        typeof item === 'string' ? item : asCleanString(item)
      ).replace(/\r\n?/g, '\n');
      return s.split('\n');
    });
  } else if (typeof rawLines === 'string' && rawLines.trim()) {
    lines = decodeHtmlEntities(rawLines).replace(/\r\n?/g, '\n').split('\n');
  }

  while (lines.length > 0 && !lines[0].trim()) lines.shift();
  while (lines.length > 0 && !lines[lines.length - 1].trim()) lines.pop();

  if (lines.length === 0) {
    lines = extractCleanCode(fallbackSource).split('\n');
  }

  return lines.length > 0 ? lines : ['// No executable code lines found'];
}

function normalizeVariablesList(rawVars: unknown): TraceVariableState[] {
  if (!Array.isArray(rawVars)) return [];
  const list: TraceVariableState[] = [];
  for (const v of rawVars) {
    if (!v || typeof v !== 'object') continue;
    const obj = v as Record<string, unknown>;
    const name = asCleanString(obj.name);
    if (!name) continue;
    const prevValue =
      obj.prevValue !== undefined ? asCleanString(obj.prevValue) : undefined;
    list.push({
      name,
      value: asCleanString(obj.value, '?'),
      ...(prevValue ? { prevValue } : {}),
      changed: Boolean(obj.changed),
    });
  }
  return list;
}

function normalizeCodeTraceResult(
  raw: Record<string, unknown>,
  fallbackCode: string
): CodeTraceResult {
  const codeLines = normalizeCodeLines(raw.codeLines, fallbackCode);
  const maxLine = Math.max(1, codeLines.length);

  const langRaw = asCleanString(raw.language).toLowerCase();
  const language: CodeTraceLanguage =
    langRaw === 'os'
      ? 'os'
      : langRaw === 'pseudocode' || langRaw === 'pseudo'
        ? 'pseudocode'
        : 'c';

  const modeRaw = asCleanString(raw.visualMode).toLowerCase();
  const visualMode: CodeTraceVisualMode =
    modeRaw === 'pointers' ||
    modeRaw === 'recursion' ||
    modeRaw === 'linked_list' ||
    modeRaw === 'fork_tree' ||
    modeRaw === 'variables'
      ? modeRaw
      : 'variables';

  const rawSteps = Array.isArray(raw.steps) ? raw.steps.slice(0, 24) : [];
  const steps: CodeTraceStep[] = [];
  for (let i = 0; i < rawSteps.length; i++) {
    const item = rawSteps[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;

    const callStackRaw = Array.isArray(obj.callStack) ? obj.callStack : [];
    const callStack = callStackRaw
      .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
      .map((f) => ({
        fn: asCleanString(f.fn, 'fn'),
        args: asCleanString(f.args, ''),
        localVars: asCleanString(f.localVars, ''),
      }));

    const ptrRaw = Array.isArray(obj.pointerCells) ? obj.pointerCells : [];
    const pointerCells = ptrRaw
      .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
      .map((c, idx) => ({
        addr: asCleanString(c.addr, `0x${(100 + idx * 4).toString(16)}`),
        index: asCleanString(c.index, String(idx)),
        value: asCleanString(c.value, '?'),
        pointers: Array.isArray(c.pointers)
          ? c.pointers.map((p) => asCleanString(p)).filter(Boolean)
          : [],
        changed: Boolean(c.changed),
      }));

    const staticMemory = normalizeVariablesList(obj.staticMemory);

    const stdout = Array.isArray(obj.stdout)
      ? obj.stdout.map((s) => decodeHtmlEntities(asCleanString(s))).filter((s) => s.length > 0)
      : typeof obj.stdout === 'string' && obj.stdout.trim()
        ? [decodeHtmlEntities(obj.stdout)]
        : [];

    let predictPrompt: CodeTraceStep['predictPrompt'];
    if (obj.predictPrompt && typeof obj.predictPrompt === 'object') {
      const pp = obj.predictPrompt as Record<string, unknown>;
      const q = asCleanString(pp.question);
      const ans = asCleanString(pp.expectedAnswer);
      if (q && ans) {
        predictPrompt = {
          question: q,
          expectedAnswer: ans,
          hint: asCleanString(pp.hint, 'Trace this line operator-by-operator.'),
        };
      }
    }

    steps.push({
      stepIndex: i + 1,
      lineNumber: clampLine(obj.lineNumber, maxLine),
      explanation: asCleanString(
        obj.explanation,
        `Execute line ${clampLine(obj.lineNumber, maxLine)}.`
      ),
      variables: normalizeVariablesList(obj.variables),
      ...(callStack.length > 0 ? { callStack } : {}),
      ...(staticMemory.length > 0 ? { staticMemory } : {}),
      ...(pointerCells.length > 0 ? { pointerCells } : {}),
      stdout,
      ...(predictPrompt ? { predictPrompt } : {}),
    });
  }

  if (steps.length === 0) {
    steps.push({
      stepIndex: 1,
      lineNumber: 1,
      explanation: 'Trace entry point.',
      variables: [],
      stdout: [],
    });
  }

  const finalOutput = decodeHtmlEntities(
    asCleanString(
      raw.finalOutput,
      steps[steps.length - 1]?.stdout?.join(' ') || 'See trace steps'
    )
  );

  const rawPresets = Array.isArray(raw.whatIfPresets) ? raw.whatIfPresets : [];
  const whatIfPresets = rawPresets
    .map((p) => asCleanString(p))
    .filter((p) => p.length > 3)
    .slice(0, 4);

  if (whatIfPresets.length === 0) {
    whatIfPresets.push(
      'Flip `<` to `<=` or adjust loop boundary by 1',
      'Invert conditional check or pointer increment precedence',
      'Test minimal boundary input ($n = 0$ or $n = 1$)'
    );
  }

  const xrayRaw =
    raw.xray && typeof raw.xray === 'object'
      ? (raw.xray as Record<string, unknown>)
      : {};

  const inputSensRaw = Array.isArray(xrayRaw.inputSensitivity)
    ? xrayRaw.inputSensitivity
    : [];
  const inputSensitivity = inputSensRaw
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((x) => ({
      caseName: asCleanString(x.caseName, 'Edge Case'),
      behavior: asCleanString(x.behavior, 'Follows standard control flow.'),
    }))
    .slice(0, 4);

  const cTrapsRaw = Array.isArray(xrayRaw.cTraps) ? xrayRaw.cTraps : [];
  const cTraps = cTrapsRaw
    .map((t) => asCleanString(t))
    .filter(Boolean)
    .slice(0, 6);

  return {
    language,
    codeLines,
    visualMode,
    steps,
    finalOutput,
    whatIfPresets,
    xray: {
      recurrence: asCleanString(
        xrayRaw.recurrence,
        'Iterative / direct control flow (no recurrence).'
      ),
      timeComplexity: asCleanString(xrayRaw.timeComplexity, '$O(n)$'),
      spaceComplexity: asCleanString(
        xrayRaw.spaceComplexity,
        '$O(1)$ auxiliary space'
      ),
      inputSensitivity,
      cTraps,
    },
  };
}

function normalizeWhatIfResult(
  raw: Record<string, unknown>,
  fallbackCodeLines: string[],
  fallbackOriginalOutput: string
): WhatIfResult {
  const mutatedCodeLines = normalizeCodeLines(
    raw.mutatedCodeLines,
    fallbackCodeLines.join('\n')
  );
  const maxLine = Math.max(1, mutatedCodeLines.length);

  const changedLinesRaw = Array.isArray(raw.changedLines) ? raw.changedLines : [];
  const changedLines = Array.from(
    new Set(
      changedLinesRaw
        .map((n) => Math.round(Number(n)))
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= maxLine)
    )
  ).sort((a, b) => a - b);

  const originalOutput = decodeHtmlEntities(
    asCleanString(raw.originalOutput, fallbackOriginalOutput)
  );
  const newOutput = decodeHtmlEntities(asCleanString(raw.newOutput, originalOutput));

  const tagCandidate = asCleanString(raw.gateKillerTag);
  const matchedTag =
    VALID_KILLER_TAGS.find(
      (tag) => tag.toLowerCase() === tagCandidate.toLowerCase()
    ) ||
    (originalOutput !== newOutput
      ? 'Output Flipped'
      : 'Same Output (Invariant)');

  return {
    mutatedCodeLines,
    changedLines,
    originalOutput,
    newOutput,
    outputChanged:
      typeof raw.outputChanged === 'boolean'
        ? raw.outputChanged
        : originalOutput !== newOutput,
    divergenceLine: clampLine(raw.divergenceLine, maxLine),
    divergenceExplanation: asCleanString(
      raw.divergenceExplanation,
      'Compare the highlighted mutated line against the original execution flow.'
    ),
    gateKillerTag: matchedTag,
  };
}

function buildTracePrompts(params: {
  cleanCode: string;
  questionContext: string;
  subject?: string;
}) {
  const systemPrompt = `You are an IIT Madras GATE CSE compiler & CPU debugger. Trace C, Data Structures, Algorithms, OS (fork/Wait), and pseudocode with ZERO off-by-one or semantic bugs.

STRICT EXECUTION SEMANTICS:
- Obey ISO C & GATE rules strictly: call-by-value vs pointer dereferencing (*p++ dereferences old p then increments pointer p; (*p)++ increments pointee value), pre/post-increment order, static variable persistence across calls, array-to-pointer decay, short-circuit && / || skipping RHS side effects, recursion frame unwinding, and exact printf output ordering.
- For OS fork(): model logical process tree states/counts step-by-step and output exact process count / printed output.
- Trace concrete step-by-step state FIRST in "steps" before deciding "finalOutput".
- Cap "steps" at <= 24 meaningful steps (if a loop runs many times, trace initial iterations, a clear invariant summary jump, and final boundary iterations).
- Keep "codeLines" cleanly indented WITHOUT line number prefixes and WITHOUT HTML entities (use literal <, >, &, \\n inside printf strings properly escaped for JSON).
- Use KaTeX $...$ ONLY inside "explanation", "xray.recurrence", "xray.timeComplexity", "xray.spaceComplexity", and "cTraps" (NEVER put $ or LaTeX inside "codeLines").
- Return ONLY one valid raw JSON object (no markdown fences, no commentary outside JSON).`;

  const numberedSource = params.cleanCode
    .split('\n')
    .map((line, idx) => `${idx + 1}: ${line}`)
    .join('\n');

  const userPrompt = `Subject: ${params.subject || 'Programming & Algorithms'}
${params.questionContext ? `Question Context:\n${params.questionContext.slice(0, 1400)}\n` : ''}
Code to Trace:
${numberedSource.slice(0, 3500)}

Return EXACT JSON schema:
{
  "language": "c" | "pseudocode" | "os",
  "codeLines": ["clean line 1 without line numbers", "..."],
  "visualMode": "pointers" | "recursion" | "linked_list" | "fork_tree" | "variables",
  "steps": [
    {
      "stepIndex": 1,
      "lineNumber": 1,
      "explanation": "Concise 1-2 sentence explanation of this step.",
      "variables": [{ "name": "i", "prevValue": "0", "value": "1", "changed": true }],
      "callStack": [{ "fn": "main", "args": "", "localVars": "i=1" }],
      "staticMemory": [{ "name": "x", "prevValue": "5", "value": "4", "changed": true }],
      "pointerCells": [{ "addr": "0x100", "index": "0", "value": "10", "pointers": ["p"], "changed": false }],
      "stdout": ["printed text so far"],
      "predictPrompt": {
        "question": "Before revealing: what value does *p hold after this line?",
        "expectedAnswer": "20",
        "hint": "Postfix ++ binds tighter than unary *."
      }
    }
  ],
  "finalOutput": "exact stdout or return value",
  "whatIfPresets": [
    "Change *p++ to (*p)++",
    "Remove static keyword from counter",
    "Change < to <="
  ],
  "xray": {
    "recurrence": "$T(n) = 2T(n/2) + \\\\Theta(n)$ or Iterative control flow",
    "timeComplexity": "$O(n \\\\log n)$ — explanation",
    "spaceComplexity": "$O(\\\\log n)$ — recursion stack depth",
    "inputSensitivity": [
      { "caseName": "Sorted", "behavior": "..." },
      { "caseName": "Reverse-Sorted", "behavior": "..." },
      { "caseName": "All Equal", "behavior": "..." },
      { "caseName": "n = 0 or 1", "behavior": "..." }
    ],
    "cTraps": ["Crisp GATE trap note 1", "Crisp GATE trap note 2"]
  }
}`;

  return { systemPrompt, userPrompt };
}

function buildWhatIfPrompts(params: {
  codeLines: string[];
  originalOutput: string;
  mutationPrompt: string;
  questionContext?: string;
}) {
  const systemPrompt = `You are an IIT Madras GATE CSE code-mutation debugger. Apply the requested twist accurately to the code, verify ISO C / OS / algorithmic execution step-by-step, find the exact first divergence line, and return ONLY valid raw JSON (no markdown fences, no trailing commentary). Use KaTeX $...$ in "divergenceExplanation" where helpful, NEVER inside "mutatedCodeLines".`;

  const numbered = params.codeLines
    .map((l, i) => `${i + 1}: ${l}`)
    .join('\n');

  const userPrompt = `Original Code (1-based line numbers):
${numbered}

Original Output: ${params.originalOutput}
${params.questionContext ? `Context: ${params.questionContext.slice(0, 700)}\n` : ''}Requested What-If Twist: ${params.mutationPrompt}

Return EXACT JSON:
{
  "mutatedCodeLines": ["clean line 1", "..."],
  "changedLines": [4],
  "originalOutput": "${params.originalOutput.replace(/"/g, '\\"')}",
  "newOutput": "exact new stdout / return value / UB outcome",
  "outputChanged": true,
  "divergenceLine": 4,
  "divergenceExplanation": "Crisp step-by-step comparison of why execution diverges (or remains invariant).",
  "gateKillerTag": "Output Flipped" | "Off-by-One" | "Infinite Loop / Recursion" | "Undefined Behavior / Segfault" | "Complexity Degraded" | "Same Output (Invariant)"
}`;

  return { systemPrompt, userPrompt };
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

    if (!hasSubqApiKey()) {
      return NextResponse.json(
        { error: 'SUBQ_API_KEY is missing on the server.' },
        { status: 503 }
      );
    }

    const body = (await req.json()) as TraceRequestBody;
    const action = body.action === 'what_if' ? 'what_if' : 'trace';

    if (action === 'what_if') {
      const codeLines = Array.isArray(body.codeLines)
        ? body.codeLines.map((s) => decodeHtmlEntities(String(s || '')))
        : extractCleanCode(String(body.codeText || body.questionText || '')).split('\n');
      const mutationPrompt = String(body.mutationPrompt || '').trim();
      const originalOutput = String(body.originalOutput || 'N/A').trim();

      if (codeLines.length === 0 || !mutationPrompt) {
        return NextResponse.json(
          { error: 'codeLines and mutationPrompt are required for What-If analysis.' },
          { status: 400 }
        );
      }

      const { systemPrompt, userPrompt } = buildWhatIfPrompts({
        codeLines,
        originalOutput,
        mutationPrompt,
        questionContext: body.questionContext,
      });

      let lastErr = 'Unable to parse What-If debugger response.';
      let lastStatus = 502;

      for (let attempt = 0; attempt < 2; attempt++) {
        if (req.signal?.aborted) {
          return NextResponse.json({ error: 'Request cancelled' }, { status: 499 });
        }
        const subqRes = await callSubqChatCompletion({
          systemPrompt,
          userPrompt:
            attempt === 0
              ? userPrompt
              : `${userPrompt}\n\nCRITICAL: Return ONLY a single valid JSON object starting with { and ending with }. Escape all internal quotes and backslashes cleanly.`,
          reasoningEffort: 'high',
          stream: true,
          timeoutMs: attempt === 0 ? 54000 : 20000,
          signal: req.signal,
        });

        if (req.signal?.aborted || subqRes.status === 499) {
          return NextResponse.json({ error: 'Request cancelled' }, { status: 499 });
        }
        if (!subqRes.ok) {
          lastStatus = subqRes.status;
          lastErr = subqRes.error || `SubQ HTTP ${subqRes.status}`;
          if (
            subqRes.status === 401 ||
            subqRes.status === 403 ||
            subqRes.latencyMs > 38000
          ) {
            return NextResponse.json({ error: lastErr }, { status: subqRes.status });
          }
          continue;
        }

        try {
          const parsed = safeParseTraceJson<Record<string, unknown>>(subqRes.content);
          const whatIf = normalizeWhatIfResult(parsed, codeLines, originalOutput);
          return NextResponse.json({
            whatIf,
            latencyMs: subqRes.latencyMs,
          });
        } catch {
          lastErr = 'Invalid JSON returned while computing What-If mutation.';
        }
      }

      return NextResponse.json(
        { error: lastErr },
        { status: lastStatus >= 400 ? lastStatus : 502 }
      );
    }

    // Action A: Complete Trace
    const rawSource = String(body.codeText || body.questionText || '').trim();
    const cleanCode = extractCleanCode(rawSource);
    const questionContext = decodeHtmlEntities(
      String(body.questionContext || body.questionText || '').trim()
    );

    if (!cleanCode) {
      return NextResponse.json(
        { error: 'No code snippet provided to trace.' },
        { status: 400 }
      );
    }

    const { systemPrompt, userPrompt } = buildTracePrompts({
      cleanCode,
      questionContext,
      subject: body.subject,
    });

    let lastErr = 'Unable to parse step-by-step code trace JSON.';
    let lastStatus = 502;

    for (let attempt = 0; attempt < 2; attempt++) {
      if (req.signal?.aborted) {
        return NextResponse.json({ error: 'Request cancelled' }, { status: 499 });
      }

      const subqRes = await callSubqChatCompletion({
        systemPrompt,
        userPrompt:
          attempt === 0
            ? userPrompt
            : `${userPrompt}\n\nCRITICAL: Return ONLY a single valid JSON object starting with { and ending with }. Ensure all quotes inside strings and LaTeX backslashes are properly escaped.`,
        reasoningEffort: 'high',
        stream: true,
        timeoutMs: attempt === 0 ? 54000 : 20000,
        signal: req.signal,
      });

      if (req.signal?.aborted || subqRes.status === 499) {
        return NextResponse.json({ error: 'Request cancelled' }, { status: 499 });
      }
      if (!subqRes.ok) {
        lastStatus = subqRes.status;
        lastErr = subqRes.error || `SubQ HTTP ${subqRes.status}`;
        if (
          subqRes.status === 401 ||
          subqRes.status === 403 ||
          subqRes.latencyMs > 38000
        ) {
          return NextResponse.json({ error: lastErr }, { status: subqRes.status });
        }
        continue;
      }

      try {
        const parsed = safeParseTraceJson<Record<string, unknown>>(subqRes.content);
        if (parsed && Array.isArray(parsed.steps) && parsed.steps.length > 0) {
          const trace = normalizeCodeTraceResult(parsed, cleanCode);
          return NextResponse.json({
            trace,
            latencyMs: subqRes.latencyMs,
          });
        }
        lastErr = 'Incomplete step trace returned — retrying cleanly.';
      } catch {
        lastErr = 'Malformed JSON in SubQ trace output — retrying.';
      }
    }

    return NextResponse.json(
      { error: lastErr },
      { status: lastStatus >= 400 ? lastStatus : 502 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Code trace failed' },
      { status: 500 }
    );
  }
}
