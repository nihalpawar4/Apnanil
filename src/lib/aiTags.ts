/**
 * Shared parser & sanitizer for ApnaNil structured bracket tags:
 * [GATE_TRAP], [FORMULA], [SHORTCUT], [SYLLABUS], [SHORT_REVISION], [MERMAID]
 * Ensures raw bracket tags NEVER leak onto mobile screens during live SSE
 * streaming or when the model omits a closing tag.
 */

import {
  ChatQuizCardSpec,
  ChatScheduledTaskSpec,
  QuestionType,
  ScheduledTaskType,
} from '@/types';

export interface ParsedStructuredAi {
  content: string;
  trapAlert?: string;
  formulaBlock?: string;
  shortcutLabel?: string;
  syllabusTag?: string;
  revisionNote?: string;
  mermaidCode?: string;
  scheduledTask?: ChatScheduledTaskSpec;
}

const KNOWN_TAGS = [
  'GATE_TRAP',
  'FORMULA',
  'SHORTCUT',
  'SYLLABUS',
  'SHORT_REVISION',
  'MERMAID',
] as const;

const TAG_HEADINGS: Record<(typeof KNOWN_TAGS)[number], string> = {
  GATE_TRAP: '**GATE Trap Alert:**',
  FORMULA: '**Key Formula:**',
  SHORTCUT: '**Shortcut:**',
  SYLLABUS: '**Syllabus:**',
  SHORT_REVISION: '**Short Revision:**',
  MERMAID: '',
};

