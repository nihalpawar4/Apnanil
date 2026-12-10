import {
  CompletedPyqRecord,
  Question,
  QuestionType,
  SavedNote,
  TestAttempt,
  TestConfig,
  TrapCureSummaryItem,
  TrapRecord,
  TrapTargetSpec,
} from '@/types';
import {
  hasAttemptedQuestion,
  isKeyPendingQuestion,
  isQuestionCorrect,
} from '@/lib/scoring';

/**
 * Returns local calendar date in IST (Asia/Kolkata, YYYY-MM-DD) for strict
 * 2-separate-calendar-days trap cure validation.
 */
export function getTodayIstDate(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    // UTC+5:30 deterministic fallback
    const istMs = date.getTime() + 330 * 60 * 1000;
    return new Date(istMs).toISOString().slice(0, 10);
  }
}

export function normalizeTrapSummaryText(raw: string, fallbackTopic: string): string {
  const clean = String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length >= 8) return clean.slice(0, 180);
  return `Avoid boundary / assumption trap in ${fallbackTopic || 'GATE CSE'}.`;
}

export function cleanTrapSourceExcerpt(raw: string): string {
  return String(raw || '')
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner: string) => ` [code: ${inner.replace(/<[^>]+>/g, ' ')}] `)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 420);
}

/**
 * Strict 2-Separate-Calendar-Days Cure Rule:
 * - Passed: appends todayIst ONLY if not already present; moves to status="cured"
 *   ONLY when passedDates contains >= 2 distinct calendar days. Passing twice on the
 *   same afternoon stays status="active" at 1/2 days.
 * - Failed: resets passedDates = [] and keeps status="active" so false confidence
 *   is eliminated.
 */
export function applyTrapOutcome(
  trap: TrapRecord,
  passed: boolean,
  todayIst: string = getTodayIstDate()
): { updated: TrapRecord; outcome: TrapCureSummaryItem['outcome'] } {
  const nowIso = new Date().toISOString();
  const prevDates = Array.from(
    new Set((trap.passedDates || []).map((d) => String(d).trim()).filter(Boolean))
  ).sort();

  if (!passed) {
    return {
      updated: {
        ...trap,
        status: 'active',
        passCount: 0,
        passedDates: [],
        lastTestedAt: nowIso,
        updatedAt: nowIso,
      },
      outcome: 'reset_failed',
    };
  }

  if (trap.status === 'cured' && prevDates.length >= 2) {
    return {
      updated: {
        ...trap,
        passCount: prevDates.length,
        passedDates: prevDates,
        lastTestedAt: nowIso,
        updatedAt: nowIso,
      },
      outcome: 'already_cured',
    };
  }

  const alreadyRecordedToday = prevDates.includes(todayIst);
  const nextDates = alreadyRecordedToday ? prevDates : [...prevDates, todayIst];
  const isNowCured = nextDates.length >= 2;

  const outcome: TrapCureSummaryItem['outcome'] = isNowCured
    ? 'cured_now'
    : alreadyRecordedToday
      ? 'still_same_day'
      : 'progress_day1';

  return {
    updated: {
      ...trap,
      status: isNowCured ? 'cured' : 'active',
      passCount: nextDates.length,
      passedDates: nextDates,
      lastTestedAt: nowIso,
      updatedAt: nowIso,
    },
    outcome,
  };
}

