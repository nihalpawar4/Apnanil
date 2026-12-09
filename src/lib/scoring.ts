import { MistakeCategory, Question, TestAttempt } from '@/types';

const LETTER_IDS = ['A', 'B', 'C', 'D'] as const;

export function optionIndexToLetter(index: number): string {
  return LETTER_IDS[index] || String.fromCharCode(65 + index);
}

export function normalizeAnswerText(ans: string | string[] | undefined): string {
  if (ans === undefined) return 'Unattempted';
  if (Array.isArray(ans)) {
    return ans.length > 0 ? ans.join(', ') : 'Unattempted';
  }
  return ans.trim() ? ans : 'Unattempted';
}

export function hasAttemptedQuestion(userAnswer: string | string[] | undefined): boolean {
  if (userAnswer === undefined) return false;
  if (Array.isArray(userAnswer)) return userAnswer.length > 0;
  return userAnswer.trim().length > 0;
}

export function isKeyPendingQuestion(question: Question): boolean {
  const key = Array.isArray(question.correctAnswer)
    ? question.correctAnswer[0] || ''
    : String(question.correctAnswer || '');
  return !key.trim() || key.startsWith('Verify on');
}

export function isQuestionCorrect(
  question: Question,
  userAnswer: string | string[] | undefined
): boolean {
  if (userAnswer === undefined) return false;
  if (isKeyPendingQuestion(question)) return false;

  if (question.type === 'MCQ') {
    return (
      typeof userAnswer === 'string' &&
      userAnswer.trim().toUpperCase() ===
        String(question.correctAnswer).trim().toUpperCase()
    );
  }

  if (question.type === 'MSQ') {
    const expectedList = Array.isArray(question.correctAnswer)
      ? question.correctAnswer.map((s) => s.trim().toUpperCase())
      : [String(question.correctAnswer).trim().toUpperCase()];
    if (!Array.isArray(userAnswer) || userAnswer.length === 0) return false;
    const sortedUser = [...userAnswer].map((s) => s.trim().toUpperCase()).sort().join(',');
    const sortedExpected = [...expectedList].sort().join(',');
    return sortedUser === sortedExpected;
  }

  // NAT evaluation with explicit range or ±1% tolerance
  if (typeof userAnswer !== 'string' || userAnswer.trim() === '') return false;
  const numericUser = Number(userAnswer.trim());
  if (Number.isNaN(numericUser)) return false;

  if (question.natRange) {
    return (
      numericUser >= question.natRange.min &&
      numericUser <= question.natRange.max
    );
  }

  const expected = Number(question.correctAnswer);
  if (Number.isNaN(expected)) {
    return userAnswer.trim() === String(question.correctAnswer).trim();
  }
  const tolerance = Math.max(0.05, Math.abs(expected) * 0.01);
  return Math.abs(numericUser - expected) <= tolerance;
}

export function getNegativeMarkForQuestion(q: Question): number {
  if (q.type !== 'MCQ') return 0;
  return q.marks === 1 ? 0.33 : 0.66;
}