export function extractScheduledTaskTag(raw: string): {
  task?: ChatScheduledTaskSpec;
  cleanedText: string;
} {
  if (!raw) return { cleanedText: '' };
  let task: ChatScheduledTaskSpec | undefined;

  const fullRegex = /\[\[\s*SCHEDULE_TASK\s*:\s*(\{[\s\S]*?\})\s*\]\]/i;
  const match = raw.match(fullRegex);
  if (match?.[1]) {
    try {
      const parsed = JSON.parse(match[1]) as Partial<ChatScheduledTaskSpec>;
      const rawType = String(parsed.taskType || 'revision_notes');
      const taskType: ScheduledTaskType =
        rawType === 'generate_test' || rawType === 'reminder'
          ? rawType
          : 'revision_notes';
      if (parsed.title || parsed.scheduledFor) {
        task = {
          title: String(parsed.title || 'Scheduled GATE Task').slice(0, 90),
          taskType,
          subject: String(parsed.subject || 'Operating Systems').slice(0, 70),
          topic: String(parsed.topic || parsed.title || 'Core Revision').slice(0, 90),
          scheduledFor: String(
            parsed.scheduledFor || new Date(Date.now() + 3600000).toISOString()
          ),
          instructions: String(parsed.instructions || parsed.title || '').slice(0, 600),
          questionCount:
            typeof parsed.questionCount === 'number' && parsed.questionCount > 0
              ? Math.min(65, Math.max(1, Math.round(parsed.questionCount)))
              : undefined,
        };
      }
    } catch {
      // ignore malformed JSON
    }
  }

  // Strip full tag AND any incomplete trailing [[SCHEDULE_TASK... during streaming
  const cleanedText = raw
    .replace(fullRegex, '')
    .replace(/\[\[\s*SCHEDULE_TASK[\s\S]*$/i, '')
    .trim();

  return { task, cleanedText };
}

export type QuizCardSegment =
  | { kind: 'text'; text: string }
  | { kind: 'card'; card: ChatQuizCardSpec; index: number }
  | { kind: 'pending_card' };

function normalizeQuizCardSpec(rawObj: Record<string, unknown>): ChatQuizCardSpec | null {
  const question = String(rawObj.question || rawObj.questionText || '').trim();
  if (!question) return null;

  const rawType = String(rawObj.type || rawObj.questionType || 'MCQ').toUpperCase();
  const type: QuestionType =
    rawType === 'MSQ' || rawType === 'NAT' ? rawType : 'MCQ';

  const marks: 1 | 2 = Number(rawObj.marks) === 2 ? 2 : 1;

  const options = Array.isArray(rawObj.options)
    ? rawObj.options
        .map((o) => String(o ?? '').trim())
        .filter(Boolean)
        .slice(0, 4)
    : undefined;

  let correctAnswer: string | string[] = '';
  if (Array.isArray(rawObj.correctAnswer)) {
    correctAnswer = rawObj.correctAnswer
      .map((x) => String(x || '').trim().toUpperCase())
      .filter(Boolean);
  } else if (rawObj.correctAnswer !== undefined && rawObj.correctAnswer !== null) {
    const str = String(rawObj.correctAnswer).trim();
    if (type === 'MSQ' && str.includes(',')) {
      correctAnswer = str
        .split(',')
        .map((x) => x.trim().toUpperCase())
        .filter(Boolean);
    } else {
      correctAnswer = type === 'NAT' ? str : str.toUpperCase();
    }
  }

  return {
    type,
    marks,
    subject: String(rawObj.subject || 'GATE CSE').trim() || 'GATE CSE',
    topic: String(rawObj.topic || 'Concept Drill').trim() || 'Concept Drill',
    question,
    options: type === 'NAT' ? undefined : options,
    solution: String(rawObj.solution || '').trim(),
    correctAnswer,
    tolerance:
      typeof rawObj.tolerance === 'number' && Number.isFinite(rawObj.tolerance) && rawObj.tolerance > 0
        ? rawObj.tolerance
        : 0.02,
    gateTrap: rawObj.gateTrap ? String(rawObj.gateTrap).trim() : undefined,
  };
}

/**
 * Balanced-brace scanner for `[[QUIZ_CARD:{...}]]` blocks so LaTeX `{}` or
 * C code `{}` inside JSON strings never breaks extraction, and incomplete
 * streaming tails collapse into a clean `{ kind: 'pending_card' }` placeholder.
 */
export function splitQuizCardSegments(raw: string): QuizCardSegment[] {
  if (!raw) return [];
  const segments: QuizCardSegment[] = [];
  const tagRe = /\[\[\s*QUIZ_CARD\s*:\s*/gi;

  let cursor = 0;
  let cardIndex = 0;

  while (cursor < raw.length) {
    tagRe.lastIndex = cursor;
    const match = tagRe.exec(raw);
    if (!match) {
      const tail = raw.slice(cursor);
      if (tail.trim()) segments.push({ kind: 'text', text: tail });
      break;
    }

    const prefix = raw.slice(cursor, match.index);
    if (prefix.trim()) {
      segments.push({ kind: 'text', text: prefix });
    }

    const afterColon = match.index + match[0].length;
    const braceStart = raw.indexOf('{', afterColon);
    if (braceStart === -1 || braceStart - afterColon > 8) {
      // Partial opening tag still streaming at end -> hide raw text
      segments.push({ kind: 'pending_card' });
      break;
    }

    let inString = false;
    let escaped = false;
    let depth = 0;
    let jsonEnd = -1;

    for (let i = braceStart; i < raw.length; i++) {
      const ch = raw[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            jsonEnd = i + 1;
            break;
          }
        }
      }
    }

    if (jsonEnd === -1) {
      // Incomplete JSON object mid-stream
      segments.push({ kind: 'pending_card' });
      break;
    }

    const tailAfterBrace = raw.slice(jsonEnd);
    const closeBracketMatch = tailAfterBrace.match(/^\s*\]\]/);
    if (!closeBracketMatch) {
      // Missing final closing `]]` yet while streaming
      if (tailAfterBrace.trim().length <= 4) {
        segments.push({ kind: 'pending_card' });
        break;
      }
    }

    const blockEnd = closeBracketMatch
      ? jsonEnd + closeBracketMatch[0].length
      : jsonEnd;
    const jsonText = raw.slice(braceStart, jsonEnd);

    try {
      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      const spec = normalizeQuizCardSpec(parsed);
      if (spec) {
        segments.push({ kind: 'card', card: spec, index: cardIndex++ });
      }
    } catch {
      // Attempt basic newline/tab control char escape recovery on JSON strings
      try {
        const repaired = jsonText.replace(/[\r\n]+/g, ' ');
        const parsed = JSON.parse(repaired) as Record<string, unknown>;
        const spec = normalizeQuizCardSpec(parsed);
        if (spec) {
          segments.push({ kind: 'card', card: spec, index: cardIndex++ });
        }
      } catch {
        // Ignore unparseable malformed card rather than leaking raw JSON
      }
    }

    cursor = blockEnd;
  }

  return segments;
}

