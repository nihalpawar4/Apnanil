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

/**
 * Robustly extracts a JSON array of objects from messy LLM output:
 * handles [...], {"questions": [...]}, single {...}, or trailing text.
 */
export function sanitizeAndParseQuestionArray<T extends object>(raw: string): T[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return [];

  const unwrap = (val: unknown): T[] => {
    if (Array.isArray(val)) return val.filter((x) => typeof x === 'object' && x !== null) as T[];
    if (val && typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      if (Array.isArray(obj.questions)) return obj.questions as T[];
      if (Array.isArray(obj.items)) return obj.items as T[];
      if (typeof obj.question === 'string') return [obj as T];
    }
    return [];
  };

  try {
    const parsed = sanitizeAndParseJson<unknown>(trimmed);
    const arr = unwrap(parsed);
    if (arr.length > 0) return arr;
  } catch {
    // Try balanced bracket scan for [...] array ignoring trailing text
  }

  const startIdx = trimmed.indexOf('[');
  if (startIdx !== -1) {
    let depth = 0;
    let inStr = false;
    for (let i = startIdx; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (ch === '"' && trimmed[i - 1] !== '\\') {
        inStr = !inStr;
        continue;
      }
      if (inStr) continue;
      if (ch === '[') depth++;
      else if (ch === ']') {
        depth--;
        if (depth === 0) {
          try {
            const slice = trimmed.slice(startIdx, i + 1);
            const parsedSlice = sanitizeAndParseJson<unknown>(slice);
            const arr = unwrap(parsedSlice);
            if (arr.length > 0) return arr;
          } catch {
            // Try recovering individual {...} objects below
          }
          break;
        }
      }
    }
  }

  // Fallback: salvage valid complete {...} question objects individually
  const salvaged: T[] = [];
  let objStart = -1;
  let objDepth = 0;
  let inStr = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '"' && trimmed[i - 1] !== '\\') {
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
        const chunk = trimmed.slice(objStart, i + 1);
        try {
          const parsedObj = sanitizeAndParseJson<Record<string, unknown>>(chunk);
          if (typeof parsedObj?.question === 'string') {
            salvaged.push(parsedObj as T);
          }
        } catch {
          // Skip broken object chunk
        }
        objStart = -1;
      }
    }
  }

  return salvaged;
}
