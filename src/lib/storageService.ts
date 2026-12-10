import {
  AiMemoryDocument,
  AISkill,
  BackgroundJob,
  ChatMessage,
  ChatThread,
  CompletedPyqRecord,
  DistractorAnatomyResult,
  InstinctEvaluation,
  InstinctSessionRecord,
  MasteryStage,
  MutatedPyqResult,
  PyqSolution,
  Question,
  SavedNote,
  ScheduledTask,
  SkillColorTone,
  TestAttempt,
  TrapRecord,
  UserProfile,
} from '@/types';
import { invalidateServerMemoryCacheClient } from './aiMemoryClient';
import { DEFAULT_SKILLS } from '@/data/defaultSkills';
import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import {
  dbDeleteDoc,
  dbGetDoc,
  dbListCollection,
  dbSetDoc,
} from './dbClient';
import { normalizeQuestionStem } from './questionDedupe';
import {
  buildTrapFromNote,
  buildTrapFromPyqRecord,
  buildTrapFromTestQuestion,
} from './trapTracker';
import { isKeyPendingQuestion, hasAttemptedQuestion, isQuestionCorrect } from './scoring';

const KEYS = {
  PROFILE: 'apnanil_v2_profile',
  SYLLABUS: 'apnanil_v2_syllabus',
  CHATS: 'apnanil_v2_chats',
  MESSAGES_PREFIX: 'apnanil_v2_msgs_',
  TESTS: 'apnanil_v2_tests',
  QBANK: 'apnanil_v2_qbank',
  NOTES: 'apnanil_v2_notes',
  SKILLS: 'apnanil_v2_skills',
  PYQ_SOLUTIONS: 'apnanil_v2_pyq_solutions',
  PYQ_MUTATIONS: 'apnanil_v2_pyq_mutations',
  COMPLETED_PYQS: 'apnanil_v2_completed_pyqs',
  DISTRACTOR_CACHE: 'apnanil_v2_distractor_cache',
  TRAPS: 'apnanil_v2_traps',
  INSTINCT_CACHE: 'apnanil_v2_instinct_cache',
  INSTINCT_SESSIONS: 'apnanil_v2_instinct_sessions',
  JOBS: 'apnanil_v2_jobs',
  AI_MEMORY: 'apnanil_v2_ai_memory',
  SCHEDULED_TASKS: 'apnanil_v2_scheduled_tasks',
};

export const SCHEDULED_TASKS_UPDATED_EVENT = 'apnanil:scheduled-tasks-updated';
export const NOTES_UPDATED_EVENT = 'apnanil:notes-updated';

export interface FirestoreSyncIssue {
  code: string;
  message: string;
  context: string;
}

type SyncIssueListener = (issue: FirestoreSyncIssue | null) => void;
const issueListeners = new Set<SyncIssueListener>();

export function subscribeFirestoreIssues(cb: SyncIssueListener): () => void {
  issueListeners.add(cb);
  return () => {
    issueListeners.delete(cb);
  };
}

export function clearFirestoreIssue(): void {
  issueListeners.forEach((cb) => cb(null));
}

function reportFirestoreError(err: unknown, context: string): void {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: string }).code)
      : 'sync_error';
  const rawMsg =
    err instanceof Error ? err.message : 'Cloud sync request failed.';

  const friendly = `Cloud sync offline (${context}): ${rawMsg}. Using local device cache cleanly.`;
  console.error(`[CloudSync:${code}] ${context}:`, err);
  issueListeners.forEach((cb) => cb({ code, message: friendly, context }));
}

export function getTodayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createZeroProfile(overrides?: Partial<UserProfile>): UserProfile {
  const today = getTodayIsoDate();
  return {
    displayName: 'GATE Aspirant',
    email: '',
    sprintStartDate: today,
    sprintDay: 1,
    streakCount: 0,
    dailyGoalHours: 4,
    targetRank: 'AIR 1–10 (90+ / 100)',
    language: 'English',
    weakSubjects: [],
    responseMode: 'AIR 10 Professor',
    diagramMode: 'Visual Diagrams ON',
    reasoningLevel: 'low',
    focusSubject: 'Choose Focus',
    lastActiveDate: '',
    activityDates: [],
    solvedPyqIds: [],
    ...overrides,
  };
}

export const DEFAULT_PROFILE: UserProfile = createZeroProfile();

export function computeSprintDay(startDateStr: string): number {
  const ms = Date.parse(startDateStr);
  if (Number.isNaN(ms)) return 1;
  return Math.max(1, Math.min(50, Math.floor((Date.now() - ms) / 86400000) + 1));
}

/**
 * Computes consecutive daily study streak strictly from real activity YYYY-MM-DD dates.
 * Returns 0 when activityDates is empty or neither today nor yesterday has activity.
 */
export function computeConsecutiveStreak(activityDates?: string[]): number {
  if (!Array.isArray(activityDates) || activityDates.length === 0) return 0;
  const unique = Array.from(new Set(activityDates.filter(Boolean))).sort().reverse();
  if (unique.length === 0) return 0;

  const today = getTodayIsoDate();
  const yesterdayDate = new Date(Date.now() - 86400000);
  const yesterday = `${yesterdayDate.getFullYear()}-${String(
    yesterdayDate.getMonth() + 1
  ).padStart(2, '0')}-${String(yesterdayDate.getDate()).padStart(2, '0')}`;

  if (unique[0] !== today && unique[0] !== yesterday) {
    return 0;
  }

  let streak = 1;
  let curMs = Date.parse(`${unique[0]}T00:00:00`);
  for (let i = 1; i < unique.length; i++) {
    const nextMs = Date.parse(`${unique[i]}T00:00:00`);
    const diffDays = Math.round((curMs - nextMs) / 86400000);
    if (diffDays === 1) {
      streak++;
      curMs = nextMs;
    } else if (diffDays > 1) {
      break;
    }
  }
  return streak;
}

/**
 * Computes real Mon-Sun accuracy timeline solely from completed tests in the current week.
 */
export function computeWeeklyAccuracy(
  tests: TestAttempt[]
): Array<{ day: string; accuracy: number }> {
  const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const buckets: number[][] = [[], [], [], [], [], [], []];

  const completed = tests.filter((t) => t.status === 'completed');
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 86400000;

  for (const t of completed) {
    const ts = Date.parse(t.createdAt || '');
    if (Number.isNaN(ts) || ts < sevenDaysAgo) continue;
    const jsDay = new Date(ts).getDay(); // 0=Sun..6=Sat
    const monIdx = jsDay === 0 ? 6 : jsDay - 1;
    buckets[monIdx].push(Number(t.accuracy) || 0);
  }

  return labels.map((day, idx) => {
    const vals = buckets[idx];
    const avg =
      vals.length > 0
        ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)
        : 0;
    return { day, accuracy: avg };
  });
}

function safeReadLocal<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteLocal(key: string, val: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore quota limits
  }
}

function toIsoString(val: unknown): string {
  if (typeof val === 'string' && val) return val;
  if (typeof val === 'object' && val !== null) {
    const rec = val as { _seconds?: number; seconds?: number };
    const sec =
      typeof rec._seconds === 'number'
        ? rec._seconds
        : typeof rec.seconds === 'number'
          ? rec.seconds
          : null;
    if (sec !== null) return new Date(sec * 1000).toISOString();
  }
  return new Date().toISOString();
}

function sortByDateDesc<T extends { createdAt?: string; updatedAt?: string }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    const da = Date.parse(b.updatedAt || b.createdAt || '') || 0;
    const db = Date.parse(a.updatedAt || a.createdAt || '') || 0;
    return da - db;
  });
}

function sortByDateAsc<T extends { createdAt?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const da = Date.parse(a.createdAt || '') || 0;
    const db = Date.parse(b.createdAt || '') || 0;
    return da - db;
  });
}

export function buildDefaultSyllabusMap(): Record<
  string,
  Record<string, MasteryStage>
> {
  const map: Record<string, Record<string, MasteryStage>> = {};
  for (const sub of GATE_CSE_2027_SUBJECTS) {
    const topics: Record<string, MasteryStage> = {};
    sub.topics.forEach((t) => {
      topics[t] = 'Not Started';
    });
    map[sub.id] = topics;
  }
  return map;
}