export function stripQuizCardsForCopy(raw: string): string {
  const segs = splitQuizCardSegments(raw);
  return segs
    .map((s) => {
      if (s.kind === 'text') return s.text.trim();
      if (s.kind === 'card') {
        const opts = s.card.options
          ? '\n' +
            s.card.options
              .map((o, i) => `${String.fromCharCode(65 + i)}) ${o}`)
              .join('\n')
          : '';
        return `${s.card.subject} (${s.card.type} · ${s.card.marks}M): ${s.card.question}${opts}`;
      }
      return '';
    })
    .filter(Boolean)
    .join('\n\n');
}

function maskCompletedQuizCards(input: string): {
  masked: string;
  restore: (txt: string) => string;
} {
  const segs = splitQuizCardSegments(input);
  if (!segs.some((s) => s.kind === 'card' || s.kind === 'pending_card')) {
    return { masked: input, restore: (t) => t };
  }
  const tokens: string[] = [];
  let cursor = 0;
  let masked = '';
  const tagRe = /\[\[\s*QUIZ_CARD\s*:\s*/gi;

  // Mask raw completed [[QUIZ_CARD:{...}]] spans verbatim; drop incomplete tail during prose stripping
  while (cursor < input.length) {
    tagRe.lastIndex = cursor;
    const match = tagRe.exec(input);
    if (!match) {
      masked += input.slice(cursor);
      break;
    }
    masked += input.slice(cursor, match.index);
    const braceStart = input.indexOf('{', match.index + match[0].length);
    if (braceStart === -1) {
      break;
    }
    let inString = false;
    let escaped = false;
    let depth = 0;
    let jsonEnd = -1;
    for (let i = braceStart; i < input.length; i++) {
      const ch = input[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            jsonEnd = i + 1;
            break;
          }
        }
      }
    }
    if (jsonEnd === -1) {
      break;
    }
    const after = input.slice(jsonEnd);
    const closeMatch = after.match(/^\s*\]\]/);
    const blockEnd = closeMatch ? jsonEnd + closeMatch[0].length : jsonEnd;
    const placeholder = `__APNANIL_QC_${tokens.length}__`;
    tokens.push(input.slice(match.index, blockEnd));
    masked += placeholder;
    cursor = blockEnd;
  }

  return {
    masked,
    restore: (txt: string) => {
      let out = txt;
      tokens.forEach((orig, idx) => {
        out = out.replace(`__APNANIL_QC_${idx}__`, orig);
      });
      return out;
    },
  };
}

export function stripUnwantedBracketMarkers(text: string): string {
  if (!text) return '';
  const { masked, restore } = maskCompletedQuizCards(text);
  let out = extractScheduledTaskTag(masked).cleanedText;
  for (const tag of KNOWN_TAGS) {
    const label = TAG_HEADINGS[tag];
    // Opening tag on its own or inline
    out = out.replace(
      new RegExp(`\\[\\s*${tag}\\s*\\]\\s*:?`, 'gi'),
      label ? `${label} ` : ''
    );
    // Closing tag
    out = out.replace(new RegExp(`\\[\\s*\\/\\s*${tag}\\s*\\]`, 'gi'), '');
  }
  return restore(out.replace(/\n{3,}/g, '\n\n').trim());
}

