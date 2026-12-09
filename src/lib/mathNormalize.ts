/**
 * Unified Math, LaTeX & GateR HTML Pre-Processor + KaTeX Renderer
 *
 * Guarantees:
 * - KaTeX runs with { output: "html", throwOnError: false, strict: "ignore", trust: true }
 *   to prevent duplicate vertically stacked MathML nodes.
 * - Bare LaTeX text macros outside math mode (\textsf, \texttt, \textbf, \textit, \emph,
 *   \textrm, \text, \underline) render cleanly with unescaped underscores protected.
 * - Text macros inside math mode (\textsf{Function_1}, \text{%}) auto-escape _ / % / #.
 * - Both GateR PYQ HTML (mixed tags + $...$ + \(...\) + \[...\] + <pre>) and AI Markdown
 *   normalize cleanly with zero raw $ or \textsf leaks.
 */
import katex from 'katex';

export const KATEX_OPTIONS = {
  output: 'html' as const,
  throwOnError: false,
  strict: 'ignore' as const,
  trust: true,
  macros: {
    '\\textdollar': '\\$',
  },
};

const DOUBLE_ESCAPED_LATEX_CMDS = [
  'frac',
  'dfrac',
  'tfrac',
  'Sigma',
  'sigma',
  'theta',
  'Theta',
  'alpha',
  'beta',
  'gamma',
  'delta',
  'Delta',
  'epsilon',
  'varepsilon',
  'lambda',
  'Lambda',
  'mu',
  'nu',
  'omega',
  'Omega',
  'pi',
  'Pi',
  'rho',
  'tau',
  'phi',
  'Phi',
  'psi',
  'Psi',
  'log',
  'ln',
  'exp',
  'sin',
  'cos',
  'tan',
  'times',
  'cdot',
  'div',
  'pm',
  'mp',
  'le',
  'leq',
  'ge',
  'geq',
  'ne',
  'neq',
  'approx',
  'equiv',
  'implies',
  'iff',
  'to',
  'rightarrow',
  'Rightarrow',
  'leftarrow',
  'Leftarrow',
  'leftrightarrow',
  'in',
  'notin',
  'subset',
  'subseteq',
  'cup',
  'cap',
  'setminus',
  'emptyset',
  'forall',
  'exists',
  'neg',
  'land',
  'lor',
  'sum',
  'prod',
  'int',
  'infty',
  'sqrt',
  'text',
  'textbf',
  'textit',
  'textsf',
  'texttt',
  'textrm',
  'mathbf',
  'mathcal',
  'mathbb',
  'mathrm',
  'operatorname',
  'left',
  'right',
  'begin',
  'end',
  'overline',
  'underline',
  'hat',
  'bar',
  'binom',
  'choose',
  'lfloor',
  'rfloor',
  'lceil',
  'rceil',
  'langle',
  'rangle',
  'quad',
  'qquad',
  'mid',
  'vdots',
  'cdots',
  'ddots',
];

const DOUBLE_ESCAPE_REGEX = new RegExp(
  `(?<!\\\\)\\\\\\\\(${DOUBLE_ESCAPED_LATEX_CMDS.join('|')})\\b`,
  'g'
);

const STANDALONE_MATH_ENVS = new Set([
  'align',
  'align*',
  'aligned',
  'equation',
  'equation*',
  'gather',
  'gather*',
  'gathered',
  'eqnarray',
  'eqnarray*',
  'array',
  'matrix',
  'pmatrix',
  'bmatrix',
  'vmatrix',
  'Bmatrix',
  'Vmatrix',
  'cases',
]);

const BARE_TEXT_MACRO_NAMES = [
  'textsf',
  'texttt',
  'textbf',
  'textit',
  'emph',
  'textrm',
  'text',
  'underline',
] as const;

type BareMacroName = (typeof BARE_TEXT_MACRO_NAMES)[number];

