/**
 * Shared parser & sanitizer for ApnaNil structured bracket tags:
 * [GATE_TRAP], [FORMULA], [SHORTCUT], [SYLLABUS], [SHORT_REVISION], [MERMAID]
 * Ensures raw bracket tags NEVER leak onto mobile screens during live SSE
 * streaming or when the model omits a closing tag.
 */

export interface ParsedStructuredAi {
  content: string;
  trapAlert?: string;
  formulaBlock?: string;
  shortcutLabel?: string;
  syllabusTag?: string;
  revisionNote?: string;
  mermaidCode?: string;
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

export function stripUnwantedBracketMarkers(text: string): string {
  if (!text) return '';
  let out = text;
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

  let working = raw;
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
