/**
 * Bulletproof JSON-LaTeX sanitizer and math text normalizer for ApnaNil Practice & Quiz Cards.
 * Fixes unescaped LaTeX backslashes inside JSON strings, slipped control characters
 * (\t, \f, \b, \r, \n from single-backslash \to/\frac/\beta/\rightarrow/\neq),
 * unbalanced $ delimiters, prose-swallowing $...$ spans, and bare LaTeX tokens.
 */

const TEX_T_RE =
  /^(?:to(?![a-zA-Z])|text|times(?![a-zA-Z])|theta(?![a-zA-Z])|tau(?![a-zA-Z])|triangle|top(?![a-zA-Z])|tilde(?![a-zA-Z])|tan(?![a-zA-Z])|tanh(?![a-zA-Z])|therefore(?![a-zA-Z])|tiny(?![a-zA-Z])|twohead)/;

const TEX_N_RE =
  /^(?:neq|neg|nu|nabla|natural|nexists|notin|nsubseteq|nsupseteq|nwarrow|nearrow)(?![a-zA-Z])/;

/**
 * Escapes unescaped LaTeX backslashes inside JSON string literals before JSON.parse().
 * Safely leaves valid JSON escapes (\\", \\\\, \\/, \\uXXXX, real \\n/\\t) intact and
 * never double-escapes already escaped \\\\to / \\\\text sequences.
 */
export function escapeLatexBackslashesInJson(rawJson: string): string {
  if (!rawJson) return rawJson;
  let out = '';
  let inString = false;

  for (let i = 0; i < rawJson.length; i++) {
    const ch = rawJson[i];

    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      continue;
    }

    // Raw unescaped control chars inside JSON string -> escape safely
    if (ch === '\n') {
      out += '\\n';
      continue;
    }
    if (ch === '\r') {
      out += '\\r';
      continue;
    }
    if (ch === '\t') {
      out += '\\t';
      continue;
    }

    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }

    if (ch !== '\\') {
      out += ch;
      continue;
    }

    // ch === '\\'
    const next = rawJson[i + 1];
    if (next === undefined) {
      out += '\\\\';
      continue;
    }

    // Already valid structural escape: \\", \\\\, \\/
    if (next === '"' || next === '\\' || next === '/') {
      out += ch + next;
      i++;
      continue;
    }

    // Valid unicode escape: \uXXXX
    if (next === 'u' && /^[0-9a-fA-F]{4}/.test(rawJson.slice(i + 2, i + 6))) {
      out += rawJson.slice(i, i + 6);
      i += 5;
      continue;
    }

    const afterSlash = rawJson.slice(i + 1);

    // Colliding JSON escapes caused by single-backslash LaTeX:
    if (next === 't') {
      out += TEX_T_RE.test(afterSlash) ? '\\\\t' : '\\t';
      i++;
      continue;
    }

    if (next === 'f') {
      out +=
        i + 2 < rawJson.length && /[a-zA-Z]/.test(rawJson[i + 2])
          ? '\\\\f'
          : '\\f';
      i++;
      continue;
    }

    if (next === 'b') {
      out +=
        i + 2 < rawJson.length && /[a-zA-Z]/.test(rawJson[i + 2])
          ? '\\\\b'
          : '\\b';
      i++;
      continue;
    }

    if (next === 'r') {
      out +=
        i + 2 < rawJson.length && /[a-zA-Z]/.test(rawJson[i + 2])
          ? '\\\\r'
          : '\\r';
      i++;
      continue;
    }

    if (next === 'n') {
      out += TEX_N_RE.test(afterSlash) ? '\\\\n' : '\\n';
      i++;
      continue;
    }

    // Any other backslash inside JSON string (\in, \infty, \sum, \alpha, \leq, \{, \_, ...)
    out += '\\\\' + next;
    i++;
  }

  return out;
}

/**
 * Extracts the outermost balanced JSON object `{...}` from model text, ignoring braces inside strings.
 */
function extractBalancedJsonObject(rawText: string): string | null {
  const cleaned = rawText
    .replace(/^\s*```(?:json|JSON)?\s*/g, '')
    .replace(/\s*```\s*$/g, '')
    .trim();

  const start = cleaned.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escapeNext = false;

  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escapeNext = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return cleaned.slice(start, i + 1);
      }
    }
  }

  const lastBrace = cleaned.lastIndexOf('}');
  if (lastBrace > start) return cleaned.slice(start, lastBrace + 1);
  return null;
}

