import { TestAttempt } from '@/types';
import {
  hasAttemptedQuestion,
  isKeyPendingQuestion,
  isQuestionCorrect,
} from '@/lib/scoring';

export interface SubjectNegativeLeakage {
  subject: string;
  damage: number;
  wrongMcqCount: number;
}

export interface NegativeRiskAudit {
  actualScore: number;
  grossScore: number;
  negativeDamage: number;
  wrongMcq1Count: number;
  wrongMcq2Count: number;
  totalWrongMcqCount: number;
  riskyWrongMcqCount: number;
  riskyPenaltySaved: number;
  counterfactualScore: number;
  estimatedRankGainBand: { min: number; max: number };
  worstLeakageSubject: SubjectNegativeLeakage | null;
  subjectBreakdown: SubjectNegativeLeakage[];
  actionableRule: string;
  summaryText: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function estimateRankBandFromGain(gainMarks: number): { min: number; max: number } {
  if (gainMarks <= 0) return { min: 0, max: 0 };
  const min = Math.max(10, Math.round((gainMarks * 94) / 10) * 10);
  const max = Math.max(min + 30, Math.round((gainMarks * 131) / 10) * 10);
  return { min, max };
}

/**
 * Deterministic 0ms audit of positive marks vs negative-marking leakage across a test attempt.
 * MSQ and NAT always have 0 negative marking; only wrong 1M (-1/3) and 2M (-2/3) MCQs cause damage.
 */
export function computeNegativeRiskAudit(attempt: TestAttempt): NegativeRiskAudit {
  const markedSet = new Set(attempt.markedForReview || []);
  const questionTimes = attempt.questionTimes || {};

  let grossScore = 0;
  let negativeDamage = 0;
  let wrongMcq1Count = 0;
  let wrongMcq2Count = 0;
  let riskyWrongMcqCount = 0;
  let riskyPenaltySaved = 0;

  const subjectMap = new Map<
    string,
    { rawDamage: number; wrongMcqCount: number }
  >();

  for (const q of attempt.questions) {
    if (!q || isKeyPendingQuestion(q)) continue;
    const ans = attempt.answers?.[q.id];
    if (!hasAttemptedQuestion(ans)) continue;

    if (isQuestionCorrect(q, ans)) {
      grossScore += q.marks;
      continue;
    }

    if (q.type !== 'MCQ') {
      continue;
    }

    const exactPenalty = q.marks === 1 ? 1 / 3 : 2 / 3;
    negativeDamage += exactPenalty;
    if (q.marks === 1) wrongMcq1Count += 1;
    else wrongMcq2Count += 1;

    const sub = q.subject || attempt.subject || 'General';
    const cur = subjectMap.get(sub) || { rawDamage: 0, wrongMcqCount: 0 };
    cur.rawDamage += exactPenalty;
    cur.wrongMcqCount += 1;
    subjectMap.set(sub, cur);

    const hasRecordedTime = Object.prototype.hasOwnProperty.call(
      questionTimes,
      q.id
    );
    const secSpent = hasRecordedTime ? Number(questionTimes[q.id]) : NaN;
    const isFastWrong =
      hasRecordedTime && !Number.isNaN(secSpent) && secSpent < 25;
    const isMarkedWrong = markedSet.has(q.id);

    if (isFastWrong || isMarkedWrong) {
      riskyWrongMcqCount += 1;
      riskyPenaltySaved += exactPenalty;
    }
  }

  const grossRounded = round2(grossScore);
  const damageRounded = round2(negativeDamage);
  const actualRounded = round2(grossScore - negativeDamage);
  const totalWrongMcqCount = wrongMcq1Count + wrongMcq2Count;
  const riskySavedRounded = round2(riskyPenaltySaved);

  const subjectBreakdown: SubjectNegativeLeakage[] = Array.from(
    subjectMap.entries()
  )
    .map(([subject, st]) => ({
      subject,
      damage: round2(st.rawDamage),
      wrongMcqCount: st.wrongMcqCount,
    }))
    .sort((a, b) => b.damage - a.damage || b.wrongMcqCount - a.wrongMcqCount);

  const worstLeakageSubject = subjectBreakdown[0] || null;

  const gainForCounterfactual =
    riskyWrongMcqCount > 0 ? riskySavedRounded : damageRounded;
  const counterfactualScore = round2(actualRounded + gainForCounterfactual);
  const estimatedRankGainBand = estimateRankBandFromGain(gainForCounterfactual);

  let summaryText = '';
  let actionableRule = '';

  if (damageRounded === 0) {
    summaryText = `Actual: ${actualRounded.toFixed(2)} — Gross Knowledge Score ${grossRounded.toFixed(
      2
    )} with zero negative-marking penalty.`;
    actionableRule =
      'Zero negative-marking damage — keep holding your skip discipline on doubtful MCQs.';
  } else {
    const breakdownParts: string[] = [];
    if (wrongMcq1Count > 0) breakdownParts.push(`${wrongMcq1Count} one-mark`);
    if (wrongMcq2Count > 0) breakdownParts.push(`${wrongMcq2Count} two-mark`);
    const mcqDetail = breakdownParts.join(', ');

    if (riskyWrongMcqCount > 0) {
      summaryText = `Actual: ${actualRounded.toFixed(2)} · Lost ${damageRounded.toFixed(
        2
      )} marks to ${totalWrongMcqCount} wrong MCQs (${mcqDetail}). Skipping just your ${riskyWrongMcqCount} risky guess${
        riskyWrongMcqCount === 1 ? '' : 'es'
      } lifts you to ${counterfactualScore.toFixed(2)} (+${riskySavedRounded.toFixed(
        2
      )} marks — roughly ${estimatedRankGainBand.min}–${estimatedRankGainBand.max} ranks higher in GATE CSE).`;
    } else {
      summaryText = `Actual: ${actualRounded.toFixed(2)} · Lost ${damageRounded.toFixed(
        2
      )} marks to ${totalWrongMcqCount} wrong MCQs (${mcqDetail}). Eliminating those wrong MCQ attempts lifts you to ${grossRounded.toFixed(
        2
      )} (+${damageRounded.toFixed(2)} marks — roughly ${estimatedRankGainBand.min}–${estimatedRankGainBand.max} ranks higher in GATE CSE).`;
    }

    actionableRule = worstLeakageSubject
      ? `Rule: Highest negative leakage in ${worstLeakageSubject.subject} (-${worstLeakageSubject.damage.toFixed(
          2
        )} marks across ${worstLeakageSubject.wrongMcqCount} wrong MCQ${
          worstLeakageSubject.wrongMcqCount === 1 ? '' : 's'
        }) — skip unsure MCQs unless 2+ options are eliminated.`
      : 'Rule: Skip any MCQ you cannot narrow to 2 confident choices within 35s.';
  }

  return {
    actualScore: actualRounded,
    grossScore: grossRounded,
    negativeDamage: damageRounded,
    wrongMcq1Count,
    wrongMcq2Count,
    totalWrongMcqCount,
    riskyWrongMcqCount,
    riskyPenaltySaved: riskySavedRounded,
    counterfactualScore,
    estimatedRankGainBand,
    worstLeakageSubject,
    subjectBreakdown,
    actionableRule,
    summaryText,
  };
}