/* -------------------------------------------------------------------------- */
/* 1. Profile & Real Activity Tracking                                        */
/* -------------------------------------------------------------------------- */
export async function loadProfile(uid?: string): Promise<UserProfile> {
  const zero = createZeroProfile();
  const local = safeReadLocal<UserProfile>(KEYS.PROFILE, zero);
  const localDates = Array.isArray(local.activityDates) ? local.activityDates : [];
  const hydratedLocal: UserProfile = {
    ...zero,
    ...local,
    sprintDay: computeSprintDay(local.sprintStartDate || zero.sprintStartDate),
    streakCount:
      localDates.length > 0 ? computeConsecutiveStreak(localDates) : 0,
    activityDates: localDates,
    solvedPyqIds: Array.isArray(local.solvedPyqIds) ? local.solvedPyqIds : [],
  };

  if (!uid || !uid.trim()) return hydratedLocal;

  try {
    const res = await dbGetDoc<Record<string, unknown>>(
      `users/${uid}/profile/main`
    );
    if (res === null) {
      clearFirestoreIssue();
      return hydratedLocal;
    }
    if (res.exists && res.data) {
      const d = res.data;
      const start = String(d.startDate || d.sprintStartDate || zero.sprintStartDate);
      const activityDates = Array.isArray(d.activityDates)
        ? (d.activityDates as string[])
        : [];
      const solvedPyqIds = Array.isArray(d.solvedPyqIds)
        ? (d.solvedPyqIds as string[])
        : [];
      const merged: UserProfile = {
        ...zero,
        displayName: String(d.displayName || zero.displayName),
        email: String(d.email || ''),
        sprintStartDate: start,
        sprintDay: computeSprintDay(start),
        streakCount:
          activityDates.length > 0
            ? computeConsecutiveStreak(activityDates)
            : typeof d.streakCount === 'number' && d.lastActiveDate
              ? d.streakCount
              : 0,
        dailyGoalHours:
          typeof d.dailyGoal === 'number'
            ? d.dailyGoal
            : typeof d.dailyGoalHours === 'number'
              ? d.dailyGoalHours
              : 4,
        targetRank: String(d.targetRank || zero.targetRank),
        language: d.language === 'Hinglish' ? 'Hinglish' : 'English',
        weakSubjects: Array.isArray(d.weakSubjects)
          ? (d.weakSubjects as string[])
          : [],
        responseMode:
          d.responseMode === 'Sprint Fast' ? 'Sprint Fast' : 'AIR 10 Professor',
        diagramMode:
          d.diagramMode === 'Skip Diagrams'
            ? 'Skip Diagrams'
            : 'Visual Diagrams ON',
        reasoningLevel:
          d.reasoningLevel === 'high' || d.reasoningLevel === 'max'
            ? d.reasoningLevel
            : 'low',
        focusSubject: String(d.focusSubject || zero.focusSubject),
        lastActiveDate: String(d.lastActiveDate || ''),
        activityDates,
        solvedPyqIds,
        avatarUrl:
          typeof d.avatarUrl === 'string' && d.avatarUrl ? d.avatarUrl : undefined,
        userPhotoUrl:
          typeof d.userPhotoUrl === 'string' && d.userPhotoUrl
            ? d.userPhotoUrl
            : undefined,
      };
      safeWriteLocal(KEYS.PROFILE, merged);
      clearFirestoreIssue();
      return merged;
    } else {
      // Fresh new account in Firestore -> persist clean zeroed profile
      await saveProfile(zero, uid);
      return zero;
    }
  } catch (err) {
    reportFirestoreError(err, 'loadProfile');
  }
  return hydratedLocal;
}

export async function saveProfile(
  profile: UserProfile,
  uid?: string
): Promise<void> {
  const activityDates = Array.isArray(profile.activityDates)
    ? profile.activityDates
    : [];
  const streakCount =
    activityDates.length > 0
      ? computeConsecutiveStreak(activityDates)
      : Math.max(0, Math.round(profile.streakCount || 0));

  const synced: UserProfile = {
    ...profile,
    sprintDay: computeSprintDay(profile.sprintStartDate),
    streakCount,
    activityDates,
    solvedPyqIds: Array.isArray(profile.solvedPyqIds)
      ? profile.solvedPyqIds
      : [],
  };
  safeWriteLocal(KEYS.PROFILE, synced);
  if (!uid || !uid.trim()) return;

  try {
    await dbSetDoc(
      `users/${uid}/profile/main`,
      {
        displayName: synced.displayName.slice(0, 100),
        email: synced.email.slice(0, 254),
        startDate: synced.sprintStartDate.slice(0, 40),
        sprintDay: synced.sprintDay,
        streakCount: synced.streakCount,
        dailyGoal: synced.dailyGoalHours,
        targetRank: synced.targetRank.slice(0, 40),
        language: synced.language,
        weakSubjects: synced.weakSubjects.slice(0, 20),
        responseMode: synced.responseMode,
        diagramMode: synced.diagramMode,
        reasoningLevel: synced.reasoningLevel || 'low',
        focusSubject: synced.focusSubject.slice(0, 120),
        avatarUrl: synced.avatarUrl ? synced.avatarUrl.slice(0, 120000) : '',
        userPhotoUrl: synced.userPhotoUrl
          ? synced.userPhotoUrl.slice(0, 120000)
          : '',
        lastActiveDate: synced.lastActiveDate.slice(0, 40),
        activityDates: synced.activityDates?.slice(-180) || [],
        solvedPyqIds: synced.solvedPyqIds?.slice(-2000) || [],
      },
      true
    );
    clearFirestoreIssue();
  } catch (err) {
    reportFirestoreError(err, 'saveProfile');
  }
}

export async function recordUserActivity(
  currentProfile: UserProfile,
  uid?: string,
  solvedPyqId?: string
): Promise<UserProfile> {
  const today = getTodayIsoDate();
  const prevDates = Array.isArray(currentProfile.activityDates)
    ? currentProfile.activityDates
    : [];
  const nextDates = prevDates.includes(today)
    ? prevDates
    : [...prevDates, today];

  const prevSolved = Array.isArray(currentProfile.solvedPyqIds)
    ? currentProfile.solvedPyqIds
    : [];
  const nextSolved =
    solvedPyqId && !prevSolved.includes(solvedPyqId)
      ? [...prevSolved, solvedPyqId]
      : prevSolved;

  const updated: UserProfile = {
    ...currentProfile,
    lastActiveDate: today,
    activityDates: nextDates,
    solvedPyqIds: nextSolved,
    streakCount: computeConsecutiveStreak(nextDates),
  };
  await saveProfile(updated, uid);
  return updated;
}

/* -------------------------------------------------------------------------- */
/* 2. Syllabus 8-Stage Mastery                                                */
/* -------------------------------------------------------------------------- */
export async function loadSyllabusMastery(
  uid?: string
): Promise<Record<string, Record<string, MasteryStage>>> {
  const def = buildDefaultSyllabusMap();
  const local = safeReadLocal<Record<string, Record<string, MasteryStage>>>(
    KEYS.SYLLABUS,
    def
  );
  if (!uid || !uid.trim()) return local;

  try {
    const items = await dbListCollection<Record<string, unknown>>(
      `users/${uid}/syllabus`
    );
    if (items === null) return local;
    const merged = { ...def };
    items.forEach((data) => {
      if (data.subtopics && typeof data.subtopics === 'object') {
        merged[data.id] = {
          ...(merged[data.id] || {}),
          ...(data.subtopics as Record<string, MasteryStage>),
        };
      }
    });
    safeWriteLocal(KEYS.SYLLABUS, merged);
    return merged;
  } catch (err) {
    reportFirestoreError(err, 'loadSyllabusMastery');
  }
  return local;
}