const MATH_NAMED_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&le;': '\\le ',
  '&leq;': '\\le ',
  '&ge;': '\\ge ',
  '&geq;': '\\ge ',
  '&ne;': '\\ne ',
  '&equiv;': '\\equiv ',
  '&approx;': '\\approx ',
  '&rarr;': '\\rightarrow ',
  '&larr;': '\\leftarrow ',
  '&harr;': '\\leftrightarrow ',
  '&rArr;': '\\Rightarrow ',
  '&lArr;': '\\Leftarrow ',
  '&times;': '\\times ',
  '&cdot;': '\\cdot ',
  '&minus;': '-',
  '&plusmn;': '\\pm ',
  '&infin;': '\\infty ',
  '&sum;': '\\sum ',
  '&prod;': '\\prod ',
  '&forall;': '\\forall ',
  '&exists;': '\\exists ',
  '&isin;': '\\in ',
  '&notin;': '\\notin ',
  '&sub;': '\\subset ',
  '&sube;': '\\subseteq ',
  '&cup;': '\\cup ',
  '&cap;': '\\cap ',
  '&empty;': '\\emptyset ',
  '&alpha;': '\\alpha ',
  '&beta;': '\\beta ',
  '&gamma;': '\\gamma ',
  '&delta;': '\\delta ',
  '&Delta;': '\\Delta ',
  '&epsilon;': '\\varepsilon ',
  '&theta;': '\\theta ',
  '&Theta;': '\\Theta ',
  '&lambda;': '\\lambda ',
  '&mu;': '\\mu ',
  '&pi;': '\\pi ',
  '&sigma;': '\\sigma ',
  '&Sigma;': '\\Sigma ',
  '&phi;': '\\phi ',
  '&omega;': '\\omega ',
  '&Omega;': '\\Omega ',
  '&nbsp;': ' ',
  '&apos;': "'",
  '&#39;': "'",
  '&quot;': '"',
  '&ldquo;': '“',
  '&rdquo;': '”',
  '&lsquo;': '‘',
  '&rsquo;': '’',
  '&hellip;': '\\dots ',
  '&ndash;': '-',
  '&mdash;': '-',
};

export function decodeHtmlEntitiesBasic(str: string): string {
  return str
    .replace(
      /&(?:amp|lt|gt|le|leq|ge|geq|ne|equiv|approx|rarr|larr|harr|rArr|lArr|times|cdot|minus|plusmn|infin|sum|prod|forall|exists|isin|notin|sub|sube|cup|cap|empty|alpha|beta|gamma|delta|Delta|epsilon|theta|Theta|lambda|mu|pi|sigma|Sigma|phi|omega|Omega|nbsp|apos|quot|ldquo|rdquo|lsquo|rsquo|hellip|ndash|mdash|#39);/g,
      (m) => MATH_NAMED_ENTITIES[m] ?? m
    )
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      if (code === 160) return ' ';
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      if (code === 160) return ' ';
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    });
}

