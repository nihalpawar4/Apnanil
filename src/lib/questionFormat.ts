import { AiReturnTarget, PendingAiQuestion, QuestionType } from '@/types';
import { GateRPyqItem } from './pyqLoader';

function decodeEntitiesPlain(str: string): string {
  return str
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&le;/g, '\\le ')
    .replace(/&ge;/g, '\\ge ')
    .replace(/&ne;/g, '\\ne ')
    .replace(/&rarr;/g, '\\rightarrow ')
    .replace(/&times;/g, '\\times ');
}

/**
 * Cleans noisy GateR HTML tags while preserving KaTeX $...$ math,
 * pseudocode/code blocks (<pre>), and tables as crisp Markdown.
 */
export function cleanQuestionHtmlForAi(raw: string): string {
  if (!raw) return '';
  let text = String(raw);

  // Convert <pre> pseudocode/code blocks to Markdown fenced code
  text = text.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner: string) => {
    const cleanInner = decodeEntitiesPlain(inner.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));
    return `\n\`\`\`\n${cleanInner.trimEnd()}\n\`\`\`\n`;
  });

  // Convert HTML tables to Markdown tables
  text = text.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_, inner: string) => {
    const rows: string[] = [];
    const trMatches = inner.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || [];
    trMatches.forEach((tr, rIdx) => {
      const cells = (tr.match(/<t[hd]\b[^>]*>[\s\S]*?<\/t[hd]>/gi) || []).map((cell) =>
        decodeEntitiesPlain(cell.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
      );
      if (cells.length > 0) {
        rows.push(`| ${cells.join(' | ')} |`);
        if (rIdx === 0) {
          rows.push(`| ${cells.map(() => '---').join(' | ')} |`);
        }
      }
    });
    return rows.length > 0 ? `\n${rows.join('\n')}\n` : '';
  });

  // Convert inline code, lists, line breaks, and super/subscripts
  text = text
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, inner: string) => `\`${decodeEntitiesPlain(inner)}\``)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/li>/gi, '')
    .replace(/<sup>([\s\S]*?)<\/sup>/gi, '^($1)')
    .replace(/<sub>([\s\S]*?)<\/sub>/gi, '_($1)')
    .replace(/<img\b[^>]*src="([^"]+)"[^>]*>/gi, '\n[Diagram Image: $1]\n')
    .replace(/<[^>]+>/g, '');

  return decodeEntitiesPlain(text)
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function generateAiRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function formatSourcePillLabel(q: PendingAiQuestion): string {
  const shortSub = q.subject.length > 26 ? `${q.subject.slice(0, 24)}…` : q.subject;
  if (q.source === 'review') return `From Test Review · ${shortSub}`;
  if (q.source === 'test') return `From Practice Test · ${shortSub}`;
  return `From PYQ Archive · ${shortSub}`;
}

function formatAnswerValue(ans?: string | string[]): string {
  if (ans === undefined) return 'Unattempted';
  if (Array.isArray(ans)) return ans.length > 0 ? ans.join(', ') : 'Unattempted';
  return ans.trim() ? ans.trim() : 'Unattempted';
}

export function buildQuestionAiPrompt(q: PendingAiQuestion): string {
  const yearTag = q.year ? ` • GATE ${q.year}` : '';
  const topicTag = q.topic ? ` • ${q.topic}` : '';
  const header = `**${q.subject}${yearTag}** (${q.questionType})${topicTag}`;

  const optionsBlock =
    q.options && q.options.length > 0
      ? `\n\n**Options:**\n${q.options
          .map((opt, idx) => `${String.fromCharCode(65 + idx)}) ${opt}`)
          .join('\n')}`
      : '';

  const rawCorrect = Array.isArray(q.correctAnswer)
    ? q.correctAnswer.join(', ')
    : q.correctAnswer || '';
  const hasResolvedKey =
    Boolean(rawCorrect.trim()) && !rawCorrect.startsWith('Verify on');

  if (q.source === 'review' && (q.userAnswer !== undefined || hasResolvedKey)) {
    const userFormatted = formatAnswerValue(q.userAnswer);
    const keyLine = hasResolvedKey
      ? `**Expected Answer:** ${rawCorrect}`
      : '**Expected Answer:** Verify and derive from first principles';

    return `${header}\n\n${q.questionText}${optionsBlock}\n\n**My Answer:** ${userFormatted}\n${keyLine}\n\nExplain step-by-step why the correct answer is right, where my answer went wrong (if wrong/skipped), the exact GATE trap to avoid, and the fastest exam-hall shortcut.`;
  }

  return `${header}\n\n${q.questionText}${optionsBlock}\n\nGive the final answer, full derivation, option elimination, GATE trap alert, and fastest shortcut trick.`;
}

export function createPendingQuestionFromPyq(
  pyq: GateRPyqItem,
  returnTarget: AiReturnTarget,
  cachedAnswer?: string
): PendingAiQuestion {
  return {
    requestId: generateAiRequestId(),
    source: 'pyq',
    subject: pyq.subject,
    topic: pyq.topicTags[0] || pyq.title,
    year: pyq.year,
    questionType: pyq.type as QuestionType,
    questionText: cleanQuestionHtmlForAi(pyq.stemHtml),
    options: pyq.optionsHtml?.map((opt) => cleanQuestionHtmlForAi(opt)),
    correctAnswer: cachedAnswer,
    returnTarget,
  };
}