/**
 * Sanitizes and parses a Quiz JSON payload from an LLM response without silently
 * mangling single-backslash LaTeX commands.
 */
export function sanitizeAndParseQuizJson<T = Record<string, unknown>>(rawJson: string): T | null {
  if (!rawJson || typeof rawJson !== 'string') return null;

  const candidate = extractBalancedJsonObject(rawJson) || rawJson.trim();
  const attempts: string[] = [escapeLatexBackslashesInJson(candidate), candidate];

  // Fallback cleaning trailing commas before } or ]
  attempts.push(
    escapeLatexBackslashesInJson(candidate).replace(/,\s*([}\]])/g, '$1'),
    candidate.replace(/,\s*([}\]])/g, '$1')
  );

  for (const attempt of attempts) {
    try {
      const parsed = JSON.parse(attempt);
      if (parsed && typeof parsed === 'object') {
        return parsed as T;
      }
    } catch {
      // try next recovery pass
    }
  }

  return null;
}

/**
 * Parses a batch of question objects from a raw LLM JSON response using
 * escapeLatexBackslashesInJson before JSON.parse().
 * If a multi-question payload was truncated mid-stream (e.g. Q1 complete, Q2 cut off),
 * salvages every complete `{...}` question object cleanly instead of discarding the batch.
 */
export function sanitizeAndParseBatchQuestions<T extends object>(
  rawText: string
): T[] {
  if (!rawText || typeof rawText !== 'string') return [];

  const cleaned = rawText
    .replace(/^\s*```(?:json|JSON)?\s*/g, '')
    .replace(/\s*```\s*$/g, '')
    .trim();

  const unwrapArray = (val: unknown): T[] => {
    if (Array.isArray(val)) {
      return val.filter((x) => typeof x === 'object' && x !== null) as T[];
    }
    if (val && typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      if (Array.isArray(obj.questions)) {
        return obj.questions.filter((x) => typeof x === 'object' && x !== null) as T[];
      }
      if (Array.isArray(obj.items)) {
        return obj.items.filter((x) => typeof x === 'object' && x !== null) as T[];
      }
      if (typeof obj.questionText === 'string' || typeof obj.question === 'string') {
        return [obj as T];
      }
    }
    return [];
  };

  // Pass 1: parse full JSON after LaTeX backslash repair
  const parsedObj = sanitizeAndParseQuizJson<unknown>(cleaned);
  if (parsedObj) {
    const arr = unwrapArray(parsedObj);
    if (arr.length > 0) return arr;
  }

  // Pass 2: direct array `[...]` slice parse
  const firstBracket = cleaned.indexOf('[');
  if (firstBracket !== -1) {
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = firstBracket; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === '\\' && inStr) {
        esc = true;
        continue;
      }
      if (ch === '"') {
        inStr = !inStr;
        continue;
      }
      if (inStr) continue;
      if (ch === '[') depth++;
      else if (ch === ']') {
        depth--;
        if (depth === 0) {
          const slice = cleaned.slice(firstBracket, i + 1);
          for (const candidate of [
            escapeLatexBackslashesInJson(slice),
            escapeLatexBackslashesInJson(slice).replace(/,\s*([}\]])/g, '$1'),
            slice,
          ]) {
            try {
              const arr = unwrapArray(JSON.parse(candidate));
              if (arr.length > 0) return arr;
            } catch {
              // fallback to per-object salvage
            }
          }
          break;
        }
      }
    }
  }

  // Pass 3: Salvage every complete valid question object `{...}` individually (handles truncated Q2)
  const salvaged: T[] = [];
  let scanFrom = firstBracket !== -1 ? firstBracket : 0;
  let objStart = -1;
  let objDepth = 0;
  let inStr = false;
  let esc = false;

  for (let i = scanFrom; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (esc) {
      esc = false;
      continue;
    }
    if (ch === '\\' && inStr) {
      esc = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === '{') {
      if (objDepth === 0) objStart = i;
      objDepth++;
    } else if (ch === '}' && objDepth > 0) {
      objDepth--;
      if (objDepth === 0 && objStart !== -1) {
        const chunk = cleaned.slice(objStart, i + 1);
        const parsedChunk = sanitizeAndParseQuizJson<Record<string, unknown>>(chunk);
        if (
          parsedChunk &&
          (typeof parsedChunk.questionText === 'string' ||
            typeof parsedChunk.question === 'string')
        ) {
          salvaged.push(parsedChunk as T);
        }
        objStart = -1;
      }
    }
  }

  return salvaged;
}

