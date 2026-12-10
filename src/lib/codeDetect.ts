import { dbGetDoc, dbSetDoc } from './dbClient';

export type CodeTraceLanguage = 'c' | 'pseudocode' | 'os';
export type CodeTraceVisualMode =
  | 'pointers'
  | 'recursion'
  | 'linked_list'
  | 'fork_tree'
  | 'variables';

export interface TraceVariableState {
  name: string;
  value: string;
  prevValue?: string;
  changed: boolean;
}

export interface TraceCallFrame {
  fn: string;
  args: string;
  localVars: string;
}

export interface TracePointerCell {
  addr: string;
  index: string;
  value: string;
  pointers: string[];
  changed?: boolean;
}

export interface TracePredictPrompt {
  question: string;
  expectedAnswer: string;
  hint: string;
}

export interface CodeTraceStep {
  stepIndex: number;
  lineNumber: number; // 1-based line inside codeLines
  explanation: string;
  variables: TraceVariableState[];
  callStack?: TraceCallFrame[];
  staticMemory?: TraceVariableState[];
  pointerCells?: TracePointerCell[];
  stdout: string[];
  predictPrompt?: TracePredictPrompt;
}

export interface CodeTraceInputCase {
  caseName: string;
  behavior: string;
}

export interface CodeTraceXRay {
  recurrence: string;
  timeComplexity: string;
  spaceComplexity: string;
  inputSensitivity: CodeTraceInputCase[];
  cTraps: string[];
}

export interface CodeTraceResult {
  language: CodeTraceLanguage;
  codeLines: string[];
  visualMode: CodeTraceVisualMode;
  steps: CodeTraceStep[];
  finalOutput: string;
  whatIfPresets: string[];
  xray: CodeTraceXRay;
}

export type GateKillerTag =
  | 'Output Flipped'
  | 'Off-by-One'
  | 'Infinite Loop / Recursion'
  | 'Undefined Behavior / Segfault'
  | 'Complexity Degraded'
  | 'Same Output (Invariant)';

export interface WhatIfResult {
  mutatedCodeLines: string[];
  changedLines: number[];
  originalOutput: string;
  newOutput: string;
  outputChanged: boolean;
  divergenceLine: number;
  divergenceExplanation: string;
  gateKillerTag: GateKillerTag;
}

const KNOWN_HTML_TAGS_RE =
  /<\/?(?:p|br|div|span|pre|code|table|thead|tbody|tr|td|th|ul|ol|li|b|strong|i|em|u|sup|sub|img|h[1-6]|blockquote|a|hr|font)\b[^>]*>/gi;

const STRONG_CODE_MARKERS: Array<{ id: string; re: RegExp }> = [
  { id: 'c-main', re: /\b(?:int|void)\s+main\s*\(/ },
  { id: 'include', re: /#\s*include\s*[<"]/ },
  { id: 'printf', re: /\b(?:printf|fprintf|scanf|putchar|puts)\s*\(/ },
  { id: 'fork', re: /\bfork\s*\(\s*\)/ },
  { id: 'exec-wait', re: /\b(?:wait|waitpid|execl|execv|execvp)\s*\(/ },
  {
    id: 'c-decl',
    re: /\b(?:static\s+)?(?:int|char|long|float|double|unsigned|struct\s+\w+)\s+[\*\w]+\s*(?:=|;|\[|,|\))/,
  },
  { id: 'struct', re: /\bstruct\s+[A-Za-z_]\w*\s*\{/ },
  { id: 'return', re: /\breturn\s+(?:[^;\n]+;|[0-9A-Za-z_(])/ },
  { id: 'while', re: /\bwhile\s*\([^)\n]+\)/ },
  { id: 'for', re: /\bfor\s*\([^)\n]*;[^)\n]*\)/ },
  { id: 'if-cond', re: /\bif\s*\([^)\n]+\)/ },
  { id: 'switch', re: /\bswitch\s*\([^)\n]+\)/ },
  { id: 'malloc', re: /\b(?:malloc|calloc|realloc|free)\s*\(/ },
  { id: 'arrow', re: /[A-Za-z_]\w*\s*->\s*[A-Za-z_]\w*/ },
  { id: 'ptr-op', re: /\(\s*\*[A-Za-z_]\w*\s*\)|\*[A-Za-z_]\w*(?:\+\+|--|\s*=)/ },
  { id: 'assign-pseudo', re: /:=/ },
  { id: 'algo-header', re: /(?:^|\n)\s*(?:Algorithm|Procedure|Function)\s+[A-Za-z_]\w*/i },
  { id: 'inc-dec', re: /\b[A-Za-z_]\w*\s*(?:\+\+|--)\s*[;)]/ },
  { id: 'braces-semi', re: /;\s*(?:\n|\r|$)[\s\S]*;\s*(?:\n|\r|$)/ },
];

export function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  let out = String(input)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;|&#x0*27;/gi, "'")
    .replace(/&amp;/gi, '&');

  out = out.replace(/&#(\d+);/g, (_, numStr) => {
    const code = Number(numStr);
    return Number.isFinite(code) && code >= 9 && code <= 126
      ? String.fromCharCode(code)
      : _;
  });
  out = out.replace(/&#x([0-9a-f]+);/gi, (_, hexStr) => {
    const code = parseInt(hexStr, 16);
    return Number.isFinite(code) && code >= 9 && code <= 126
      ? String.fromCharCode(code)
      : _;
  });
  return out;
}

function stripKnownHtmlTagsKeepingOperators(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|pre|blockquote)>/gi, '\n')
    .replace(KNOWN_HTML_TAGS_RE, '');
}