function isEscapedAt(str: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && str[i] === '\\'; i--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

function readBracedArg(
  str: string,
  openBraceIdx: number
): { content: string; endIdx: number } | null {
  if (str[openBraceIdx] !== '{') return null;
  let depth = 0;
  for (let i = openBraceIdx; i < str.length; i++) {
    const ch = str[i];
    if (ch === '{' && !isEscapedAt(str, i)) {
      depth++;
    } else if (ch === '}' && !isEscapedAt(str, i)) {
      depth--;
      if (depth === 0) {
        return {
          content: str.slice(openBraceIdx + 1, i),
          endIdx: i,
        };
      }
    }
  }
  return null;
}

/**
 * Inside math mode, text-mode commands (\textsf{Function_1}, \text{%}, \texttt{a#1})
 * fail in KaTeX if _, %, or # appear unescaped. Walk balanced braces and escape them.
 */
function escapeMathTextMacroContents(tex: string): string {
  const macroPattern =
    /\\(textsf|texttt|textbf|textit|textrm|text|mbox|hbox)\s*\{/g;
  let result = '';
  let cursor = 0;

  while (cursor < tex.length) {
    macroPattern.lastIndex = cursor;
    const match = macroPattern.exec(tex);
    if (!match) {
      result += tex.slice(cursor);
      break;
    }

    const matchStart = match.index;
    if (isEscapedAt(tex, matchStart)) {
      result += tex.slice(cursor, matchStart + 1);
      cursor = matchStart + 1;
      continue;
    }

    const openBraceIdx = matchStart + match[0].length - 1;
    const braced = readBracedArg(tex, openBraceIdx);
    if (!braced) {
      result += tex.slice(cursor, openBraceIdx + 1);
      cursor = openBraceIdx + 1;
      continue;
    }

    result += tex.slice(cursor, matchStart);

    // Recursively inspect inner text while preserving nested braces
    let innerSafe = '';
    const inner = braced.content;
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      if ((ch === '_' || ch === '%' || ch === '#') && !isEscapedAt(inner, i)) {
        innerSafe += `\\${ch}`;
      } else {
        innerSafe += ch;
      }
    }

    result += `\\${match[1]}{${innerSafe}}`;
    cursor = braced.endIdx + 1;
  }

  return result;
}

function cleanMathSegment(inner: string, displayMode: boolean): string {
  let s = inner;

  // Strip/convert accidental HTML tags nested inside GateR math blocks
  s = s.replace(/<br\s*\/?>/gi, displayMode ? '\n' : ' ');
  s = s.replace(/<sup>([\s\S]*?)<\/sup>/gi, '^{$1}');
  s = s.replace(/<sub>([\s\S]*?)<\/sub>/gi, '_{$1}');
  s = s.replace(
    /<\/?(?:span|p|div|font|strong|b|i|em|u|small|center|label)\b[^>]*>/gi,
    ''
  );

  // Normalize non-breaking spaces and HTML entities BEFORE KaTeX parses
  s = s.replace(/\u00a0/g, ' ');
  s = decodeHtmlEntitiesBasic(s);

  // Collapse double-escaped LaTeX command names (keeping matrix row breaks intact)
  s = s.replace(DOUBLE_ESCAPE_REGEX, '\\$1');

  // Normalize LaTeX environments that fail or behave awkwardly in KaTeX
  s = s.replace(/\\begin\{eqnarray\*?\}/g, '\\begin{aligned}');
  s = s.replace(/\\end\{eqnarray\*?\}/g, '\\end{aligned}');
  s = s.replace(/\\begin\{align\*?\}/g, '\\begin{aligned}');
  s = s.replace(/\\end\{align\*?\}/g, '\\end{aligned}');
  s = s.replace(/\\begin\{gather\*?\}/g, '\\begin{gathered}');
  s = s.replace(/\\end\{gather\*?\}/g, '\\end{gathered}');

  if (!displayMode) {
    s = s.replace(/\\begin\{equation\*?\}/g, '');
    s = s.replace(/\\end\{equation\*?\}/g, '');
  }

  // Strip accidental trailing TeX backslash-space (e.g. "$a\ d\ $") so s.trim() never leaves orphan "\"
  s = s.trimStart().replace(/\s+$/, '');
  s = s.replace(/(^|[^\\])((?:\\\\)*)\\$/, '$1$2');
  // Fix GateR caret operator syntax ^\hat{} / {}^{\hat{}} which fails KaTeX arity check
  s = s.replace(/\^\s*\\hat\s*\{\}/g, '^{\\wedge}');

  // Auto-escape _, %, # inside \textsf{...}, \texttt{...}, \text{...} inside math
  s = escapeMathTextMacroContents(s);

  return s.trim();
}

interface ExtractedSegment {
  type: 'text' | 'math' | 'code' | 'tag';
  value: string;
  displayMode?: boolean;
}

/**
 * Checks whether an index in text starts an HTML tag (<div...>, </p>, <br/>).
 */
function matchHtmlTagAt(text: string, idx: number): string | null {
  if (text[idx] !== '<') return null;
  const sub = text.slice(idx);
  const m = sub.match(/^<(?:\/?[a-zA-Z!][a-zA-Z0-9-]*(?:\s[^<>]*?)?\/?)>/);
  return m ? m[0] : null;
}

/**
 * Finds the end index (exclusive) for single-$ inline math.
 * Returns -1 if no valid closing $ exists before block/paragraph boundaries.
 */
function findClosingSingleDollar(text: string, contentStart: number): number {
  let braceDepth = 0;
  let firstUnescapedDollar = -1;
  let newlines = 0;

  for (let i = contentStart; i < text.length; i++) {
    const ch = text[i];

    // Track balanced braces so nested math inside \text{if $x > 3$} never splits early
    if (ch === '{' && !isEscapedAt(text, i)) {
      braceDepth++;
    } else if (ch === '}' && !isEscapedAt(text, i)) {
      if (braceDepth > 0) braceDepth--;
    } else if (ch === '$' && !isEscapedAt(text, i)) {
      if (firstUnescapedDollar === -1) {
        firstUnescapedDollar = i;
      }
      if (braceDepth === 0) {
        return i;
      }
    }

    // Abort across hard HTML container boundaries or code placeholders
    if (ch === '\n') {
      newlines++;
      if (
        text[i + 1] === '\n' &&
        newlines > 1 &&
        !text.slice(contentStart, i).includes('\\begin{')
      ) {
        return braceDepth === 0 ? -1 : firstUnescapedDollar;
      }
    }

    if (ch === '<') {
      const rest = text.slice(i);
      if (
        /^<\/(?:p|li|td|th|div|blockquote|h[1-6])\b/i.test(rest) ||
        /^<(?:pre|table|ol|ul)\b/i.test(rest)
      ) {
        return braceDepth === 0 ? -1 : firstUnescapedDollar;
      }
    }

    if (text.startsWith('@@APNANIL_CODE_', i)) {
      return braceDepth === 0 ? -1 : firstUnescapedDollar;
    }
  }
  return braceDepth === 0 ? -1 : firstUnescapedDollar;
}

function findClosingDoubleDollar(text: string, contentStart: number): number {
  for (let i = contentStart; i < text.length - 1; i++) {
    if (text[i] === '$' && text[i + 1] === '$' && !isEscapedAt(text, i)) {
      return i;
    }
  }
  return -1;
}

function findClosingBracketMath(
  text: string,
  contentStart: number,
  closeSeq: '\\]' | '\\)'
): number {
  for (let i = contentStart; i < text.length - 1; i++) {
    if (text[i] === closeSeq[0] && text[i + 1] === closeSeq[1] && !isEscapedAt(text, i)) {
      return i;
    }
  }
  return -1;
}

function findClosingBeginEnv(
  text: string,
  contentStart: number,
  envName: string
): number {
  const escapedEnv = envName.replace('*', '\\*');
  const tokenRegex = new RegExp(`\\\\(begin|end)\\{${escapedEnv}\\}`, 'g');
  tokenRegex.lastIndex = contentStart;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(text)) !== null) {
    if (m[1] === 'begin') depth++;
    else depth--;
    if (depth === 0) {
      return m.index + m[0].length;
    }
  }
  return -1;
}

