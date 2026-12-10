/**
 * Shared parser & sanitizer for ApnaNil structured bracket tags:
 * [GATE_TRAP], [FORMULA], [SHORTCUT], [SYLLABUS], [SHORT_REVISION], [MERMAID]
 * Ensures raw bracket tags NEVER leak onto mobile screens during live SSE
 * streaming or when the model omits a closing tag.
 */

import { ChatScheduledTaskSpec, ScheduledTaskType } from '@/types';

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

export function stripUnwantedBracketMarkers(text: string): string {
  if (!text) return '';
  let out = extractScheduledTaskTag(text).cleanedText;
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
  return out.replace(/\n{3,}/g, '\n\n').trim();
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
