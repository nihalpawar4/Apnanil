import {
  KeyVerificationResult,
  Question,
  QuestionType,
  TestAttempt,
} from '@/types';
import { evaluateTestAttempt, isKeyPendingQuestion } from '@/lib/scoring';

export function normalizeVerifiedKey(
  questionType: QuestionType,
  rawAnswer: string | string[] | undefined,
  rawNatRange?: { min?: number; max?: number }
): {
  verifiedAnswer: string | string[];
  verifiedNatRange?: { min: number; max: number };
} {
  if (questionType === 'MSQ') {
    const rawList = Array.isArray(rawAnswer)
      ? rawAnswer.map((s) => String(s))
      : String(rawAnswer || '').split(/[\s,;]+/);
    const letters = Array.from(
      new Set(
        rawList
          .flatMap((token) =>
            Array.from(
              token.toUpperCase().matchAll(/\b([A-D])\b/g),
              (m) => m[1]
            )
          )
      )
    ).sort();
    return {
      verifiedAnswer: letters.length > 0 ? letters : ['A'],
    };
  }

  if (questionType === 'MCQ') {
    const rawStr = Array.isArray(rawAnswer)
      ? String(rawAnswer[0] || '')
      : String(rawAnswer || '');
    const clean = rawStr
      .replace(/^option\s+/i, '')
      .replace(/^\(([A-D])\)$/i, '$1')
      .trim();
    const match =
      clean.match(/^([A-D])(?:[.)\s]|$)/i) || clean.match(/\b([A-D])\b/i);
    return {
      verifiedAnswer: match ? match[1].toUpperCase() : clean.toUpperCase() || 'A',
    };
  }

  // NAT normalization
  const rawStr = Array.isArray(rawAnswer)
    ? String(rawAnswer[0] || '')
    : String(rawAnswer || '').trim();
  const numMatch = rawStr.match(/-?\d+(?:\.\d+)?/);
  const verifiedAnswer = numMatch ? numMatch[0] : rawStr || '0';
  const verifiedNatRange =
    rawNatRange &&
    typeof rawNatRange.min === 'number' &&
    typeof rawNatRange.max === 'number' &&
    !Number.isNaN(rawNatRange.min) &&
    !Number.isNaN(rawNatRange.max)
      ? {
          min: Math.min(rawNatRange.min, rawNatRange.max),
          max: Math.max(rawNatRange.min, rawNatRange.max),
        }
      : undefined;

  return {
    verifiedAnswer,
    verifiedNatRange,
  };
}

export function compareVerifiedAnswerWithOriginal(params: {
  questionType: QuestionType;
  originalAnswer: string | string[];
  originalNatRange?: { min: number; max: number };
  verifiedAnswer: string | string[];
  verifiedNatRange?: { min: number; max: number };
}): 'confirmed' | 'corrected' {
  const {
    questionType,
    originalAnswer,
    originalNatRange,
    verifiedAnswer,
    verifiedNatRange,
  } = params;

  const syntheticOrig: Pick<Question, 'correctAnswer'> = {
    correctAnswer: originalAnswer,
  };
  if (isKeyPendingQuestion(syntheticOrig as Question)) {
    return 'corrected';
  }

  if (questionType === 'MCQ') {
    const a = normalizeVerifiedKey('MCQ', originalAnswer).verifiedAnswer;
    const b = normalizeVerifiedKey('MCQ', verifiedAnswer).verifiedAnswer;
    return String(a).trim().toUpperCase() === String(b).trim().toUpperCase()
      ? 'confirmed'
      : 'corrected';
  }

  if (questionType === 'MSQ') {
    const a = normalizeVerifiedKey('MSQ', originalAnswer)
      .verifiedAnswer as string[];
    const b = normalizeVerifiedKey('MSQ', verifiedAnswer)
      .verifiedAnswer as string[];
    return a.join(',') === b.join(',') ? 'confirmed' : 'corrected';
  }

  // NAT comparison: range overlap or numeric tolerance
  const origStr = Array.isArray(originalAnswer)
    ? String(originalAnswer[0] || '')
    : String(originalAnswer || '');
  const verStr = Array.isArray(verifiedAnswer)
    ? String(verifiedAnswer[0] || '')
    : String(verifiedAnswer || '');

  const origNum = Number(origStr.trim());
  const verNum = Number(verStr.trim());

  if (!Number.isNaN(origNum) && !Number.isNaN(verNum)) {
    if (
      originalNatRange &&
      verNum >= originalNatRange.min &&
      verNum <= originalNatRange.max
    ) {
      return 'confirmed';
    }
    if (
      verifiedNatRange &&
      origNum >= verifiedNatRange.min &&
      origNum <= verifiedNatRange.max
    ) {
      return 'confirmed';
    }
    const tol = Math.max(0.05, Math.abs(origNum) * 0.01);
    return Math.abs(origNum - verNum) <= tol ? 'confirmed' : 'corrected';
  }

  return origStr.trim() === verStr.trim() ? 'confirmed' : 'corrected';
}

export function cacheVerificationOnAttempt(
  attempt: TestAttempt,
  questionId: string,
  verification: KeyVerificationResult
): TestAttempt {
  const nextQuestions = attempt.questions.map((q) => {
    if (q.id !== questionId) return q;
    return {
      ...q,
      deepVerified: verification.status === 'confirmed' ? true : q.deepVerified,
      keyVerification: verification,
    };
  });

  return {
    ...attempt,
    questions: nextQuestions,
    updatedAt: new Date().toISOString(),
  };
}

export function applyVerifiedKeyToAttempt(
  attempt: TestAttempt,
  questionId: string,
  verification: KeyVerificationResult
): TestAttempt {
  const nextQuestions = attempt.questions.map((q) => {
    if (q.id !== questionId) return q;
    return {
      ...q,
      correctAnswer: verification.verifiedAnswer,
      ...(q.type === 'NAT' && verification.verifiedNatRange
        ? { natRange: verification.verifiedNatRange }
        : {}),
      explanation: verification.verifiedExplanation
        ? `**[Deep-Mode Verified Derivation]**\n\n${verification.verifiedExplanation}`
        : q.explanation,
      deepVerified: true,
      keyVerification: {
        ...verification,
        keyApplied: true,
      },
    };
  });

  return evaluateTestAttempt({
    id: attempt.id,
    title: attempt.title,
    mode: attempt.mode,
    subject: attempt.subject,
    topic: attempt.topic,
    dayNumber: attempt.dayNumber,
    timeTakenSec: attempt.timeTakenSec,
    questions: nextQuestions,
    answers: attempt.answers,
    questionTimes: attempt.questionTimes,
    markedForReview: attempt.markedForReview,
    mistakeTags: attempt.mistakeTags,
    evaluationStatus: attempt.evaluationStatus,
    evaluatedCount: attempt.evaluatedCount,
    totalToEvaluate: attempt.totalToEvaluate,
    evaluatedQuestionIds: attempt.evaluatedQuestionIds,
    createdAt: attempt.createdAt,
  });
}