/**
 * Left-to-right tokenizer across HTML or Markdown text.
 * Preserves existing HTML tags (outside math) and protected code placeholders.
 */
function tokenizeMixedContent(
  input: string,
  preserveHtmlTags: boolean
): ExtractedSegment[] {
  const segments: ExtractedSegment[] = [];
  let i = 0;
  let textBuf = '';

  const flushText = () => {
    if (textBuf) {
      segments.push({ type: 'text', value: textBuf });
      textBuf = '';
    }
  };

  while (i < input.length) {
    // 1. Protected code placeholder
    if (input.startsWith('@@APNANIL_CODE_', i)) {
      const m = input.slice(i).match(/^@@APNANIL_CODE_\d+@@/);
      if (m) {
        flushText();
        segments.push({ type: 'code', value: m[0] });
        i += m[0].length;
        continue;
      }
    }

    // 2. HTML tag outside math (when in HTML mode)
    if (preserveHtmlTags && input[i] === '<') {
      const tag = matchHtmlTagAt(input, i);
      if (tag) {
        flushText();
        segments.push({ type: 'tag', value: tag });
        i += tag.length;
        continue;
      }
    }

    // 3. Escaped literal currency \$ outside math
    if (input[i] === '\\' && input[i + 1] === '$') {
      flushText();
      segments.push({ type: 'text', value: preserveHtmlTags ? '$' : '\\$' });
      i += 2;
      continue;
    }

    // 4. Display math $$...$$
    if (input[i] === '$' && input[i + 1] === '$' && !isEscapedAt(input, i)) {
      const closeIdx = findClosingDoubleDollar(input, i + 2);
      if (closeIdx !== -1) {
        flushText();
        segments.push({
          type: 'math',
          value: input.slice(i + 2, closeIdx),
          displayMode: true,
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // 5. Display math \[...\]
    if (input[i] === '\\' && input[i + 1] === '[' && !isEscapedAt(input, i)) {
      const closeIdx = findClosingBracketMath(input, i + 2, '\\]');
      if (closeIdx !== -1) {
        flushText();
        segments.push({
          type: 'math',
          value: input.slice(i + 2, closeIdx),
          displayMode: true,
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // 6. Inline math \(...\)
    if (input[i] === '\\' && input[i + 1] === '(' && !isEscapedAt(input, i)) {
      const closeIdx = findClosingBracketMath(input, i + 2, '\\)');
      if (closeIdx !== -1) {
        flushText();
        segments.push({
          type: 'math',
          value: input.slice(i + 2, closeIdx),
          displayMode: false,
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // 7. Standalone \begin{env}...\end{env} outside $ delimiters
    if (input[i] === '\\' && input.startsWith('\\begin{', i) && !isEscapedAt(input, i)) {
      const envMatch = input.slice(i).match(/^\\begin\{([a-zA-Z]+\*?)\}/);
      if (envMatch && STANDALONE_MATH_ENVS.has(envMatch[1])) {
        const endIdx = findClosingBeginEnv(input, i + envMatch[0].length, envMatch[1]);
        if (endIdx !== -1) {
          flushText();
          segments.push({
            type: 'math',
            value: input.slice(i, endIdx),
            displayMode: true,
          });
          i = endIdx;
          continue;
        }
      }
    }

    // 8. Inline math $...$ (including adjacent $50$$\text{%}$ handled cleanly)
    if (input[i] === '$' && input[i + 1] !== '$' && !isEscapedAt(input, i)) {
      const closeIdx = findClosingSingleDollar(input, i + 1);
      if (closeIdx !== -1) {
        const rawInner = input.slice(i + 1, closeIdx);
        // Only reject empty $$ (already caught above) or clear bare numbers without closing intent
        if (rawInner.trim().length > 0) {
          flushText();
          segments.push({
            type: 'math',
            value: rawInner,
            displayMode: false,
          });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    textBuf += input[i];
    i++;
  }

  flushText();
  return segments;
}

function escapeMdUnderscores(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '_' && !isEscapedAt(text, i)) {
      out += '\\_';
    } else {
      out += text[i];
    }
  }
  return out;
}

function escapePlainHtmlAngleBrackets(text: string): string {
  return text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Replaces bare LaTeX text formatting macros OUTSIDE math delimiters & code blocks:
 * - \textsf{...} -> <span class="font-sans font-medium">...</span>
 * - \texttt{...} -> <code class="px-1.5 py-0.5 rounded bg-[#F4F5FA] text-[#0E0E12] font-mono text-[0.9em]">...</code>
 * - \textbf{...} -> <strong>...</strong>
 * - \textit{...} / \emph{...} -> <em>...</em>
 * - \textrm{...} / \text{...} -> plain text
 * - \underline{...} -> <u>...</u>
 */
export function convertBareTextMacros(
  text: string,
  target: 'html' | 'markdown'
): string {
  const regex = new RegExp(
    `\\\\(${BARE_TEXT_MACRO_NAMES.join('|')})\\s*\\{`,
    'g'
  );
  let out = '';
  let cursor = 0;

  while (cursor < text.length) {
    regex.lastIndex = cursor;
    const match = regex.exec(text);
    if (!match) {
      out += text.slice(cursor);
      break;
    }

    const matchStart = match.index;
    if (isEscapedAt(text, matchStart)) {
      out += text.slice(cursor, matchStart + 1);
      cursor = matchStart + 1;
      continue;
    }

    const macro = match[1] as BareMacroName;
    const openBraceIdx = matchStart + match[0].length - 1;
    const braced = readBracedArg(text, openBraceIdx);
    if (!braced) {
      out += text.slice(cursor, openBraceIdx + 1);
      cursor = openBraceIdx + 1;
      continue;
    }

    out += text.slice(cursor, matchStart);
    const transformedInner = convertBareTextMacros(braced.content, target);

    if (target === 'html') {
      const safeInner = transformedInner;
      switch (macro) {
        case 'textsf':
          out += `<span class="font-sans font-medium">${safeInner}</span>`;
          break;
        case 'texttt':
          out += `<code class="px-1.5 py-0.5 rounded bg-[#F4F5FA] text-[#0E0E12] font-mono text-[0.9em]">${escapePlainHtmlAngleBrackets(braced.content)}</code>`;
          break;
        case 'textbf':
          out += `<strong>${safeInner}</strong>`;
          break;
        case 'textit':
        case 'emph':
          out += `<em>${safeInner}</em>`;
          break;
        case 'textrm':
        case 'text':
          out += safeInner;
          break;
        case 'underline':
          out += `<u>${safeInner}</u>`;
          break;
      }
    } else {
      switch (macro) {
        case 'texttt':
          out += `\`${braced.content}\``;
          break;
        case 'textbf':
          out += `**${escapeMdUnderscores(transformedInner)}**`;
          break;
        case 'textit':
        case 'emph':
          out += `*${escapeMdUnderscores(transformedInner)}*`;
          break;
        case 'textsf':
        case 'textrm':
        case 'text':
        case 'underline':
          out += escapeMdUnderscores(transformedInner);
          break;
      }
    }

    cursor = braced.endIdx + 1;
  }

  return out;
}

/**
 * Strips dangerous tags/attributes in non-DOM SSR environments while keeping safe HTML.
 * In browser environments, DOMPurify is also executed before restoring KaTeX tokens.
 */
function stripUnsafeHtmlServerSafe(html: string): string {
  return html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

/**
 * Full HTML + KaTeX rendering pipeline (used for GateR PYQ HTML, bare LaTeX macro strings,
 * SSR, and Node verification tests).
 *
 * Returns completely rendered HTML with ZERO raw $, ZERO raw \textsf, and ZERO .katex-mathml.
 */
export function renderHtmlWithMath(
  raw: string,
  sanitizeFn?: (unsafeHtml: string) => string
): string {
  if (!raw) return '';
  let text = String(raw);

  // Step 1: Protect <pre>...</pre> and <code>...</code> blocks from math/macro parsing
  const codePlaceholders: string[] = [];
  text = text.replace(/<pre\b[\s\S]*?>[\s\S]*?<\/pre>/gi, (block) => {
    const token = `@@APNANIL_CODE_${codePlaceholders.length}@@`;
    codePlaceholders.push(block);
    return token;
  });
  text = text.replace(/<code\b[\s\S]*?>[\s\S]*?<\/code>/gi, (block) => {
    const token = `@@APNANIL_CODE_${codePlaceholders.length}@@`;
    codePlaceholders.push(block);
    return token;
  });

  // Step 2: Tokenize math spans & HTML tags left-to-right
  const segments = tokenizeMixedContent(text, true);
  const katexPlaceholders: string[] = [];

  const htmlWithTokens = segments
    .map((seg) => {
      if (seg.type === 'code' || seg.type === 'tag') {
        return seg.value;
      }

      if (seg.type === 'math') {
        const displayMode = Boolean(seg.displayMode);
        const cleaned = cleanMathSegment(seg.value, displayMode);
        const rendered = katex.renderToString(cleaned, {
          ...KATEX_OPTIONS,
          displayMode,
        });
        const wrapped = displayMode
          ? `<div class="katex-display-wrap overflow-x-auto max-w-full my-1.5">${rendered}</div>`
          : rendered;
        const token = `@@APNANIL_KATEX_${katexPlaceholders.length}@@`;
        katexPlaceholders.push(wrapped);
        return token;
      }

      // Plain text segment outside math and outside HTML tags:
      // 1) Convert bare LaTeX formatting macros (\textsf, \texttt, \textbf, etc.)
      // 2) Preserve paragraph breaks when plain text lacks <p> tags
      let out = convertBareTextMacros(seg.value, 'html');
      out = out.replace(/\u00a0/g, ' ');
      return out;
    })
    .join('');

  // Convert bare double newlines outside code blocks if not inside block HTML
  let prepped = htmlWithTokens.replace(/\n{2,}/g, '<br />');

  // Step 3: Restore protected <pre>/<code> blocks BEFORE sanitizing so DOMPurify sanitizes them too
  prepped = prepped.replace(/@@APNANIL_CODE_(\d+)@@/g, (_, idx) => {
    const rawBlock = codePlaceholders[Number(idx)] ?? '';
    if (/^<pre\b/i.test(rawBlock)) {
      return rawBlock.replace(/^<pre\b([^>]*)>/i, (_m, attrs: string) => {
        const extraClasses =
          'bg-[#F4F5FA] rounded-2xl p-3 font-mono text-xs overflow-x-auto max-w-full whitespace-pre border border-black/[0.06] my-2';
        if (/class\s*=\s*"/i.test(attrs)) {
          return `<pre${attrs.replace(/class\s*=\s*"([^"]*)"/i, `class="$1 ${extraClasses}"`)}>`;
        }
        return `<pre class="${extraClasses}"${attrs}>`;
      });
    }
    return rawBlock;
  });

  // Step 4: Sanitize HTML cleanly BEFORE restoring trusted KaTeX spans
  const sanitized = sanitizeFn
    ? sanitizeFn(prepped)
    : stripUnsafeHtmlServerSafe(prepped);

  // Step 5: Restore KaTeX spans (produced strictly with output: 'html')
  return sanitized.replace(/@@APNANIL_KATEX_(\d+)@@/g, (_, idx) => {
    return katexPlaceholders[Number(idx)] ?? '';
  });
}

/**
 * Normalizes mixed Markdown + LaTeX + HTML entities for ReactMarkdown + remarkMath + rehypeKatex.
 * Guarantees newlines around $$ blocks so remark-math never swallows the first line as a fence info string,
 * separates adjacent inline $...$$...$ pairs, and converts bare LaTeX text macros safely.
 */
export function normalizeMathDelimiters(raw: string): string {
  if (!raw) return '';
  const text = String(raw);

  // Protect fenced code blocks ```...``` and inline backtick spans `...`
  const mdCodePlaceholders: string[] = [];
  let protectedText = text.replace(/```[\s\S]*?```/g, (block) => {
    const token = `@@APNANIL_CODE_${mdCodePlaceholders.length}@@`;
    mdCodePlaceholders.push(block);
    return token;
  });
  protectedText = protectedText.replace(/`[^`\n]+`/g, (inlineCode) => {
    const token = `@@APNANIL_CODE_${mdCodePlaceholders.length}@@`;
    mdCodePlaceholders.push(inlineCode);
    return token;
  });

  const segments = tokenizeMixedContent(protectedText, false);
  let rebuilt = '';

  for (let idx = 0; idx < segments.length; idx++) {
    const seg = segments[idx];
    if (seg.type === 'code') {
      rebuilt += seg.value;
    } else if (seg.type === 'math') {
      const displayMode = Boolean(seg.displayMode);
      let cleaned = cleanMathSegment(seg.value, displayMode);
      if (displayMode) {
        // remark-math treats text immediately after $$ on the same line as an info string;
        // always isolate $$ on its own lines.
        rebuilt += `\n\n$$\n${cleaned}\n$$\n\n`;
      } else {
        // Prevent remark-math from prematurely terminating inline math at escaped \$
        cleaned = cleaned.replace(/(?<!\\)\\\$/g, '{\\textdollar}');
        // Avoid merging two back-to-back inline math blocks ($a$$b$) into $$!
        if (rebuilt.endsWith('$')) {
          rebuilt += ' ';
        }
        rebuilt += `$${cleaned}$`;
      }
    } else {
      let plain = convertBareTextMacros(seg.value, 'markdown');
      plain = plain.replace(/\u00a0/g, ' ');
      plain = plain.replace(DOUBLE_ESCAPE_REGEX, '\\$1');
      // Avoid merging immediately after closing inline $ with opening $
      rebuilt += plain;
    }
  }

  return rebuilt.replace(/@@APNANIL_CODE_(\d+)@@/g, (_, idx) => {
    return mdCodePlaceholders[Number(idx)] ?? '';
  });
}

function hasMarkdownBlockSyntax(text: string): boolean {
  const withoutPre = text
    .replace(/<pre\b[\s\S]*?>[\s\S]*?<\/pre>/gi, '')
    .replace(/```[\s\S]*?```/g, '');
  return (
    /(?:^|\n)#{1,4}\s/.test(withoutPre) ||
    /```/.test(text) ||
    /(?:^|\n)\s*[-*]\s+/.test(withoutPre) ||
    /(?:^|\n)\|[^|\n]+\|/.test(withoutPre)
  );
}

/**
 * Detects whether content should go through our synchronous HTML+KaTeX renderer
 * instead of ReactMarkdown:
 * - GateR PYQ HTML (<p>, <br>, <pre>, <table>, <ul>, <ol>, <em>, <strong>, <span>, <img>, etc.)
 * - Plain strings containing bare LaTeX text macros (\textsf{...}, \texttt{...}, etc.) without Markdown headings/lists.
 */
export function isRichHtmlContent(text: string): boolean {
  if (!text) return false;
  const hasHtmlTag =
    /<(?:p|br|ol|ul|li|table|thead|tbody|tr|td|th|pre|code|div|img|sup|sub|blockquote|em|strong|span|b|i|u|a)\b/i.test(
      text
    );
  const looksLikeMarkdown = hasMarkdownBlockSyntax(text);

  if (hasHtmlTag && !looksLikeMarkdown) {
    return true;
  }

  // Plain GateR / LaTeX text containing bare formatting macros outside Markdown
  if (!looksLikeMarkdown) {
    const codeStripped = text.replace(/<pre[\s\S]*?>[\s\S]*?<\/pre>/gi, '');
    const tokens = tokenizeMixedContent(codeStripped, true);
    const hasBareMacro = tokens.some(
      (seg) =>
        seg.type === 'text' &&
        new RegExp(`\\\\(?:${BARE_TEXT_MACRO_NAMES.join('|')})\\s*\\{`).test(
          seg.value
        )
    );
    if (hasBareMacro) {
      return true;
    }
  }

  return false;
}