/**
 * Repairs ASCII control characters left behind if a string was parsed by JSON.parse()
 * without escaping LaTeX backslashes (\to -> \t+o, \frac -> \f+rac, \beta -> \b+eta, \rightarrow -> \r+ightarrow).
 */
export function repairControlCharsAndLatex(text: string): string {
  if (!text) return text;
  let repaired = text;

  // \t (0x09) + o/ext/imes/heta/au/riangle/op/ilde/an/herefore/iny
  repaired = repaired.replace(
    /\x09(o(?![a-zA-Z])|ext|imes(?![a-zA-Z])|heta(?![a-zA-Z])|au(?![a-zA-Z])|riangle|op(?![a-zA-Z])|ilde(?![a-zA-Z])|an(?![a-zA-Z])|anh(?![a-zA-Z])|herefore(?![a-zA-Z])|iny(?![a-zA-Z])|wohead)/g,
    '\\t$1'
  );

  // \f (0x0c) + rac/orall/box
  repaired = repaired.replace(/\x0c([a-zA-Z]+)/g, '\\f$1');

  // \b (0x08) + eta/inom/mod/ar/ig/egin/ackslash/ot/ullet/oxed
  repaired = repaired.replace(/\x08([a-zA-Z]+)/g, '\\b$1');

  // \r (0x0d) + ightarrow/ight/ho/angle/ceil/floor/m/ef
  repaired = repaired.replace(/\x0d([a-zA-Z]+)/g, '\\r$1');

  // \n (0x0a) followed immediately by eq/eg/abla/exists/otin/ubseteq (when not a normal newline word)
  repaired = repaired.replace(
    /\x0a(eq(?![a-zA-Z])|eg(?![a-zA-Z])|abla(?![a-zA-Z])|exists(?![a-zA-Z])|otin(?![a-zA-Z])|ubseteq|upseteq|warrow|earrow)/g,
    '\\n$1'
  );

  return repaired;
}

const MATH_FUNC_IDENTIFIERS = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'log', 'mod', 'max', 'min',
  'sup', 'inf', 'gcd', 'lcm', 'det', 'lim', 'exp', 'deg', 'arg', 'dim',
  'ker', 'dom', 'ran', 'sgn', 'abs', 'iff', 'not', 'and', 'or', 'xor',
  'big', 'end', 'let', 'set', 'nil', 'eof', 'true', 'false', 'int', 'void',
  'char', 'else', 'for', 'while', 'case', 'fork', 'wait', 'exec',
]);

const ENGLISH_PROSE_STOPWORDS = new Set([
  'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'the', 'this', 'that', 'these', 'those',
  'too', 'very', 'so', 'here', 'there', 'when', 'where', 'why', 'how',
  'which', 'who', 'whom', 'whose',
  'because', 'since', 'while', 'although', 'though', 'unless', 'until',
  'must', 'should', 'would', 'could', 'will', 'can', 'cannot',
  'never', 'always', 'only', 'have', 'has', 'had', 'does', 'did',
  'based', 'coarse', 'reduce', 'shift', 'conflict', 'conflicts',
  'lookahead', 'lookaheads', 'fails', 'fail', 'means', 'gives', 'makes',
  'causes', 'becomes', 'requires', 'holds', 'occurs', 'valid', 'invalid',
  'correct', 'wrong', 'false', 'trap', 'avoid', 'never', 'remember',
  'note', 'step', 'thus', 'hence', 'therefore', 'since', 'with', 'from',
  'into', 'onto', 'between', 'among', 'without', 'using', 'under', 'over',
]);

/**
 * Detects if a single-dollar `$ ... $` body has mistakenly swallowed English prose sentences
 * (e.g. `$SLR(1)'s \text{FOLLOW}-based reduce lookaheads are too coarse: here = \in \text{FOLLOW}(R)$`).
 */
