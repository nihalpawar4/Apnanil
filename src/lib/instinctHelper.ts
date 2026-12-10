import {
  InstinctDecision,
  InstinctDrillCard,
  InstinctDrillCardResult,
  InstinctEvaluation,
  InstinctSessionRecord,
} from '@/types';
import { GateRPyqItem } from './pyqLoader';

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function formatCallLabel(
  call: InstinctDecision
): string {
  switch (call) {
    case 'solve_now':
      return 'Solve Now (<2m)';
    case 'round_2':
      return 'Mark Round 2';
    case 'hard_skip':
      return 'Hard Skip';
    case 'timed_out':
      return 'Timed Out (25s)';
  }
}

export function scoreInstinctDecision(params: {
  card: InstinctDrillCard;
  evalResult: InstinctEvaluation;
  userCall: InstinctDecision;
  decisionTimeSec: number;
}): InstinctDrillCardResult {
  const { card, evalResult, userCall, decisionTimeSec } = params;
  const rec = evalResult.recommendedCall;
  const estMin = Math.max(0.5, round1(evalResult.estimatedSolveTimeSec / 60));

  if (userCall === 'timed_out') {
    return {
      questionId: card.id,
      subject: card.subject,
      marks: card.marks,
      questionType: card.questionType,
      userCall,
      recommendedCall: rec,
      decisionTimeSec: 25,
      estimatedSolveTimeSec: evalResult.estimatedSolveTimeSec,
      verdictLabel: 'Timed Out',
      minutesSaved: rec === 'solve_now' ? 0 : -0.4,
    };
  }

  if (userCall === rec) {
    const minutesSaved = rec === 'solve_now' ? 0 : estMin;
    return {
      questionId: card.id,
      subject: card.subject,
      marks: card.marks,
      questionType: card.questionType,
      userCall,
      recommendedCall: rec,
      decisionTimeSec,
      estimatedSolveTimeSec: evalResult.estimatedSolveTimeSec,
      verdictLabel: 'Spot-On Call',
      minutesSaved,
    };
  }

  // Over-committed: dove into Round 2 or Hard Skip during Round 1
  if (
    userCall === 'solve_now' ||
    (userCall === 'round_2' && rec === 'hard_skip')
  ) {
    const wasted =
      userCall === 'solve_now'
        ? -round1(Math.max(1, estMin - 1.5))
        : -round1(Math.max(0.5, estMin - 2.5));
    return {
      questionId: card.id,
      subject: card.subject,
      marks: card.marks,
      questionType: card.questionType,
      userCall,
      recommendedCall: rec,
      decisionTimeSec,
      estimatedSolveTimeSec: evalResult.estimatedSolveTimeSec,
      verdictLabel: 'Over-Committed Trap',
      minutesSaved: wasted,
    };
  }

  // Too cautious: skipped an easy Solve Now or hard-skipped a Round 2
  return {
    questionId: card.id,
    subject: card.subject,
    marks: card.marks,
    questionType: card.questionType,
    userCall,
    recommendedCall: rec,
    decisionTimeSec,
    estimatedSolveTimeSec: evalResult.estimatedSolveTimeSec,
    verdictLabel: 'Too Cautious',
    minutesSaved: 0,
  };
}

export function buildInstinctSessionSummary(params: {
  id: string;
  subject: string;
  source: 'gater_pyqs' | 'ai_iitm';
  cards: InstinctDrillCardResult[];
}): InstinctSessionRecord {
  const { id, subject, source, cards } = params;
  const totalCards = Math.max(1, cards.length);
  const correctCalls = cards.filter((c) => c.verdictLabel === 'Spot-On Call').length;
  const overCommitCount = cards.filter(
    (c) => c.verdictLabel === 'Over-Committed Trap'
  ).length;
  const tooCautiousCount = cards.filter(
    (c) => c.verdictLabel === 'Too Cautious'
  ).length;
  const timedOutCount = cards.filter((c) => c.verdictLabel === 'Timed Out').length;

  const trapCards = cards.filter((c) => c.recommendedCall !== 'solve_now');
  const avoidedTrapCount = trapCards.filter(
    (c) => c.userCall === 'round_2' || c.userCall === 'hard_skip'
  ).length;

  const trapAvoidancePct =
    trapCards.length > 0
      ? Math.round((avoidedTrapCount / trapCards.length) * 100)
      : Math.round(((cards.length - timedOutCount) / totalCards) * 100);

  const rawSaved = cards.reduce((sum, c) => sum + c.minutesSaved, 0);

  return {
    id,
    subject,
    source,
    totalCards: cards.length,
    correctCalls,
    instinctAccuracyPct: Math.round((correctCalls / totalCards) * 100),
    trapAvoidancePct,
    estimatedMinutesSaved: round1(rawSaved),
    overCommitCount,
    tooCautiousCount,
    timedOutCount,
    cards,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Samples balanced 1-mark and 2-mark real GateR PYQs cleanly for instant <1s drill launch.
 */
export function sampleInstinctPyqCards(params: {
  pyqs: GateRPyqItem[];
  subject: string;
  count: 5 | 10;
}): InstinctDrillCard[] {
  const { pyqs, subject, count } = params;
  const pool =
    subject === 'Mixed GATE CSE' || subject === 'ALL'
      ? pyqs
      : pyqs.filter((p) => p.subject.toLowerCase() === subject.toLowerCase());

  const src = pool.length >= count ? pool : pyqs;
  if (src.length === 0) return [];

  // Prefer crisp self-contained PYQs without large broken inline images when possible
  const cleanPool = src.filter(
    (p) => p.stemHtml && p.stemHtml.length >= 30 && p.stemHtml.length <= 2400
  );
  const candidates = [...(cleanPool.length >= count ? cleanPool : src)];

  // Deterministic/randomized shuffle mixing 1M & 2M questions cleanly
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  return candidates.slice(0, count).map((p) => ({
    id: p.id,
    title: p.title || `GATE ${p.year}`,
    subject: p.subject,
    year: p.year,
    marks: p.marks,
    questionType: p.type,
    questionContent: p.stemHtml,
    isHtml: true,
    options: p.optionsHtml,
    link: p.link,
  }));
}