export function evaluateTestAttempt(params: {
  id: string;
  title: string;
  mode: TestAttempt['mode'];
  subject: string;
  topic?: string;
  dayNumber: number;
  timeTakenSec: number;
  questions: Question[];
  answers: Record<string, string | string[]>;
  questionTimes: Record<string, number>;
  markedForReview: string[];
  mistakeTags?: Record<string, MistakeCategory>;
  evaluationStatus?: 'evaluating' | 'completed';
  evaluatedCount?: number;
  totalToEvaluate?: number;
  evaluatedQuestionIds?: string[];
  createdAt?: string;
}): TestAttempt {
  let score = 0;
  let maxScore = 0;
  let correctCount = 0;
  let attemptedCount = 0;
  let resolvedAttemptedCount = 0;

  for (const q of params.questions) {
    maxScore += q.marks;
    const ans = params.answers[q.id];
    if (!hasAttemptedQuestion(ans)) continue;

    attemptedCount++;
    if (isKeyPendingQuestion(q)) {
      // Do not penalize questions awaiting background answer verification
      continue;
    }

    resolvedAttemptedCount++;
    if (isQuestionCorrect(q, ans)) {
      correctCount++;
      score += q.marks;
    } else if (q.type === 'MCQ') {
      const exactPenalty = q.marks === 1 ? 1 / 3 : 2 / 3;
      score -= exactPenalty;
    }
  }

  const roundedScore = Math.round(score * 100) / 100;
  const accuracy =
    resolvedAttemptedCount > 0
      ? Math.round((correctCount / resolvedAttemptedCount) * 100)
      : 0;

  return {
    id: params.id,
    title: params.title,
    mode: params.mode,
    subject: params.subject,
    topic: params.topic,
    status: 'completed',
    score: roundedScore,
    maxScore: Math.max(1, maxScore),
    accuracy,
    correctCount,
    attemptedCount,
    totalQuestions: params.questions.length,
    timeTakenSec: params.timeTakenSec,
    dayNumber: params.dayNumber,
    questions: params.questions,
    answers: params.answers,
    questionTimes: params.questionTimes,
    markedForReview: params.markedForReview,
    mistakeTags: params.mistakeTags || {},
    evaluationStatus: params.evaluationStatus || 'completed',
    evaluatedCount: params.evaluatedCount ?? params.questions.length,
    totalToEvaluate: params.totalToEvaluate ?? params.questions.length,
    evaluatedQuestionIds: params.evaluatedQuestionIds,
    createdAt: params.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function predictGateAirBand(accuracy: number, scoreRatio: number): string {
  const composite = accuracy * 0.4 + Math.max(0, scoreRatio) * 100 * 0.6;
  if (composite >= 88) return 'AIR 1 – 15';
  if (composite >= 76) return 'AIR 16 – 100';
  if (composite >= 62) return 'AIR 101 – 450';
  if (composite >= 48) return 'AIR 451 – 1500';
  return 'AIR 1500+ (Sprint Focus)';
}

export function formatTimerMMSS(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface NatSlipDiagnosis {
  status: 'exact' | 'slip' | 'wrong' | 'unattempted';
  title: string;
  detail: string;
}

/**
 * Instant 0ms client-side NAT slip diagnostic checking exact answer AND precomputed commonWrongTraps.
 */
export function diagnoseNatAnswer(
  question: Question,
  userAnswer: string | string[] | undefined
): NatSlipDiagnosis {
  if (!hasAttemptedQuestion(userAnswer)) {
    return {
      status: 'unattempted',
      title: 'Unattempted',
      detail: 'No numerical value submitted.',
    };
  }

  if (isQuestionCorrect(question, userAnswer)) {
    return {
      status: 'exact',
      title: 'Exact Precision Match',
      detail: 'Your units, scaling, and numerical precision match the key.',
    };
  }

  const rawStr = Array.isArray(userAnswer) ? userAnswer[0] || '' : userAnswer || '';
  const numVal = Number(rawStr.trim());
  if (!Number.isNaN(numVal) && Array.isArray(question.commonWrongTraps)) {
    for (const trap of question.commonWrongTraps) {
      const tol = Math.max(0.001, Number(trap.tolerance) || 0.05);
      if (Math.abs(numVal - trap.wrongValue) <= tol) {
        return {
          status: 'slip',
          title: 'Unit / Rounding Slip — Not a Concept Error',
          detail: trap.diagnosis,
        };
      }
    }
  }

  return {
    status: 'wrong',
    title: 'Concept / Calculation Error',
    detail:
      question.explanation ||
      'Review unit conversion steps, formula assumptions, and base-2 vs base-10 scaling.',
  };
}

function normalizeCheckStr(val: string): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/['"`]/g, '');
}

/**
 * Instant 0ms checkpoint verifier for Mode 5 (Step-Lock Dry-Run).
 */
export function checkStepLockCheckpoint(
  expectedAnswer: string,
  userInput: string,
  acceptAlternatives?: string[]
): boolean {
  const userTrim = userInput.trim();
  if (!userTrim) return false;
  const userNorm = normalizeCheckStr(userTrim);
  const candidates = [expectedAnswer, ...(acceptAlternatives || [])].filter(Boolean);

  for (const cand of candidates) {
    if (normalizeCheckStr(cand) === userNorm) return true;
    const uNum = Number(userTrim);
    const cNum = Number(cand.trim());
    if (!Number.isNaN(uNum) && !Number.isNaN(cNum)) {
      const tol = Math.max(0.01, Math.abs(cNum) * 0.01);
      if (Math.abs(uNum - cNum) <= tol) return true;
    }
  }
  return false;
}

/**
 * Lightweight exact/expression matcher for typed Counterexamples in Mode 2.
 */
export function evaluateCounterexampleInput(
  question: Question,
  typedInput: string
): { matched: boolean; needsAiCheck: boolean } {
  const norm = normalizeCheckStr(typedInput);
  if (!norm) return { matched: false, needsAiCheck: false };

  const accepted = [
    ...(question.acceptedCounterexamples || []),
    ...(Array.isArray(question.correctAnswer)
      ? question.correctAnswer
      : [question.correctAnswer]),
  ].filter(Boolean);

  for (const cand of accepted) {
    const cNorm = normalizeCheckStr(cand);
    if (!cNorm) continue;
    if (norm === cNorm) return { matched: true, needsAiCheck: false };
    // Allow matching "0" against "n=0" / "x=0"
    const strippedC = cNorm.replace(/^[a-z]=/, '');
    const strippedU = norm.replace(/^[a-z]=/, '');
    if (strippedC && strippedU && strippedC === strippedU) {
      return { matched: true, needsAiCheck: false };
    }
  }

  return { matched: false, needsAiCheck: true };
}