function isProseSwallowingMathSpan(inner: string): boolean {
  if (!inner || inner.length < 18) return false;
  // Never unwrap if inside multi-line align/array/cases environment
  if (/\\begin\{/.test(inner)) return false;

  // Strip explicit LaTeX \text{...}, \mathrm{...}, etc. before counting bare prose words
  const stripped = inner
    .replace(/\\(?:text|textsf|texttt|textbf|textit|textrm|mathrm|mathbf|mathit)\{[^{}]*\}/g, ' ')
    .replace(/\\[a-zA-Z]+/g, ' ');

  // Apostrophe-s or colon inside `$...$` + spaces strongly indicates a prose sentence
  const hasProsePunct = /'s\b|:\s+[a-zA-Z]{2,}|,\s+[a-z]{3,}\s+[a-z]{3,}/.test(stripped);

  // Reject spans >= 8 chars containing spaces + prose words and zero math symbols/commands
  const hasAnyMathSymbol = /[\\=<>^_+\-*/|{}()[\]]/.test(inner);
  const withoutParensOrFunc = stripped.trim();
  if (!hasAnyMathSymbol && /[a-z]{2,}\s+[a-z]{2,}/i.test(withoutParensOrFunc)) {
    return true;
  }

  // Lower threshold slightly when spaces + common prose connectors appear without math ops
  let proseCount = 0;
  const bareWords =
    stripped.match(/(?<![A-Za-z0-9_\\])[a-z]{2,}(?![A-Za-z0-9_])/g) || [];
  let stopwordCount = 0;

  for (const w of bareWords) {
    if (MATH_FUNC_IDENTIFIERS.has(w)) continue;
    if (w.length >= 3) proseCount++;
    if (ENGLISH_PROSE_STOPWORDS.has(w)) stopwordCount++;
  }

  if (proseCount >= 4) return true;
  if (stopwordCount >= 2 && bareWords.length >= 3) return true;
  if (hasProsePunct && proseCount >= 2) return true;
  return false;
}

const BARE_LATEX_ANCHOR_SET = new Set([
  'to', 'rightarrow', 'leftarrow', 'leftrightarrow', 'Rightarrow', 'Leftarrow', 'Leftrightarrow',
  'mapsto', 'implies', 'iff', 'gets',
  'in', 'notin', 'ni', 'subset', 'subseteq', 'supset', 'supseteq', 'nsubseteq', 'nsupseteq',
  'cup', 'cap', 'setminus', 'emptyset', 'varnothing',
  'forall', 'exists', 'nexists', 'neg', 'land', 'lor', 'vdash', 'models', 'equiv', 'cong',
  'leq', 'le', 'geq', 'ge', 'neq', 'ne', 'approx', 'sim', 'simeq', 'propto', 'll', 'gg',
  'times', 'cdot', 'div', 'pm', 'mp', 'circ', 'oplus', 'otimes', 'bmod', 'pmod',
  'frac', 'dfrac', 'tfrac', 'binom', 'sqrt', 'sum', 'prod', 'int', 'lim', 'log', 'ln', 'lg',
  'infty', 'partial', 'nabla', 'therefore', 'because', 'dots', 'ldots', 'cdots', 'vdots',
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta', 'vartheta',
  'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'upsilon',
  'phi', 'varphi', 'chi', 'psi', 'omega',
  'Alpha', 'Beta', 'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Phi', 'Psi', 'Omega',
  'mathcal', 'mathbb', 'mathfrak', 'overline', 'underline', 'hat', 'bar', 'tilde', 'vec',
  'langle', 'rangle', 'lfloor', 'rfloor', 'lceil', 'rceil', 'mid', 'left', 'right',
]);

/**
 * Unwraps prose-swallowing `$...$` spans, balances stray `$` delimiters line-by-line,
 * and wraps bare LaTeX expressions outside `$...$` in clean inline `$...$` delimiters.
 */
function sanitizeInlineMathOutsideCode(segment: string): string {
  // 1. Protect display math $$...$$ temporarily
  const displayBlocks: string[] = [];
  let text = segment.replace(/\$\$([\s\S]*?)\$\$/g, (full) => {
    const idx = displayBlocks.length;
    displayBlocks.push(full);
    return `@@APNANIL_DISP_${idx}@@`;
  });

  // Protect \[...\] and \(...\) blocks temporarily
  text = text.replace(/\\\[([\s\S]*?)\\\]|\\\(([\s\S]*?)\\\)/g, (full) => {
    const idx = displayBlocks.length;
    displayBlocks.push(full);
    return `@@APNANIL_DISP_${idx}@@`;
  });

  // 1b. Escape standalone currency like "$50 and" before `$...$` pair detection
  text = text.replace(
    /(^|[^\\])\$(\d+(?:[.,]\d+)?)(?=\s+[a-zA-Z]{2,})/g,
    '$1\\$$$2'
  );

  // 2. Unwrap any balanced single-dollar span that swallowed English prose
  text = text.replace(/(^|[^\\])\$([^\n$]+?)(?<!\\)\$/g, (full, prefix: string, inner: string) => {
    if (isProseSwallowingMathSpan(inner)) {
      return `${prefix}${inner.trim()}`;
    }
    return full;
  });

  // 3. Fix odd/unbalanced single `$` line-by-line
  text = text
    .split('\n')
    .map((line) => {
      const dollarIndices: number[] = [];
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '$' && (i === 0 || line[i - 1] !== '\\')) {
          dollarIndices.push(i);
        }
      }
      if (dollarIndices.length % 2 === 0) return line;

      const lastIdx = dollarIndices[dollarIndices.length - 1];
      const after = line.slice(lastIdx + 1);
      // Pure currency like $50 -> escape to \$50
      if (/^\d+(?:[.,]\d+)?(?:\s|$|[,.])/.test(after)) {
        return line.slice(0, lastIdx) + '\\$' + after;
      }
      // If trailing fragment looks like pure short math expression, close it
      if (
        after.trim().length > 0 &&
        after.trim().length <= 48 &&
        !isProseSwallowingMathSpan(after) &&
        (/[=^_<>\\]/.test(after) || /^[A-Za-z0-9_(){}[\]+\-*/\s]+$/.test(after.trim()))
      ) {
        return `${line}$`;
      }
      // Otherwise remove the orphan stray `$`
      return line.slice(0, lastIdx) + after;
    })
    .join('\n');

  // 4. Protect valid balanced $...$ spans before fixing bare LaTeX outside math mode
  const inlineBlocks: string[] = [];
  text = text.replace(/(^|[^\\])(\$[^\n$]+?(?<!\\)\$)/g, (_full, prefix: string, span: string) => {
    const idx = inlineBlocks.length;
    inlineBlocks.push(span);
    return `${prefix}@@APNANIL_INL_${idx}@@`;
  });

  // 5. Convert standalone bare prose text formatting commands outside math mode
  text = text
    .replace(/\\textbf\{([^{}]*)\}/g, '**$1**')
    .replace(/\\(?:textit|emph)\{([^{}]*)\}/g, '*$1*')
    .replace(/\\texttt\{([^{}]*)\}/g, '`$1`')
    .replace(/\\textsf\{([^{}]*)\}/g, '$1')
    .replace(/\\textrm\{([^{}]*)\}/g, '$1');

  // 6. Wrap bare LaTeX formulas outside math mode (e.g., `= \in \text{FOLLOW}(R)`, `R \to L`, `x\neq0`)
  // Restrict non-backslash identifiers to single letters, UPPERCASE names, numbers, or known math functions so English words like `and`/`with` stop the run.
  const mathAtom =
    '(?:\\\\[a-zA-Z]+(?:\\{[^{}]*\\})*(?:\\([^()\\n]{0,24}\\))?|@@APNANIL_INL_\\d+@@|[A-Za-z](?:_[A-Za-z0-9]+|\\([^()\\n]{1,16}\\))?(?![A-Za-z0-9_])|[A-Z]{2,}(?:\\([^()\\n]{1,20}\\))?|[0-9]+(?:\\.[0-9]+)?|(?:sin|cos|tan|log|ln|lg|mod|max|min|det|gcd|lcm|lim|exp)(?![a-zA-Z])|[=<>≤≥≠!+\\-*/^|&,:;.\\[\\]{}()])';

  text = text.replace(
    new RegExp(
      `((?:(?:(?<![A-Za-z0-9_'])[A-Za-z](?:_[A-Za-z0-9]+|\\([^()\\n]{1,16}\\))?(?![A-Za-z0-9_])|(?<![A-Za-z0-9_'])[A-Z]{2,}\\([^()\\n]{1,16}\\)|[=<>≤≥≠]|\\\\le|\\\\ge|\\\\neq)(?:\\s+|(?=[\\\\])))*)(\\\\[a-zA-Z]+(?:\\{[^{}]*\\})*(?:\\([^()\\n]{0,24}\\))?)(?:((?:\\s+|(?=[0-9A-Za-z\\\\]))${mathAtom})*)`,
      'g'
    ),
    (full, _leading: string, firstCmd: string) => {
      const cmdMatch = firstCmd.match(/^\\([a-zA-Z]+)/);
      const cmdName = cmdMatch ? cmdMatch[1] : '';
      if (!cmdName || !BARE_LATEX_ANCHOR_SET.has(cmdName)) return full;

      // Trim off trailing multi-letter lowercase English words captured at the tail
      let expr = full;
      const tailProseMatch = expr.match(/([\s,;:]+(?:[a-z]{2,}(?:\s+[a-z]{2,})*)\s*)$/);
      let trailingProse = '';
      if (tailProseMatch) {
        const candidateWord = tailProseMatch[1].trim().split(/\s+/)[0]?.toLowerCase() || '';
        if (candidateWord.length >= 2 && !MATH_FUNC_IDENTIFIERS.has(candidateWord) && !candidateWord.startsWith('\\')) {
          trailingProse = tailProseMatch[1];
          expr = expr.slice(0, expr.length - trailingProse.length);
        }
      }

      // Avoid capturing trailing standalone punctuation (.,;:) inside `$...$`
      let trailingPunct = '';
      const punctMatch = expr.match(/([.,;:!?]+)$/);
      if (punctMatch && !expr.endsWith('...')) {
        trailingPunct = punctMatch[1];
        expr = expr.slice(0, expr.length - trailingPunct.length);
      }

      const trimmedExpr = expr.trim();
      if (!trimmedExpr || trimmedExpr.includes('@@APNANIL_INL_') || trimmedExpr.includes('@@APNANIL_DISP_')) {
        return full;
      }

      const leadingSpace = full.match(/^\s*/)?.[0] || '';
      const wrappedIdx = inlineBlocks.length;
      inlineBlocks.push(`$${trimmedExpr}$`);
      return `${leadingSpace}@@APNANIL_INL_${wrappedIdx}@@${trailingPunct}${trailingProse}`;
    }
  );

  // Also unwrap stray bare \text{FOO} / \mathrm{FOO} outside math mode
  text = text.replace(/\\(?:text|mathrm)\{([^{}]+)\}/g, '$1');

  // Restore inline & display placeholders
  text = text.replace(/@@APNANIL_INL_(\d+)@@/g, (_m, i) => inlineBlocks[Number(i)] ?? '');
  text = text.replace(/@@APNANIL_DISP_(\d+)@@/g, (_m, i) => displayBlocks[Number(i)] ?? '');

  return text;
}

/**
 * Full normalization pipeline for quiz cards, GATE Traps, solutions, and math prose:
 * protects fenced code blocks / inline backtick code spans, repairs control characters,
 * unwraps prose-swallowing $...$ spans, balances delimiters, and wraps bare LaTeX.
 */
export function normalizeMathText(input: string): string {
  if (!input || typeof input !== 'string') return input || '';

  const protectedCode: string[] = [];
  // Protect fenced code blocks, <pre>/<code> HTML blocks, and inline backticks
  const withPlaceholders = input.replace(
    /```[\s\S]*?```|<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>|`[^`\n]+`/gi,
    (match) => {
      const idx = protectedCode.length;
      protectedCode.push(match);
      return `@@APNANIL_QCODE_${idx}@@`;
    }
  );

  const repaired = repairControlCharsAndLatex(withPlaceholders);
  const normalized = sanitizeInlineMathOutsideCode(repaired);

  return normalized.replace(/@@APNANIL_QCODE_(\d+)@@/g, (_m, i) => protectedCode[Number(i)] ?? '');
}