export async function updateSubtopicStage(
  subjectId: string,
  subjectName: string,
  topic: string,
  stage: MasteryStage,
  currentMap: Record<string, Record<string, MasteryStage>>,
  uid?: string
): Promise<Record<string, Record<string, MasteryStage>>> {
  const next = {
    ...currentMap,
    [subjectId]: {
      ...(currentMap[subjectId] || {}),
      [topic]: stage,
    },
  };
  safeWriteLocal(KEYS.SYLLABUS, next);

  if (uid && uid.trim()) {
    try {
      await dbSetDoc(
        `users/${uid}/syllabus/${subjectId}`,
        {
          subjectId,
          subjectName,
          subtopics: next[subjectId],
        },
        true
      );
    } catch (err) {
      reportFirestoreError(err, 'updateSubtopicStage');
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* 3. Tests (Real User Tests Only — Zero Seeded Tests)                        */
/* -------------------------------------------------------------------------- */
export async function loadTests(uid?: string): Promise<TestAttempt[]> {
  const local = safeReadLocal<TestAttempt[]>(KEYS.TESTS, []);
  if (!uid || !uid.trim()) return local;

  try {
    const docs = await dbListCollection<TestAttempt>(`users/${uid}/tests`);
    if (docs === null) return local;
    const items = sortByDateDesc(
      docs.map((data) => ({
        ...data,
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      }))
    );
    safeWriteLocal(KEYS.TESTS, items);
    return items;
  } catch (err) {
    reportFirestoreError(err, 'loadTests');
  }
  return local;
}

export function subscribeTests(
  uid: string | undefined,
  onUpdate: (tests: TestAttempt[]) => void
): () => void {
  if (typeof window === 'undefined' || !uid || !uid.trim()) return () => {};

  let lastCheck = Date.now();
  const refreshIfStale = () => {
    if (document.visibilityState === 'hidden') return;
    if (Date.now() - lastCheck < 15000) return;
    lastCheck = Date.now();
    loadTests(uid)
      .then((items) => onUpdate(items))
      .catch(() => undefined);
  };

  window.addEventListener('focus', refreshIfStale);
  document.addEventListener('visibilitychange', refreshIfStale);
  return () => {
    window.removeEventListener('focus', refreshIfStale);
    document.removeEventListener('visibilitychange', refreshIfStale);
  };
}

export async function saveTestRecord(
  attempt: TestAttempt,
  uid?: string
): Promise<TestAttempt[]> {
  const current = safeReadLocal<TestAttempt[]>(KEYS.TESTS, []);
  const next = sortByDateDesc([
    attempt,
    ...current.filter((t) => t.id !== attempt.id),
  ]);
  safeWriteLocal(KEYS.TESTS, next);

  if (uid && uid.trim()) {
    try {
      await dbSetDoc(
        `users/${uid}/tests/${attempt.id}`,
        {
          title: attempt.title.slice(0, 200),
          mode: attempt.mode.slice(0, 50),
          subject: attempt.subject.slice(0, 100),
          topic: (attempt.topic || '').slice(0, 160),
          status: attempt.status,
          score: attempt.score,
          maxScore: attempt.maxScore,
          accuracy: attempt.accuracy,
          correctCount: attempt.correctCount,
          attemptedCount: attempt.attemptedCount,
          totalQuestions: attempt.totalQuestions,
          timeTakenSec: attempt.timeTakenSec,
          dayNumber: Math.round(attempt.dayNumber),
          questions: attempt.questions.slice(0, 65),
          answers: attempt.answers,
          questionTimes: attempt.questionTimes || {},
          markedForReview: attempt.markedForReview.slice(0, 65),
          mistakeTags: attempt.mistakeTags || {},
          currentIndex: attempt.currentIndex ?? 0,
          remainingSec: attempt.remainingSec,
          evaluationStatus: attempt.evaluationStatus || 'completed',
          evaluatedCount: attempt.evaluatedCount ?? attempt.questions.length,
          totalToEvaluate: attempt.totalToEvaluate ?? attempt.questions.length,
          evaluatedQuestionIds: (attempt.evaluatedQuestionIds || []).slice(0, 65),
          createdAt: toIsoString(attempt.createdAt),
        },
        true
      );
    } catch (err) {
      reportFirestoreError(err, 'saveTestRecord');
    }
    if (attempt.status !== 'in_progress') {
      void invalidateServerMemoryCacheClient();
    }
  }
  return next;
}

export async function deleteTestRecord(
  testId: string,
  uid?: string
): Promise<TestAttempt[]> {
  const current = safeReadLocal<TestAttempt[]>(KEYS.TESTS, []);
  const next = current.filter((t) => t.id !== testId);
  safeWriteLocal(KEYS.TESTS, next);
  if (uid && uid.trim()) {
    try {
      await dbDeleteDoc(`users/${uid}/tests/${testId}`);
    } catch (err) {
      reportFirestoreError(err, 'deleteTestRecord');
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* 4. Question Bank (Starts Empty [])                                         */
/* -------------------------------------------------------------------------- */
export async function loadQuestionBank(uid?: string): Promise<Question[]> {
  const local = safeReadLocal<Question[]>(KEYS.QBANK, []);
  if (!uid || !uid.trim()) return local;

  try {
    const docs = await dbListCollection<Question>(`users/${uid}/questionBank`);
    if (docs === null) return local;
    const items = sortByDateDesc(
      docs.map((data) => ({
        ...data,
        createdAt: toIsoString(data.createdAt),
      }))
    );
    safeWriteLocal(KEYS.QBANK, items);
    return items;
  } catch (err) {
    reportFirestoreError(err, 'loadQuestionBank');
  }
  return local;
}

export async function saveQuestionsToBank(
  questions: Question[],
  uid?: string
): Promise<Question[]> {
  const current = safeReadLocal<Question[]>(KEYS.QBANK, []);
  const seenStems = new Set<string>();
  const map = new Map<string, Question>();

  for (const existing of current) {
    const norm = normalizeQuestionStem(existing.question);
    if (norm) seenStems.add(norm);
    map.set(existing.id, {
      ...existing,
      createdAt: existing.createdAt || new Date().toISOString(),
    });
  }

  const newlyPersisted: Question[] = [];
  for (const incoming of questions) {
    if (!incoming || !incoming.id) continue;
    const norm = normalizeQuestionStem(incoming.question);
    const alreadyById = map.has(incoming.id);
    const alreadyByStem = Boolean(norm && seenStems.has(norm));

    if (alreadyById) {
      // Allow explicit bookmark flag update on existing ID without duplicating
      if (incoming.bookmarked) {
        const updated = { ...map.get(incoming.id)!, ...incoming, bookmarked: true };
        map.set(incoming.id, updated);
        newlyPersisted.push(updated);
      }
      continue;
    }

    if (alreadyByStem) {
      // Prevent duplicate question stem from ever being inserted again
      continue;
    }

    if (norm) seenStems.add(norm);
    const normalizedItem: Question = {
      ...incoming,
      createdAt: incoming.createdAt || new Date().toISOString(),
    };
    map.set(normalizedItem.id, normalizedItem);
    newlyPersisted.push(normalizedItem);
  }

  const merged = sortByDateDesc(Array.from(map.values())).slice(0, 250);
  safeWriteLocal(KEYS.QBANK, merged);

  if (uid && uid.trim() && newlyPersisted.length > 0) {
    await Promise.all(
      newlyPersisted.slice(0, 25).map(async (q) => {
        try {
          const payload: Record<string, unknown> = {
            id: q.id,
            type: q.type,
            subject: q.subject.slice(0, 100),
            topic: q.topic.slice(0, 160),
            marks: q.marks,
            question: q.question.slice(0, 8000),
            correctAnswer: q.correctAnswer,
            explanation: q.explanation.slice(0, 8000),
            wrongOptionReasons:
              typeof q.wrongOptionReasons === 'string'
                ? q.wrongOptionReasons.slice(0, 4000)
                : q.wrongOptionReasons,
            gateTrap: q.gateTrap.slice(0, 2000),
            shortcutFormula: q.shortcutFormula.slice(0, 2000),
            source: q.source,
            bookmarked: Boolean(q.bookmarked),
            createdAt: q.createdAt || new Date().toISOString(),
          };
          if (q.options) payload.options = q.options;
          if (q.natRange) payload.natRange = q.natRange;
          if (q.mermaidCode) payload.mermaidCode = q.mermaidCode.slice(0, 4000);
          if (q.year) payload.year = q.year;
          if (q.paperSet) payload.paperSet = q.paperSet;
          if (q.questionNumber) payload.questionNumber = q.questionNumber;
          if (q.gateOverflowLink) payload.gateOverflowLink = q.gateOverflowLink;
          if (q.eliteMode) payload.eliteMode = q.eliteMode;
          if (q.secondarySubject) payload.secondarySubject = q.secondarySubject;
          if (q.twistNote) payload.twistNote = q.twistNote.slice(0, 1000);
          if (q.claimStatement) payload.claimStatement = q.claimStatement.slice(0, 2000);
          if (q.normalInputsPass) payload.normalInputsPass = q.normalInputsPass.slice(0, 1000);
          if (q.counterexampleTrace) payload.counterexampleTrace = q.counterexampleTrace.slice(0, 2000);
          if (q.acceptedCounterexamples) payload.acceptedCounterexamples = q.acceptedCounterexamples;
          if (q.msqImmunityRule) payload.msqImmunityRule = q.msqImmunityRule.slice(0, 1000);
          if (q.commonWrongTraps) payload.commonWrongTraps = q.commonWrongTraps;
          if (q.codeOrScenario) payload.codeOrScenario = q.codeOrScenario.slice(0, 4000);
          if (q.checkpoints) payload.checkpoints = q.checkpoints;

          await dbSetDoc(`users/${uid}/questionBank/${q.id}`, payload, true);
        } catch (err) {
          reportFirestoreError(err, 'saveQuestionsToBank');
        }
      })
    );
  }
  return merged;
}

export async function deleteQuestionFromBank(
  qId: string,
  uid?: string,
  currentBank?: Question[]
): Promise<Question[]> {
  const base = currentBank ?? safeReadLocal<Question[]>(KEYS.QBANK, []);
  const next = base.filter((q) => q.id !== qId);
  safeWriteLocal(KEYS.QBANK, next);

  if (uid && uid.trim()) {
    try {
      await dbDeleteDoc(`users/${uid}/questionBank/${qId}`);
    } catch (err) {
      reportFirestoreError(err, 'deleteQuestionFromBank');
    }
  }
  return next;
}

export async function toggleBookmarkQuestionInBank(
  q: Question,
  uid?: string,
  currentBank?: Question[]
): Promise<{ questions: Question[]; removed: boolean }> {
  const base = currentBank ?? safeReadLocal<Question[]>(KEYS.QBANK, []);
  const norm = normalizeQuestionStem(q.question);
  const existing = base.find(
    (item) =>
      item.id === q.id ||
      (norm && normalizeQuestionStem(item.question) === norm)
  );

  if (existing) {
    const next = await deleteQuestionFromBank(existing.id, uid, base);
    return { questions: next, removed: true };
  }

  const next = await saveQuestionsToBank([{ ...q, bookmarked: true }], uid);
  return { questions: next, removed: false };
}

export async function removeDuplicateQuestionsFromBank(
  currentBank: Question[],
  uid?: string
): Promise<{ questions: Question[]; removedCount: number }> {
  const seen = new Set<string>();
  const unique: Question[] = [];
  const duplicateIds: string[] = [];

  for (const q of currentBank) {
    const norm = normalizeQuestionStem(q.question);
    const key = norm || `id:${q.id}`;
    if (seen.has(key)) {
      duplicateIds.push(q.id);
    } else {
      seen.add(key);
      unique.push(q);
    }
  }

  safeWriteLocal(KEYS.QBANK, unique);

  if (uid && uid.trim() && duplicateIds.length > 0) {
    for (let i = 0; i < duplicateIds.length; i += 15) {
      const slice = duplicateIds.slice(i, i + 15);
      await Promise.all(
        slice.map(async (id) => {
          try {
            await dbDeleteDoc(`users/${uid}/questionBank/${id}`);
          } catch (err) {
            reportFirestoreError(err, 'removeDuplicateQuestionsFromBank');
          }
        })
      );
    }
  }

  return { questions: unique, removedCount: duplicateIds.length };
}

export async function clearQuestionBankByFilter(
  filter: 'ALL' | 'VERIFIED_PYQ' | 'APNANIL_AI',
  currentBank: Question[],
  uid?: string
): Promise<{ questions: Question[]; deletedCount: number }> {
  const toDelete = currentBank.filter((q) =>
    filter === 'ALL' ? true : q.source === filter
  );
  const kept = currentBank.filter((q) =>
    filter === 'ALL' ? false : q.source !== filter
  );

  safeWriteLocal(KEYS.QBANK, kept);

  if (uid && uid.trim() && toDelete.length > 0) {
    for (let i = 0; i < toDelete.length; i += 15) {
      const slice = toDelete.slice(i, i + 15);
      await Promise.all(
        slice.map(async (q) => {
          try {
            await dbDeleteDoc(`users/${uid}/questionBank/${q.id}`);
          } catch (err) {
            reportFirestoreError(err, 'clearQuestionBankByFilter');
          }
        })
      );
    }
  }

  return { questions: kept, deletedCount: toDelete.length };
}

/* -------------------------------------------------------------------------- */
/* 5. Persistent Chats & Messages                                             */
/* -------------------------------------------------------------------------- */
export async function loadChatThreads(uid?: string): Promise<ChatThread[]> {
  const local = safeReadLocal<ChatThread[]>(KEYS.CHATS, []);
  if (!uid || !uid.trim()) return local;

  try {
    const docs = await dbListCollection<Record<string, unknown>>(
      `users/${uid}/chats`
    );
    if (docs === null) return local;
    const threads = sortByDateDesc(
      docs.map((data) => ({
        id: data.id,
        title: String(data.title || 'GATE Doubt'),
        skillId: String(data.skillId || 'air10-academy'),
        subject: String(data.subject || 'GATE CSE 2027'),
        messageCount: Number(data.messageCount || 0),
        lastMessagePreview: String(data.lastMessagePreview || ''),
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      }))
    );
    safeWriteLocal(KEYS.CHATS, threads);
    return threads;
  } catch (err) {
    reportFirestoreError(err, 'loadChatThreads');
  }
  return local;
}

export async function loadChatMessages(
  chatId: string,
  uid?: string
): Promise<ChatMessage[]> {
  const local = safeReadLocal<ChatMessage[]>(
    `${KEYS.MESSAGES_PREFIX}${chatId}`,
    []
  );
  if (!uid || !uid.trim()) return local;

  try {
    const docs = await dbListCollection<ChatMessage>(
      `users/${uid}/chats/${chatId}/messages`
    );
    if (docs === null) return local;
    const msgs = sortByDateAsc(
      docs.map((data) => ({
        ...data,
        createdAt: toIsoString(data.createdAt),
      }))
    );
    safeWriteLocal(`${KEYS.MESSAGES_PREFIX}${chatId}`, msgs);
    return msgs;
  } catch (err) {
    reportFirestoreError(err, 'loadChatMessages');
  }
  return local;
}

export async function persistChatTurn(params: {
  thread: ChatThread;
  newMessages: ChatMessage[];
  allMessages: ChatMessage[];
  uid?: string;
}): Promise<ChatThread[]> {
  const { thread, newMessages, allMessages, uid } = params;
  safeWriteLocal(`${KEYS.MESSAGES_PREFIX}${thread.id}`, allMessages);
  const existingThreads = safeReadLocal<ChatThread[]>(KEYS.CHATS, []);
  const nextThreads = [
    thread,
    ...existingThreads.filter((t) => t.id !== thread.id),
  ].slice(0, 30);
  safeWriteLocal(KEYS.CHATS, nextThreads);

  if (uid && uid.trim()) {
    try {
      await dbSetDoc(
        `users/${uid}/chats/${thread.id}`,
        {
          title: thread.title.slice(0, 120),
          skillId: thread.skillId.slice(0, 80),
          subject: thread.subject.slice(0, 80),
          messageCount: allMessages.length,
          lastMessagePreview: thread.lastMessagePreview.slice(0, 200),
          createdAt: thread.createdAt || new Date().toISOString(),
        },
        true
      );

      await Promise.all(
        newMessages.map(async (m) => {
          const payload: Record<string, unknown> = {
            role: m.role,
            content: (m.content || ' ').slice(0, 20000),
            createdAt: toIsoString(m.createdAt),
          };
          if (m.trapAlert) payload.trapAlert = m.trapAlert.slice(0, 3000);
          if (m.formulaBlock) payload.formulaBlock = m.formulaBlock.slice(0, 4000);
          if (m.shortcutLabel) payload.shortcutLabel = m.shortcutLabel.slice(0, 200);
          if (m.syllabusTag) payload.syllabusTag = m.syllabusTag.slice(0, 120);
          if (m.revisionNote) payload.revisionNote = m.revisionNote.slice(0, 3000);
          if (m.mermaidCode) payload.mermaidCode = m.mermaidCode.slice(0, 4000);
          if (m.thinkingTrace) payload.thinkingTrace = m.thinkingTrace.slice(0, 12000);
          if (m.skillName) payload.skillName = m.skillName.slice(0, 100);
          if (m.sourceLabel) payload.sourceLabel = m.sourceLabel.slice(0, 100);
          if (m.isAutoQuestion) payload.isAutoQuestion = true;
          if (m.scheduledTaskId) payload.scheduledTaskId = m.scheduledTaskId;
          if (m.scheduledTaskSpec) payload.scheduledTaskSpec = m.scheduledTaskSpec;
          if (m.imageDataUrl && m.imageDataUrl.length < 220000) {
            payload.imageDataUrl = m.imageDataUrl;
          }
          if (Array.isArray(m.imageDataUrls) && m.imageDataUrls.length > 0) {
            // Keep serialized message document strictly under Firestore 1MB limit
            const kept: string[] = [];
            let totalChars = 0;
            for (const url of m.imageDataUrls.slice(0, 15)) {
              if (totalChars + url.length > 650000) break;
              kept.push(url);
              totalChars += url.length;
            }
            if (kept.length > 0) payload.imageDataUrls = kept;
          }
          await dbSetDoc(
            `users/${uid}/chats/${thread.id}/messages/${m.id}`,
            payload,
            true
          );
        })
      );
    } catch (err) {
      reportFirestoreError(err, 'persistChatTurn');
    }
  }
  return nextThreads;
}

/* -------------------------------------------------------------------------- */
/* 6. Saved Notes (Starts Empty [])                                           */
/* -------------------------------------------------------------------------- */
export async function loadNotes(uid?: string): Promise<SavedNote[]> {
  const local = safeReadLocal<SavedNote[]>(KEYS.NOTES, []);
  if (!uid || !uid.trim()) return local;

  try {
    const docs = await dbListCollection<Record<string, unknown>>(
      `users/${uid}/notes`
    );
    if (docs === null) return local;
    const notes = sortByDateDesc(
      docs.map((data) => ({
        id: data.id,
        title: String(data.title || 'Note'),
        category: (data.category || 'Note') as SavedNote['category'],
        subject: String(data.subject || 'General'),
        topic: String(data.topic || 'Core'),
        content: String(data.content || ''),
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      }))
    );
    safeWriteLocal(KEYS.NOTES, notes);
    return notes;
  } catch (err) {
    reportFirestoreError(err, 'loadNotes');
  }
  return local;
}

export async function saveNote(
  note: SavedNote,
  uid?: string
): Promise<SavedNote[]> {
  const current = safeReadLocal<SavedNote[]>(KEYS.NOTES, []);
  const next = [note, ...current.filter((n) => n.id !== note.id)];
  safeWriteLocal(KEYS.NOTES, next);

  if (uid && uid.trim()) {
    try {
      await dbSetDoc(
        `users/${uid}/notes/${note.id}`,
        {
          title: note.title.slice(0, 160),
          category: note.category,
          subject: note.subject.slice(0, 100),
          topic: note.topic.slice(0, 120),
          content: note.content.slice(0, 15000),
          createdAt: toIsoString(note.createdAt),
        },
        true
      );
    } catch (err) {
      reportFirestoreError(err, 'saveNote');
    }
  }
  return next;
}

export async function deleteNote(
  noteId: string,
  uid?: string
): Promise<SavedNote[]> {
  const current = safeReadLocal<SavedNote[]>(KEYS.NOTES, []);
  const next = current.filter((n) => n.id !== noteId);
  safeWriteLocal(KEYS.NOTES, next);

  if (uid && uid.trim()) {
    try {
      await dbDeleteDoc(`users/${uid}/notes/${noteId}`);
    } catch (err) {
      reportFirestoreError(err, 'deleteNote');
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* 7. Skills                                                                  */
/* -------------------------------------------------------------------------- */
export async function loadSkills(uid?: string): Promise<AISkill[]> {
  const localCustom = safeReadLocal<AISkill[]>(KEYS.SKILLS, []).filter(
    (s) => s.isCustom
  );
  if (!uid || !uid.trim()) return [...DEFAULT_SKILLS, ...localCustom];

  try {
    const docs = await dbListCollection<Record<string, unknown>>(
      `users/${uid}/skills`
    );
    if (docs === null) return [...DEFAULT_SKILLS, ...localCustom];
    const custom: AISkill[] = docs.map((data) => ({
      id: data.id,
      name: String(data.name || 'Custom Skill'),
      description: String(data.description || 'Custom AI prompt skill'),
      prompt: String(data.prompt || ''),
      colorTone: (data.colorTone || 'ice') as SkillColorTone,
      isCustom: true,
    }));
    safeWriteLocal(KEYS.SKILLS, custom);
    return [...DEFAULT_SKILLS, ...custom];
  } catch (err) {
    reportFirestoreError(err, 'loadSkills');
  }
  return [...DEFAULT_SKILLS, ...localCustom];
}

export async function saveCustomSkill(
  skill: AISkill,
  uid?: string
): Promise<AISkill[]> {
  const newSkill: AISkill = { ...skill, isCustom: true };
  const currentCustom = safeReadLocal<AISkill[]>(KEYS.SKILLS, []).filter(
    (s) => s.isCustom && s.id !== newSkill.id
  );
  const nextCustom = [...currentCustom, newSkill];
  safeWriteLocal(KEYS.SKILLS, nextCustom);

  if (uid && uid.trim()) {
    try {
      await dbSetDoc(
        `users/${uid}/skills/${newSkill.id}`,
        {
          name: newSkill.name.slice(0, 80),
          description: newSkill.description.slice(0, 200),
          prompt: newSkill.prompt.slice(0, 4000),
          colorTone: newSkill.colorTone,
          createdAt: new Date().toISOString(),
        },
        true
      );
    } catch (err) {
      reportFirestoreError(err, 'saveCustomSkill');
    }
  }
  return [...DEFAULT_SKILLS, ...nextCustom];
}

export async function deleteCustomSkill(
  skillId: string,
  uid?: string
): Promise<AISkill[]> {
  const nextCustom = safeReadLocal<AISkill[]>(KEYS.SKILLS, []).filter(
    (s) => s.isCustom && s.id !== skillId
  );
  safeWriteLocal(KEYS.SKILLS, nextCustom);

  if (uid && uid.trim()) {
    try {
      await dbDeleteDoc(`users/${uid}/skills/${skillId}`);
    } catch (err) {
      reportFirestoreError(err, 'deleteCustomSkill');
    }
  }
  return [...DEFAULT_SKILLS, ...nextCustom];
}

/* -------------------------------------------------------------------------- */
/* 8. Cached PYQ AI Solutions (users/{uid}/pyqSolutions/{pyqId})              */
/* -------------------------------------------------------------------------- */
export async function loadPyqSolutions(
  uid?: string
): Promise<Record<string, PyqSolution>> {
  const local = safeReadLocal<Record<string, PyqSolution>>(
    KEYS.PYQ_SOLUTIONS,
    {}
  );
  if (!uid || !uid.trim()) return local;

  try {
    const docs = await dbListCollection<PyqSolution>(
      `users/${uid}/pyqSolutions`
    );
    if (docs === null) return local;
    const merged: Record<string, PyqSolution> = {};
    docs.forEach((data) => {
      merged[data.id] = {
        ...data,
        pyqId: data.id,
        solvedAt: toIsoString(data.solvedAt),
      };
    });
    safeWriteLocal(KEYS.PYQ_SOLUTIONS, merged);
    return merged;
  } catch (err) {
    reportFirestoreError(err, 'loadPyqSolutions');
  }
  return local;
}

export async function savePyqSolution(
  solution: PyqSolution,
  uid?: string
): Promise<Record<string, PyqSolution>> {
  const current = safeReadLocal<Record<string, PyqSolution>>(
    KEYS.PYQ_SOLUTIONS,
    {}
  );
  const next = { ...current, [solution.pyqId]: solution };
  safeWriteLocal(KEYS.PYQ_SOLUTIONS, next);

  if (uid && uid.trim()) {
    try {
      await dbSetDoc(
        `users/${uid}/pyqSolutions/${solution.pyqId}`,
        { ...solution },
        true
      );
    } catch (err) {
      reportFirestoreError(err, 'savePyqSolution');
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* 8C. Completed PYQs Tracking (users/{uid}/completedPyqs/{pyqId})            */
/* -------------------------------------------------------------------------- */
export const COMPLETED_PYQS_UPDATED_EVENT = 'apnanil:completed-pyqs-updated';

function emitCompletedPyqsUpdated(records: CompletedPyqRecord[]): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<CompletedPyqRecord[]>(COMPLETED_PYQS_UPDATED_EVENT, {
      detail: records,
    })
  );
}

function toSafePyqDocId(pyqId: string): string {
  return String(pyqId || '').trim().replace(/[/#?]+/g, '_');
}

function sortCompletedPyqsDesc(records: CompletedPyqRecord[]): CompletedPyqRecord[] {
  return [...records].sort((a, b) => {
    const ta = Date.parse(b.completedAt || '') || 0;
    const tb = Date.parse(a.completedAt || '') || 0;
    return ta - tb;
  });
}

export async function loadCompletedPyqs(
  uid?: string
): Promise<CompletedPyqRecord[]> {
  const local = sortCompletedPyqsDesc(
    safeReadLocal<CompletedPyqRecord[]>(KEYS.COMPLETED_PYQS, [])
  );
  if (!uid || !uid.trim()) return local;

  try {
    const docs = await dbListCollection<CompletedPyqRecord>(
      `users/${uid}/completedPyqs`
    );
    if (docs === null) return local;
    const merged: CompletedPyqRecord[] = docs
      .map((data) => {
        const pyqId = String(data.pyqId || (data as unknown as { id?: string }).id || '');
        if (!pyqId) return null;
        return {
          pyqId,
          subject: String(data.subject || 'General'),
          year: Number(data.year) || 2023,
          questionType: data.questionType || 'MCQ',
          isCorrect:
            typeof data.isCorrect === 'boolean' ? data.isCorrect : null,
          ...(data.userAnswer !== undefined ? { userAnswer: data.userAnswer } : {}),
          completedAt: toIsoString(data.completedAt),
          attempts: Math.max(1, Number(data.attempts) || 1),
        } as CompletedPyqRecord;
      })
      .filter((x): x is CompletedPyqRecord => Boolean(x));

    const sorted = sortCompletedPyqsDesc(merged);
    safeWriteLocal(KEYS.COMPLETED_PYQS, sorted);
    return sorted;
  } catch (err) {
    reportFirestoreError(err, 'loadCompletedPyqs');
  }
  return local;
}

export async function saveCompletedPyq(
  record: CompletedPyqRecord,
  uid?: string
): Promise<CompletedPyqRecord[]> {
  const current = safeReadLocal<CompletedPyqRecord[]>(KEYS.COMPLETED_PYQS, []);
  const prev = current.find((r) => r.pyqId === record.pyqId);
  const normalized: CompletedPyqRecord = {
    ...record,
    attempts: Math.max(1, record.attempts || (prev ? prev.attempts + 1 : 1)),
    completedAt: record.completedAt || new Date().toISOString(),
  };
  const next = sortCompletedPyqsDesc([
    normalized,
    ...current.filter((r) => r.pyqId !== record.pyqId),
  ]);
  safeWriteLocal(KEYS.COMPLETED_PYQS, next);
  emitCompletedPyqsUpdated(next);

  const safeDocId = toSafePyqDocId(record.pyqId);
  if (uid && uid.trim() && safeDocId) {
    try {
      await dbSetDoc(
        `users/${uid}/completedPyqs/${safeDocId}`,
        { ...normalized },
        true
      );
      void invalidateServerMemoryCacheClient();
    } catch (err) {
      reportFirestoreError(err, 'saveCompletedPyq');
    }
  }
  return next;
}

export async function deleteCompletedPyq(
  pyqId: string,
  uid?: string
): Promise<CompletedPyqRecord[]> {
  const current = safeReadLocal<CompletedPyqRecord[]>(KEYS.COMPLETED_PYQS, []);
  const next = current.filter((r) => r.pyqId !== pyqId);
  safeWriteLocal(KEYS.COMPLETED_PYQS, next);
  emitCompletedPyqsUpdated(next);

  const safeDocId = toSafePyqDocId(pyqId);
  if (uid && uid.trim() && safeDocId) {
    try {
      await dbDeleteDoc(`users/${uid}/completedPyqs/${safeDocId}`);
      void invalidateServerMemoryCacheClient();
    } catch (err) {
      reportFirestoreError(err, 'deleteCompletedPyq');
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* 8D. Distractor Anatomy Cache (users/{uid}/distractorCache/{questionId})    */
/* -------------------------------------------------------------------------- */
export async function loadDistractorCache(
  uid?: string
): Promise<Record<string, DistractorAnatomyResult>> {
  const local = safeReadLocal<Record<string, DistractorAnatomyResult>>(
    KEYS.DISTRACTOR_CACHE,
    {}
  );
  if (!uid || !uid.trim()) return local;

  try {
    const docs = await dbListCollection<DistractorAnatomyResult>(
      `users/${uid}/distractorCache`
    );
    if (docs === null) return local;
    const merged: Record<string, DistractorAnatomyResult> = {};
    docs.forEach((data) => {
      const qId = String(
        data.questionId || (data as unknown as { id?: string }).id || ''
      );
      if (!qId) return;
      merged[qId] = {
        ...data,
        questionId: qId,
        cachedAt: toIsoString(data.cachedAt),
      };
    });
    safeWriteLocal(KEYS.DISTRACTOR_CACHE, merged);
    return merged;
  } catch (err) {
    reportFirestoreError(err, 'loadDistractorCache');
  }
  return local;
}

export async function saveDistractorAnatomy(
  anatomy: DistractorAnatomyResult,
  uid?: string
): Promise<Record<string, DistractorAnatomyResult>> {
  const current = safeReadLocal<Record<string, DistractorAnatomyResult>>(
    KEYS.DISTRACTOR_CACHE,
    {}
  );
  const next = { ...current, [anatomy.questionId]: anatomy };
  safeWriteLocal(KEYS.DISTRACTOR_CACHE, next);

  const safeId = toSafePyqDocId(anatomy.questionId);
  if (uid && uid.trim() && safeId) {
    try {
      await dbSetDoc(
        `users/${uid}/distractorCache/${safeId}`,
        { ...anatomy },
        true
      );
    } catch (err) {
      reportFirestoreError(err, 'saveDistractorAnatomy');
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* 8E. Cure My Traps Tracker (users/{uid}/traps/{trapId})                     */
/* -------------------------------------------------------------------------- */
export const TRAPS_UPDATED_EVENT = 'apnanil:traps-updated';

function emitTrapsUpdated(records: TrapRecord[]): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<TrapRecord[]>(TRAPS_UPDATED_EVENT, { detail: records })
  );
}

function sortTraps(records: TrapRecord[]): TrapRecord[] {
  return [...records].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    const tb = Date.parse(b.updatedAt || b.createdAt || '') || 0;
    const ta = Date.parse(a.updatedAt || a.createdAt || '') || 0;
    return tb - ta;
  });
}

export async function loadTraps(uid?: string): Promise<TrapRecord[]> {
  const local = sortTraps(safeReadLocal<TrapRecord[]>(KEYS.TRAPS, []));
  if (!uid || !uid.trim()) return local;

  try {
    const docs = await dbListCollection<TrapRecord>(`users/${uid}/traps`);
    if (docs === null) return local;
    const normalized: TrapRecord[] = docs
      .map((d) => {
        const id = String(d.id || '');
        if (!id) return null;
        return {
          ...d,
          id,
          status: d.status === 'cured' ? 'cured' : 'active',
          passedDates: Array.isArray(d.passedDates)
            ? d.passedDates.map(String).filter(Boolean)
            : [],
          passCount: Number(d.passCount) || 0,
          createdAt: toIsoString(d.createdAt),
          updatedAt: toIsoString(d.updatedAt || d.createdAt),
        } as TrapRecord;
      })
      .filter((x): x is TrapRecord => Boolean(x));

    const sorted = sortTraps(normalized);
    safeWriteLocal(KEYS.TRAPS, sorted);
    return sorted;
  } catch (err) {
    reportFirestoreError(err, 'loadTraps');
  }
  return local;
}

export async function saveTrapsBatch(
  records: TrapRecord[],
  uid?: string
): Promise<TrapRecord[]> {
  if (!records || records.length === 0) {
    return sortTraps(safeReadLocal<TrapRecord[]>(KEYS.TRAPS, []));
  }
  const current = safeReadLocal<TrapRecord[]>(KEYS.TRAPS, []);
  const map = new Map<string, TrapRecord>();
  current.forEach((t) => map.set(t.id, t));
  records.forEach((r) => map.set(r.id, r));

  const next = sortTraps(Array.from(map.values()));
  safeWriteLocal(KEYS.TRAPS, next);
  emitTrapsUpdated(next);

  if (uid && uid.trim()) {
    await Promise.all(
      records.map(async (r) => {
        const safeId = toSafePyqDocId(r.id);
        if (!safeId) return;
        try {
          await dbSetDoc(`users/${uid}/traps/${safeId}`, { ...r }, true);
        } catch (err) {
          reportFirestoreError(err, 'saveTrapsBatch');
        }
      })
    );
  }
  return next;
}

export async function loadAndSyncTraps(params: {
  uid?: string;
  tests: TestAttempt[];
  notes: SavedNote[];
}): Promise<TrapRecord[]> {
  const { uid, tests, notes } = params;
  const [existing, completedPyqs] = await Promise.all([
    loadTraps(uid),
    loadCompletedPyqs(uid),
  ]);

  const seenIds = new Set(existing.map((t) => t.id));
  const missing: TrapRecord[] = [];

  for (const pyqRec of completedPyqs) {
    if (pyqRec.isCorrect !== false) continue;
    const candidate = buildTrapFromPyqRecord(pyqRec);
    if (!seenIds.has(candidate.id)) {
      seenIds.add(candidate.id);
      missing.push(candidate);
    }
  }

  for (const test of tests) {
    if (!test || test.status === 'in_progress') continue;
    for (const q of test.questions || []) {
      if (!q || q.sourceTrapId || isKeyPendingQuestion(q)) continue;
      const ans = test.answers?.[q.id];
      if (!hasAttemptedQuestion(ans) || isQuestionCorrect(q, ans)) continue;
      const candidate = buildTrapFromTestQuestion(q, test.createdAt);
      if (!seenIds.has(candidate.id)) {
        seenIds.add(candidate.id);
        missing.push(candidate);
      }
    }
  }

  for (const note of notes) {
    if (!note || note.category !== 'Trap') continue;
    const candidate = buildTrapFromNote(note);
    if (!seenIds.has(candidate.id)) {
      seenIds.add(candidate.id);
      missing.push(candidate);
    }
  }

  if (missing.length > 0) {
    return saveTrapsBatch(missing, uid);
  }
  return existing;
}

/* -------------------------------------------------------------------------- */
/* 8F. 25s Skip-or-Solve Instinct Cache & Sessions (via /api/db)              */
/* -------------------------------------------------------------------------- */
export const INSTINCT_SESSIONS_UPDATED_EVENT = 'apnanil:instinct-sessions-updated';

function emitInstinctSessionsUpdated(records: InstinctSessionRecord[]): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<InstinctSessionRecord[]>(INSTINCT_SESSIONS_UPDATED_EVENT, {
      detail: records,
    })
  );
}

export async function loadInstinctCache(
  uid?: string
): Promise<Record<string, InstinctEvaluation>> {
  const local = safeReadLocal<Record<string, InstinctEvaluation>>(
    KEYS.INSTINCT_CACHE,
    {}
  );
  if (!uid || !uid.trim()) return local;

  try {
    const docs = await dbListCollection<InstinctEvaluation>(
      `users/${uid}/instinctCache`
    );
    if (docs === null) return local;
    const merged: Record<string, InstinctEvaluation> = {};
    docs.forEach((d) => {
      const qId = String(d.questionId || (d as unknown as { id?: string }).id || '');
      if (!qId) return;
      merged[qId] = {
        ...d,
        questionId: qId,
        cachedAt: toIsoString(d.cachedAt),
      };
    });
    safeWriteLocal(KEYS.INSTINCT_CACHE, merged);
    return merged;
  } catch (err) {
    reportFirestoreError(err, 'loadInstinctCache');
  }
  return local;
}

export async function saveInstinctEvaluation(
  ev: InstinctEvaluation,
  uid?: string
): Promise<Record<string, InstinctEvaluation>> {
  const current = safeReadLocal<Record<string, InstinctEvaluation>>(
    KEYS.INSTINCT_CACHE,
    {}
  );
  const next = { ...current, [ev.questionId]: ev };
  safeWriteLocal(KEYS.INSTINCT_CACHE, next);

  const safeId = toSafePyqDocId(ev.questionId);
  if (uid && uid.trim() && safeId) {
    try {
      await dbSetDoc(`users/${uid}/instinctCache/${safeId}`, { ...ev }, true);
    } catch (err) {
      reportFirestoreError(err, 'saveInstinctEvaluation');
    }
  }
  return next;
}

export async function loadInstinctSessions(
  uid?: string
): Promise<InstinctSessionRecord[]> {
  const local = sortByDateDesc(
    safeReadLocal<InstinctSessionRecord[]>(KEYS.INSTINCT_SESSIONS, [])
  );
  if (!uid || !uid.trim()) return local;

  try {
    const docs = await dbListCollection<InstinctSessionRecord>(
      `users/${uid}/instinctSessions`
    );
    if (docs === null) return local;
    const items = sortByDateDesc(
      docs.map((d) => ({
        ...d,
        createdAt: toIsoString(d.createdAt),
      }))
    );
    safeWriteLocal(KEYS.INSTINCT_SESSIONS, items);
    return items;
  } catch (err) {
    reportFirestoreError(err, 'loadInstinctSessions');
  }
  return local;
}

export async function saveInstinctSession(
  session: InstinctSessionRecord,
  uid?: string
): Promise<InstinctSessionRecord[]> {
  const current = safeReadLocal<InstinctSessionRecord[]>(KEYS.INSTINCT_SESSIONS, []);
  const next = sortByDateDesc([
    session,
    ...current.filter((s) => s.id !== session.id),
  ]).slice(0, 40);
  safeWriteLocal(KEYS.INSTINCT_SESSIONS, next);
  emitInstinctSessionsUpdated(next);

  const safeId = toSafePyqDocId(session.id);
  if (uid && uid.trim() && safeId) {
    try {
      await dbSetDoc(
        `users/${uid}/instinctSessions/${safeId}`,
        { ...session },
        true
      );
      void invalidateServerMemoryCacheClient();
    } catch (err) {
      reportFirestoreError(err, 'saveInstinctSession');
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* 8B. Cached PYQ Mutations (users/{uid}/pyqMutations/{cacheKey})             */
export async function loadPyqMutations(
  uid?: string
): Promise<Record<string, MutatedPyqResult>> {
  const local = safeReadLocal<Record<string, MutatedPyqResult>>(
    KEYS.PYQ_MUTATIONS,
    {}
  );
  if (!uid || !uid.trim()) return local;

  try {
    const docs = await dbListCollection<Record<string, unknown>>(
      `users/${uid}/pyqMutations`
    );
    if (docs === null) return local;
    const merged: Record<string, MutatedPyqResult> = {};
    docs.forEach((data) => {
      const key = String(data.cacheKey || data.id || '');
      if (!key) return;
      merged[key] = {
        ...(data as unknown as MutatedPyqResult),
        cacheKey: key,
        createdAt: toIsoString(data.createdAt),
      };
    });
    safeWriteLocal(KEYS.PYQ_MUTATIONS, merged);
    return merged;
  } catch (err) {
    reportFirestoreError(err, 'loadPyqMutations');
  }
  return local;
}

export async function savePyqMutation(
  mutation: MutatedPyqResult,
  uid?: string
): Promise<Record<string, MutatedPyqResult>> {
  const current = safeReadLocal<Record<string, MutatedPyqResult>>(
    KEYS.PYQ_MUTATIONS,
    {}
  );
  const next = { ...current, [mutation.cacheKey]: mutation };
  safeWriteLocal(KEYS.PYQ_MUTATIONS, next);

  if (uid && uid.trim()) {
    try {
      await dbSetDoc(
        `users/${uid}/pyqMutations/${mutation.cacheKey}`,
        { ...mutation },
        true
      );
    } catch (err) {
      reportFirestoreError(err, 'savePyqMutation');
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* 9. Background Jobs Checkpointing (users/{uid}/jobs/{jobId})                */
/* -------------------------------------------------------------------------- */
export async function loadJobs(uid?: string): Promise<BackgroundJob[]> {
  const local = safeReadLocal<BackgroundJob[]>(KEYS.JOBS, []);
  if (!uid || !uid.trim()) return local;

  try {
    const docs = await dbListCollection<BackgroundJob>(`users/${uid}/jobs`);
    if (docs === null) return local;
    const items = sortByDateDesc(
      docs.map((data) => ({
        ...data,
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      }))
    );
    safeWriteLocal(KEYS.JOBS, items.slice(0, 30));
    return items;
  } catch (err) {
    reportFirestoreError(err, 'loadJobs');
  }
  return local;
}

export async function saveJob(
  job: BackgroundJob,
  uid?: string
): Promise<BackgroundJob[]> {
  const current = safeReadLocal<BackgroundJob[]>(KEYS.JOBS, []);
  const next = sortByDateDesc([
    job,
    ...current.filter((j) => j.id !== job.id),
  ]).slice(0, 30);
  safeWriteLocal(KEYS.JOBS, next);

  if (uid && uid.trim()) {
    try {
      await dbSetDoc(
        `users/${uid}/jobs/${job.id}`,
        { ...job },
        true
      );
    } catch {
      // Never block UI if job checkpoint fails silently offline
    }
  }
  return next;
}

export async function deleteJob(jobId: string, uid?: string): Promise<void> {
  const current = safeReadLocal<BackgroundJob[]>(KEYS.JOBS, []);
  safeWriteLocal(
    KEYS.JOBS,
    current.filter((j) => j.id !== jobId)
  );
  if (uid && uid.trim()) {
    try {
      await dbDeleteDoc(`users/${uid}/jobs/${jobId}`);
    } catch {
      // ignore
    }
  }
}

/* -------------------------------------------------------------------------- */
/* 9b. Persistent Cross-Session AI Memory (users/{uid}/aiMemory/main)         */
/* -------------------------------------------------------------------------- */
export function emptyAiMemory(): AiMemoryDocument {
  return {
    facts: [],
    recentSessions: [],
    lastStudyGoal: '',
    updatedAt: '',
  };
}

export async function loadAiMemory(uid?: string): Promise<AiMemoryDocument> {
  const local = safeReadLocal<AiMemoryDocument>(KEYS.AI_MEMORY, emptyAiMemory());
  if (!uid || !uid.trim()) return local;

  try {
    const res = await dbGetDoc<Partial<AiMemoryDocument>>(
      `users/${uid}/aiMemory/main`
    );
    if (res === null) return local;
    if (!res.exists || !res.data) {
      const empty = emptyAiMemory();
      safeWriteLocal(KEYS.AI_MEMORY, empty);
      return empty;
    }
    const d = res.data;
    const merged: AiMemoryDocument = {
      facts: Array.isArray(d.facts) ? d.facts.map(String).slice(0, 25) : [],
      recentSessions: Array.isArray(d.recentSessions)
        ? d.recentSessions.slice(0, 8)
        : [],
      lastStudyGoal: typeof d.lastStudyGoal === 'string' ? d.lastStudyGoal : '',
      updatedAt: toIsoString(d.updatedAt),
    };
    safeWriteLocal(KEYS.AI_MEMORY, merged);
    return merged;
  } catch (err) {
    reportFirestoreError(err, 'loadAiMemory');
  }
  return local;
}

export async function saveAiMemory(
  doc: AiMemoryDocument,
  uid?: string
): Promise<AiMemoryDocument> {
  const clean: AiMemoryDocument = {
    facts: Array.isArray(doc.facts) ? doc.facts.slice(0, 25) : [],
    recentSessions: Array.isArray(doc.recentSessions)
      ? doc.recentSessions.slice(0, 8)
      : [],
    lastStudyGoal: doc.lastStudyGoal || '',
    updatedAt: new Date().toISOString(),
  };
  safeWriteLocal(KEYS.AI_MEMORY, clean);

  if (uid && uid.trim()) {
    try {
      await dbSetDoc(`users/${uid}/aiMemory/main`, { ...clean }, false);
      void invalidateServerMemoryCacheClient();
    } catch (err) {
      reportFirestoreError(err, 'saveAiMemory');
    }
  }
  return clean;
}

/* -------------------------------------------------------------------------- */
/* 9c. Scheduled Tasks (users/{uid}/scheduled_tasks)                          */
/* -------------------------------------------------------------------------- */
function emitScheduledTasksUpdated(tasks: ScheduledTask[]): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(SCHEDULED_TASKS_UPDATED_EVENT, { detail: tasks })
    );
  }
}

export function emitNotesUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NOTES_UPDATED_EVENT));
  }
}

export async function loadScheduledTasks(
  uid?: string
): Promise<ScheduledTask[]> {
  const local = safeReadLocal<ScheduledTask[]>(KEYS.SCHEDULED_TASKS, []);
  const sortAsc = (arr: ScheduledTask[]) =>
    [...arr].sort(
      (a, b) => Date.parse(a.scheduledFor || '') - Date.parse(b.scheduledFor || '')
    );

  if (!uid || !uid.trim()) return sortAsc(local);

  try {
    const docs = await dbListCollection<ScheduledTask>(
      `users/${uid}/scheduled_tasks`
    );
    if (docs === null) return sortAsc(local);
    const normalized = sortAsc(
      docs.map((d) => ({
        ...d,
        id: String(d.id || ''),
        scheduledFor: toIsoString(d.scheduledFor),
        createdAt: toIsoString(d.createdAt),
        completedAt: d.completedAt ? toIsoString(d.completedAt) : undefined,
        notified: Boolean(d.notified),
      }))
    );
    safeWriteLocal(KEYS.SCHEDULED_TASKS, normalized);
    return normalized;
  } catch (err) {
    reportFirestoreError(err, 'loadScheduledTasks');
  }
  return sortAsc(local);
}

export async function saveScheduledTask(
  task: ScheduledTask,
  uid?: string
): Promise<ScheduledTask[]> {
  const existing = safeReadLocal<ScheduledTask[]>(KEYS.SCHEDULED_TASKS, []);
  const merged = [task, ...existing.filter((t) => t.id !== task.id)].sort(
    (a, b) => Date.parse(a.scheduledFor || '') - Date.parse(b.scheduledFor || '')
  );
  safeWriteLocal(KEYS.SCHEDULED_TASKS, merged);
  emitScheduledTasksUpdated(merged);

  if (uid && uid.trim()) {
    try {
      await dbSetDoc(`users/${uid}/scheduled_tasks/${task.id}`, { ...task }, true);
    } catch (err) {
      reportFirestoreError(err, 'saveScheduledTask');
    }
  }
  return merged;
}

export async function deleteScheduledTask(
  taskId: string,
  uid?: string
): Promise<ScheduledTask[]> {
  const existing = safeReadLocal<ScheduledTask[]>(KEYS.SCHEDULED_TASKS, []);
  const next = existing.filter((t) => t.id !== taskId);
  safeWriteLocal(KEYS.SCHEDULED_TASKS, next);
  emitScheduledTasksUpdated(next);

  if (uid && uid.trim()) {
    try {
      await dbDeleteDoc(`users/${uid}/scheduled_tasks/${taskId}`);
    } catch (err) {
      reportFirestoreError(err, 'deleteScheduledTask');
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* 10. Reset All User Progress to Zero                                        */
/* -------------------------------------------------------------------------- */
export async function resetAllUserProgress(
  uid: string,
  preserveIdentity: {
    displayName: string;
    email: string;
    avatarUrl?: string;
    userPhotoUrl?: string;
  }
): Promise<{
  profile: UserProfile;
  syllabusMap: Record<string, Record<string, MasteryStage>>;
}> {
  if (typeof window !== 'undefined') {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('apnanil_')) toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  }

  const zeroProfile = createZeroProfile({
    displayName: preserveIdentity.displayName,
    email: preserveIdentity.email,
    avatarUrl: preserveIdentity.avatarUrl,
    userPhotoUrl: preserveIdentity.userPhotoUrl,
  });
  const emptySyllabus = buildDefaultSyllabusMap();

  safeWriteLocal(KEYS.PROFILE, zeroProfile);
  safeWriteLocal(KEYS.SYLLABUS, emptySyllabus);
  safeWriteLocal(KEYS.TESTS, []);
  safeWriteLocal(KEYS.QBANK, []);
  safeWriteLocal(KEYS.NOTES, []);
  safeWriteLocal(KEYS.PYQ_SOLUTIONS, {});
  safeWriteLocal(KEYS.PYQ_MUTATIONS, {});
  safeWriteLocal(KEYS.COMPLETED_PYQS, []);
  emitCompletedPyqsUpdated([]);
  safeWriteLocal(KEYS.DISTRACTOR_CACHE, {});
  safeWriteLocal(KEYS.TRAPS, []);
  emitTrapsUpdated([]);
  safeWriteLocal(KEYS.INSTINCT_CACHE, {});
  safeWriteLocal(KEYS.INSTINCT_SESSIONS, []);
  emitInstinctSessionsUpdated([]);
  safeWriteLocal(KEYS.JOBS, []);
  safeWriteLocal(KEYS.CHATS, []);
  safeWriteLocal(KEYS.AI_MEMORY, emptyAiMemory());
  safeWriteLocal(KEYS.SCHEDULED_TASKS, []);
  emitScheduledTasksUpdated([]);

  if (uid && uid.trim()) {
    const collections = [
      'syllabus',
      'tests',
      'questionBank',
      'notes',
      'pyqSolutions',
      'pyqMutations',
      'completedPyqs',
      'distractorCache',
      'traps',
      'instinctCache',
      'instinctSessions',
      'jobs',
      'chats',
      'aiMemory',
      'scheduled_tasks',
    ];
    await Promise.all(
      collections.map(async (col) => {
        try {
          const docs = await dbListCollection(`users/${uid}/${col}`);
          if (docs) {
            await Promise.all(
              docs.map((d) => dbDeleteDoc(`users/${uid}/${col}/${d.id}`))
            );
          }
        } catch {
          // continue cleaning remaining collections
        }
      })
    );
    await saveProfile(zeroProfile, uid);
    void invalidateServerMemoryCacheClient();
  }

  return { profile: zeroProfile, syllabusMap: emptySyllabus };
}
