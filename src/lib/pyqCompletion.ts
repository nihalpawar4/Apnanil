import { CompletedPyqRecord, PyqSolution, Question } from '@/types';
import { GateRPyqItem } from './pyqLoader';
import { hasAttemptedQuestion, isQuestionCorrect } from './scoring';

export type PyqStatusTab = 'unsolved' | 'completed';
export type CompletedPyqFilter = 'ALL' | 'CORRECT' | 'WRONG';

export interface ParsedPyqKey {
  pending: boolean;
  correctAnswer: string | string[];
  natRange?: { min: number; max: number };
}

export function parseSolvedPyqKey(
  type: GateRPyqItem['type'],
  finalAnswer?: string
): ParsedPyqKey {
  const raw = String(finalAnswer || '').trim();
  if (
    !raw ||
    raw.toLowerCase().includes('verify on gateoverflow') ||
    raw.toLowerCase().includes('set subq_api_key') ||
    raw.toLowerCase().includes('unable to')
  ) {
    return {
      pending: true,
      correctAnswer: type === 'MSQ' ? [] : '',
    };
  }

  if (type === 'MCQ') {
    const clean = raw.replace(/^option\s+/i, '').replace(/^\(([A-D])\)$/i, '$1').trim();
    const letterMatch =
      clean.match(/^([A-D])(?:[.)\s]|$)/i) || clean.match(/\b([A-D])\b/i);
    return {
      pending: false,
      correctAnswer: letterMatch ? letterMatch[1].toUpperCase() : clean.toUpperCase(),
    };
  }

  if (type === 'MSQ') {
    const letters = Array.from(
      new Set(
        Array.from(raw.toUpperCase().matchAll(/\b([A-D])\b/g), (m) => m[1])
      )
    ).sort();
    if (letters.length > 0) {
      return { pending: false, correctAnswer: letters };
    }
    const split = raw
      .split(/[,;/\s]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    return {
      pending: split.length === 0,
      correctAnswer: split,
    };
  }

  // NAT range e.g. "10 to 12" or "0.45 - 0.50"
  const rangeMatch = raw.match(
    /^(-?\d+(?:\.\d+)?)\s*(?:to|–|—|-)\s*(-?\d+(?:\.\d+)?)/i
  );
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[2]);
    if (!Number.isNaN(min) && !Number.isNaN(max)) {
      return {
        pending: false,
        correctAnswer: String((min + max) / 2),
        natRange: { min: Math.min(min, max), max: Math.max(min, max) },
      };
    }
  }

  const numMatch = raw.match(/-?\d+(?:\.\d+)?/);
  return {
    pending: false,
    correctAnswer: numMatch ? numMatch[0] : raw,
  };
}

export function evaluatePyqAnswer(
  pyq: GateRPyqItem,
  userAnswer: string | string[] | undefined,
  solution?: PyqSolution | null
): boolean | null {
  if (!hasAttemptedQuestion(userAnswer)) return null;
  const parsed = parseSolvedPyqKey(pyq.type, solution?.finalAnswer);
  if (parsed.pending) return null;

  const synthetic: Question = {
    id: pyq.id,
    type: pyq.type,
    subject: pyq.subject,
    topic: pyq.topicTags[0] || pyq.subject,
    marks: pyq.marks,
    question: pyq.stemHtml,
    options: pyq.optionsHtml,
    correctAnswer: parsed.correctAnswer,
    natRange: parsed.natRange,
    explanation: '',
    wrongOptionReasons: '',
    gateTrap: '',
    shortcutFormula: '',
    source: 'VERIFIED_PYQ',
  };
  return isQuestionCorrect(synthetic, userAnswer);
}

export function filterAndOrderPyqs(params: {
  baseFilteredPyqs: GateRPyqItem[];
  completedMap: Record<string, CompletedPyqRecord>;
  statusTab: PyqStatusTab;
  completedFilter: CompletedPyqFilter;
  justCompletedIds: Set<string>;
}): GateRPyqItem[] {
  const {
    baseFilteredPyqs,
    completedMap,
    statusTab,
    completedFilter,
    justCompletedIds,
  } = params;

  if (statusTab === 'unsolved') {
    return baseFilteredPyqs.filter(
      (p) => !completedMap[p.id] || justCompletedIds.has(p.id)
    );
  }

  const completedList = baseFilteredPyqs.filter((p) => {
    const rec = completedMap[p.id];
    if (!rec) return false;
    if (completedFilter === 'CORRECT') return rec.isCorrect === true;
    if (completedFilter === 'WRONG') return rec.isCorrect === false;
    return true;
  });

  return completedList.sort((a, b) => {
    const ta = Date.parse(completedMap[b.id]?.completedAt || '') || 0;
    const tb = Date.parse(completedMap[a.id]?.completedAt || '') || 0;
    return ta - tb;
  });
}

export function formatCompletedShortDate(iso?: string): string {
  if (!iso) return 'Done';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'Done';
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}