export function parseStructuredAiOutput(raw: string): ParsedStructuredAi {
  if (!raw) return { content: '' };

  const extractPaired = (tag: string, text: string) => {
    const regex = new RegExp(
      `\\[\\s*${tag}\\s*\\]([\\s\\S]*?)\\[\\s*\\/\\s*${tag}\\s*\\]`,
      'i'
    );
    const match = text.match(regex);
    if (!match) return { val: undefined, rest: text };
    return {
      val: match[1].trim(),
      rest: text.replace(regex, '').trim(),
    };
  };

  // Also capture single-line unclosed tags like `[SHORTCUT] Master Theorem Case 2`
  const extractSingleLineUnclosed = (tag: string, text: string) => {
    const regex = new RegExp(
      `(?:^|\\n)\\s*(?:\\*\\*)?\\[\\s*${tag}\\s*\\](?:\\*\\*)?\\s*:?\\s*([^\\n]+)`,
      'i'
    );
    const match = text.match(regex);
    if (!match) return { val: undefined, rest: text };
    return {
      val: match[1].trim(),
      rest: text.replace(regex, '').trim(),
    };
  };

  const scheduleExtract = extractScheduledTaskTag(raw);
  let working = scheduleExtract.cleanedText;
  const trap = extractPaired('GATE_TRAP', working);
  working = trap.rest;
  const formula = extractPaired('FORMULA', working);
  working = formula.rest;
  let shortcut = extractPaired('SHORTCUT', working);
  working = shortcut.rest;
  if (!shortcut.val) {
    shortcut = extractSingleLineUnclosed('SHORTCUT', working);
    working = shortcut.rest;
  }
  let syllabus = extractPaired('SYLLABUS', working);
  working = syllabus.rest;
  if (!syllabus.val) {
    syllabus = extractSingleLineUnclosed('SYLLABUS', working);
    working = syllabus.rest;
  }
  const revision = extractPaired('SHORT_REVISION', working);
  working = revision.rest;
  const mermaid = extractPaired('MERMAID', working);
  working = mermaid.rest;

  return {
    content: stripUnwantedBracketMarkers(working),
    trapAlert: trap.val ? stripUnwantedBracketMarkers(trap.val) : undefined,
    formulaBlock: formula.val ? stripUnwantedBracketMarkers(formula.val) : undefined,
    shortcutLabel: shortcut.val
      ? stripUnwantedBracketMarkers(shortcut.val)
      : undefined,
    syllabusTag: syllabus.val ? stripUnwantedBracketMarkers(syllabus.val) : undefined,
    revisionNote: revision.val ? stripUnwantedBracketMarkers(revision.val) : undefined,
    mermaidCode: mermaid.val
      ? mermaid.val.replace(/^```(?:mermaid)?/i, '').replace(/```$/i, '').trim()
      : undefined,
    scheduledTask: scheduleExtract.task,
  };
}

/**
 * Formats live streaming AI content so partial or unclosed bracket tags
 * render as crisp Markdown section headings rather than literal [SHORTCUT] text.
 */
export function formatStreamingAiMarkdown(raw: string): string {
  if (!raw) return '';
  const parsed = parseStructuredAiOutput(raw);
  const parts: string[] = [];
  if (parsed.trapAlert) parts.push(`> **GATE Trap Alert:** ${parsed.trapAlert}`);
  if (parsed.formulaBlock) parts.push(`**Formula:**\n${parsed.formulaBlock}`);
  if (parsed.content) parts.push(parsed.content);
  if (parsed.shortcutLabel) parts.push(`**Shortcut:** ${parsed.shortcutLabel}`);
  if (parsed.revisionNote) parts.push(`**Short Revision:** ${parsed.revisionNote}`);
  return stripUnwantedBracketMarkers(parts.join('\n\n'));
}