export function buildTrapFromTestQuestion(q: Question, testCreatedAt?: string): TrapRecord {
  const nowIso = testCreatedAt || new Date().toISOString();
  const safeKey = String(q.id || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 64);
  return {
    id: `trap_test_${safeKey || Date.now()}`,
    subject: q.subject || 'Operating Systems',
    topic: q.topic || q.subject || 'GATE Core',
    trapSummary: normalizeTrapSummaryText(
      q.gateTrap || q.explanation || q.question,
      q.topic || q.subject
    ),
    sourceQuestionText: cleanTrapSourceExcerpt(q.question),
    sourceKind: 'test',
    sourceRefId: q.id,
    status: 'active',
    passCount: 0,
    passedDates: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function buildTrapFromPyqRecord(
  rec: CompletedPyqRecord,
  questionText?: string
): TrapRecord {
  const nowIso = rec.completedAt || new Date().toISOString();
  const safeKey = String(rec.pyqId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 64);
  return {
    id: `trap_pyq_${safeKey}`,
    subject: rec.subject || 'GATE CSE',
    topic: `GATE ${rec.year || 'PYQ'} (${rec.questionType})`,
    trapSummary: normalizeTrapSummaryText(
      questionText
        ? `Missed GATE ${rec.year} ${rec.subject}: ${cleanTrapSourceExcerpt(questionText)}`
        : `Missed GATE ${rec.year} ${rec.subject} (${rec.questionType})`,
      rec.subject
    ),
    sourceQuestionText: cleanTrapSourceExcerpt(
      questionText || `GATE ${rec.year} ${rec.subject} ${rec.questionType} PYQ (${rec.pyqId})`
    ),
    sourceKind: 'pyq',
    sourceRefId: rec.pyqId,
    status: 'active',
    passCount: 0,
    passedDates: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function buildTrapFromNote(note: SavedNote): TrapRecord {
  const nowIso = note.updatedAt || note.createdAt || new Date().toISOString();
  const safeKey = String(note.id || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 64);
  return {
    id: `trap_note_${safeKey}`,
    subject: note.subject || 'GATE CSE',
    topic: note.topic || note.title || 'Saved Trap',
    trapSummary: normalizeTrapSummaryText(
      `${note.title ? `${note.title}: ` : ''}${note.content}`,
      note.topic || note.subject
    ),
    sourceQuestionText: cleanTrapSourceExcerpt(note.content || note.title),
    sourceKind: 'vault_note',
    sourceRefId: note.id,
    status: 'active',
    passCount: 0,
    passedDates: [],
    createdAt: note.createdAt || nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Computes updates for all existing active/cured traps tested in a Cure My Traps
 * attempt, plus newly missed test questions (excluding questions that already carry
 * sourceTrapId, which update their existing trap instead of duplicating).
 */
export function evaluateTrapsFromAttempt(params: {
  attempt: TestAttempt;
  existingTraps: TrapRecord[];
  todayIst?: string;
}): {
  updatedTrapsToSave: TrapRecord[];
  cureSummary: TrapCureSummaryItem[];
} {
  const { attempt, existingTraps, todayIst = getTodayIstDate() } = params;
  const trapMap = new Map<string, TrapRecord>();
  existingTraps.forEach((t) => trapMap.set(t.id, t));

  const updatedMap = new Map<string, TrapRecord>();
  const summary: TrapCureSummaryItem[] = [];

  for (const q of attempt.questions) {
    if (!q || isKeyPendingQuestion(q)) continue;
    const userAns = attempt.answers?.[q.id];
    const attempted = hasAttemptedQuestion(userAns);

    if (q.sourceTrapId) {
      if (!attempted) continue;
      const target = trapMap.get(q.sourceTrapId);
      if (!target) continue;
      const passed = isQuestionCorrect(q, userAns);
      const { updated, outcome } = applyTrapOutcome(target, passed, todayIst);
      trapMap.set(updated.id, updated);
      updatedMap.set(updated.id, updated);
      summary.push({
        trapId: updated.id,
        subject: updated.subject,
        topic: updated.topic,
        outcome,
        daysCompleted: updated.passedDates.length,
      });
      continue;
    }

    if (attempted && !isQuestionCorrect(q, userAns)) {
      const candidate = buildTrapFromTestQuestion(q, attempt.createdAt);
      if (!trapMap.has(candidate.id)) {
        trapMap.set(candidate.id, candidate);
        updatedMap.set(candidate.id, candidate);
      }
    }
  }

  return {
    updatedTrapsToSave: Array.from(updatedMap.values()),
    cureSummary: summary,
  };
}

export function formatTrapSummaryHeadline(summary: TrapCureSummaryItem[]): string {
  if (!summary || summary.length === 0) return '';
  const curedNow = summary.filter((s) => s.outcome === 'cured_now').length;
  const day1 = summary.filter(
    (s) => s.outcome === 'progress_day1' || s.outcome === 'still_same_day'
  ).length;
  const reset = summary.filter((s) => s.outcome === 'reset_failed').length;

  const parts: string[] = [];
  if (day1 > 0) parts.push(`${day1} trap${day1 === 1 ? '' : 's'} reached 1/2 days`);
  if (curedNow > 0)
    parts.push(
      `${curedNow} trap${curedNow === 1 ? '' : 's'} permanently CURED ✓`
    );
  if (reset > 0)
    parts.push(`${reset} trap${reset === 1 ? '' : 's'} reset to 0/2 (missed)`);

  return parts.join(' · ') || 'Traps evaluated';
}

export function buildCureTrapsTestConfig(params: {
  activeTraps: TrapRecord[];
  requestedCount: 5 | 10;
  questionMix?: QuestionType[];
  untimed?: boolean;
}): TestConfig {
  const { activeTraps, requestedCount, questionMix, untimed = false } = params;
  const prioritized = [...activeTraps].sort((a, b) => {
    if (a.passedDates.length !== b.passedDates.length) {
      return a.passedDates.length - b.passedDates.length;
    }
    return Date.parse(a.lastTestedAt || '1970-01-01') - Date.parse(b.lastTestedAt || '1970-01-01');
  });

  const targets: TrapTargetSpec[] = prioritized.map((t) => ({
    trapId: t.id,
    subject: t.subject,
    topic: t.topic,
    trapSummary: t.trapSummary,
    sourceQuestionText: t.sourceQuestionText,
  }));

  const count = targets.length > 0 ? requestedCount : 5;
  return {
    mode: 'Cure My Traps',
    eliteMode: 'cure_traps',
    title: `Cure My Traps (${count}Q)`,
    subject: targets.length === 1 ? targets[0].subject : 'Active Trap Retest',
    topic: '2-Day Separate Cure Retest (Fresh Mutations)',
    difficulty: 'Hard / Tricky',
    trapTargets: targets,
    questionCount: count,
    questionMix: questionMix?.length ? questionMix : ['MCQ', 'MSQ', 'NAT'],
    durationMinutes: Math.max(5, count * 3),
    untimed,
  };
}