function extractFencedCodeBlocks(raw: string): string[] {
  const blocks: string[] = [];
  const re = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const lang = (m[1] || '').trim().toLowerCase();
    if (lang === 'mermaid') continue;
    const body = (m[2] || '').trim();
    if (body) blocks.push(body);
  }
  return blocks;
}

function extractPreTagBlocks(raw: string): string[] {
  const blocks: string[] = [];
  const re = /<pre\b[^>]*>([\s\S]*?)<\/pre>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const cleaned = decodeHtmlEntities(
      stripKnownHtmlTagsKeepingOperators(m[1] || '')
    ).trim();
    if (cleaned) blocks.push(cleaned);
  }
  return blocks;
}

function countDistinctMarkers(text: string): number {
  let count = 0;
  for (const marker of STRONG_CODE_MARKERS) {
    if (marker.re.test(text)) count++;
  }
  return count;
}

/**
 * Returns true ONLY when the text contains a real code or pseudocode snippet
 * (C, Data Structures, Algorithms, OS fork/process tracing). Never triggers on plain theory questions.
 */
export function hasCodeSnippet(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (trimmed.length < 15) return false;

  // 1. Explicit non-mermaid fenced code blocks with real code syntax
  const fenced = extractFencedCodeBlocks(trimmed);
  for (const block of fenced) {
    if (block.length >= 12 && (block.includes('\n') || countDistinctMarkers(block) >= 1)) {
      return true;
    }
  }

  // 2. Explicit HTML <pre> blocks that actually look like code (not plain numeric/ASCII diagrams)
  const preBlocks = extractPreTagBlocks(trimmed);
  for (const block of preBlocks) {
    if (countDistinctMarkers(block) >= 1 || /[{};]/.test(block)) {
      return true;
    }
  }

  // 3. Multi-line HTML <code> blocks with code syntax
  const codeTagRe = /<code\b[^>]*>([\s\S]*?)<\/code>/gi;
  let codeMatch: RegExpExecArray | null;
  while ((codeMatch = codeTagRe.exec(trimmed)) !== null) {
    const decoded = decodeHtmlEntities(
      stripKnownHtmlTagsKeepingOperators(codeMatch[1] || '')
    ).trim();
    if (
      decoded.length >= 18 &&
      (decoded.includes('\n') || decoded.includes(';')) &&
      countDistinctMarkers(decoded) >= 2
    ) {
      return true;
    }
  }

  // 4. Plain text scan (strip known HTML tags before decoding entities so <stdio.h> / < operators survive)
  const plain = decodeHtmlEntities(
    stripKnownHtmlTagsKeepingOperators(trimmed)
  );
  return countDistinctMarkers(plain) >= 2;
}

/**
 * Extracts and sanitizes readable source code from mixed HTML / Markdown text:
 * decodes HTML entities cleanly (&lt;, &gt;, &amp;, etc.) without mangling C < or > operators.
 */
export function extractCleanCode(text: string): string {
  if (!text || typeof text !== 'string') return '';

  const fenced = extractFencedCodeBlocks(text);
  const preBlocks = extractPreTagBlocks(text);

  let chosen = '';
  if (fenced.length > 0 && preBlocks.length === 0) {
    chosen = fenced.join('\n\n');
  } else if (preBlocks.length > 0 && fenced.length === 0) {
    chosen = preBlocks.join('\n\n');
  } else if (fenced.length > 0 && preBlocks.length > 0) {
    chosen = [...fenced, ...preBlocks].join('\n\n');
  } else {
    chosen = decodeHtmlEntities(stripKnownHtmlTagsKeepingOperators(text));
  }

  return chosen
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function hashCodeTraceKey(sourceText: string): string {
  const normalized = extractCleanCode(sourceText).replace(/\s+/g, ' ').trim();
  let h1 = 2166136261;
  let h2 = 5381;
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 16777619);
    h2 = (h2 * 33) ^ code;
  }
  const p1 = (h1 >>> 0).toString(36);
  const p2 = (h2 >>> 0).toString(36);
  return `ct_${p1}_${p2}_${normalized.length}`;
}

const MEMORY_TRACE_CACHE = new Map<string, CodeTraceResult>();

export function getSessionCachedCodeTrace(key: string): CodeTraceResult | null {
  return MEMORY_TRACE_CACHE.get(key) || null;
}

export function setSessionCachedCodeTrace(
  key: string,
  result: CodeTraceResult
): void {
  MEMORY_TRACE_CACHE.set(key, result);
}

export async function loadCodeTraceCache(
  uid: string | undefined,
  key: string
): Promise<CodeTraceResult | null> {
  const mem = MEMORY_TRACE_CACHE.get(key);
  if (mem) return mem;
  if (!uid || !key) return null;

  try {
    const res = await dbGetDoc<CodeTraceResult & { cachedAt?: string }>(
      `users/${uid}/codeTraceCache/${key}`
    );
    if (
      res?.exists &&
      res.data &&
      Array.isArray(res.data.codeLines) &&
      Array.isArray(res.data.steps) &&
      res.data.steps.length > 0
    ) {
      MEMORY_TRACE_CACHE.set(key, res.data);
      return res.data;
    }
  } catch {
    // Non-fatal: continue to live generation
  }
  return null;
}

export async function saveCodeTraceCache(
  uid: string | undefined,
  key: string,
  result: CodeTraceResult
): Promise<void> {
  if (!key) return;
  MEMORY_TRACE_CACHE.set(key, result);
  if (!uid) return;

  try {
    await dbSetDoc(
      `users/${uid}/codeTraceCache/${key}`,
      {
        ...result,
        cacheKey: key,
        cachedAt: new Date().toISOString(),
      },
      true
    );
  } catch {
    // Non-fatal: session memory cache already holds the trace
  }
}
