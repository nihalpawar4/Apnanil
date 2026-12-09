/**
 * Battle-tested LaTeX-Safe JSON Sanitizer
 * Repairs unescaped LaTeX backslashes (\frac, \theta, \Sigma, \right, \beta, \neq, etc.)
 * inside JSON string literals before JSON.parse() so math formulas never crash parsing.
 */

const LATEX_PREFIXES = [
  'frac',
  'forall',
  'theta',
  'times',
  'text',
  'textbf',
  'textit',
  'to',
  'tau',
  'tilde',
  'triangle',
  'right',
  'rightarrow',
  'Rightarrow',
  'rho',
  'rceil',
  'rfloor',
  'beta',
  'binom',
  'big',
  'Big',
  'bar',
  'begin',
  'bullet',
  'neq',
  'ne',
  'not',
  'nu',
  'nabla',
  'natural',
  'nexists',
];

export function extractJsonSubstring(raw: string): string {
  let cleaned = raw.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    cleaned = fenceMatch[1].trim();
  }
  const firstArr = cleaned.indexOf('[');
  const firstObj = cleaned.indexOf('{');
  let start = -1;
  if (firstArr !== -1 && firstObj !== -1) {
    start = Math.min(firstArr, firstObj);
  } else {
    start = Math.max(firstArr, firstObj);
  }
  if (start > 0) cleaned = cleaned.slice(start);

  const lastArr = cleaned.lastIndexOf(']');
  const lastObj = cleaned.lastIndexOf('}');
  const end = Math.max(lastArr, lastObj);
  if (end !== -1 && end < cleaned.length - 1) {
    cleaned = cleaned.slice(0, end + 1);
  }
  return cleaned;
}

export function repairLatexJsonString(raw: string): string {
  const input = extractJsonSubstring(raw);
  let out = '';
  let inString = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      continue;
    }

    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }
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

    if (ch === '\\') {
      const next = input[i + 1];
      if (next === undefined) {
        out += '\\\\';
        continue;
      }
      if (next === '\\' || next === '"' || next === '/') {
        out += ch + next;
        i++;
        continue;
      }
      if (next === 'u' && /^[0-9a-fA-F]{4}/.test(input.slice(i + 2, i + 6))) {
        out += input.slice(i, i + 6);
        i += 5;
        continue;
      }

      const rest = input.slice(i + 1);
      const isLatexCmd = LATEX_PREFIXES.some((cmd) => {
        if (!rest.startsWith(cmd)) return false;
        const after = rest[cmd.length];
        return !after || !/[a-zA-Z]/.test(after);
      });

      if (isLatexCmd) {
        out += '\\\\';
        continue;
      }

      if (next === 'n' || next === 'r' || next === 't' || next === 'b' || next === 'f') {
        out += ch + next;
        i++;
        continue;
      }

      out += '\\\\';
      continue;
    }

    out += ch;
  }

  return out.replace(/,\s*([}\]])/g, '$1');
}

export function sanitizeAndParseJson<T>(raw: string): T {
  const repaired = repairLatexJsonString(raw);
  try {
    return JSON.parse(repaired) as T;
  } catch {
    const fallback = extractJsonSubstring(raw)
      .replace(/\\(?!["\\/bfnrtu])/g, '\\\\')
      .replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(fallback) as T;
  }
}
