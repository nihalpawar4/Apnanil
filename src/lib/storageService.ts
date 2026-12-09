import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  Timestamp,
  Unsubscribe,
} from 'firebase/firestore';
import {
  AISkill,
  ChatMessage,
  ChatThread,
  MasteryStage,
  PyqSolution,
  Question,
  SavedNote,
  SkillColorTone,
  TestAttempt,
  UserProfile,
} from '@/types';
import { DEFAULT_SKILLS } from '@/data/defaultSkills';
import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import { VERIFIED_PYQ_FALLBACK_PACK } from '@/data/verifiedPyqs';
import { getFirebaseClient } from './firebase';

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
  GUEST: 'apnanil_v2_guest',
};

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
      : 'unknown';
  const rawMsg =
    err instanceof Error ? err.message : 'Firestore operation failed.';

  let friendly = `${context}: ${rawMsg}`;
  if (code === 'permission-denied') {
    friendly = `Firestore permission denied (${context}). Deploy firestore.rules to project apna-nil to enable cloud sync.`;
  } else if (code === 'unavailable') {
    friendly = `Firestore offline (${context}). Using local device cache cleanly.`;
  }

  console.error(`[Firestore:${code}] ${context}:`, err);
  issueListeners.forEach((cb) => cb({ code, message: friendly, context }));
}

export const DEFAULT_PROFILE: UserProfile = {
  displayName: 'GATE Aspirant',
  email: '',
  sprintStartDate: new Date(Date.now() - 17 * 86400000).toISOString().slice(0, 10),
  sprintDay: 18,
  streakCount: 14,
  dailyGoalHours: 6,
  targetRank: 'AIR 1–10 (90+ / 100)',
  language: 'English',
  weakSubjects: ['Operating Systems', 'Algorithms'],
  responseMode: 'AIR 10 Professor',
  diagramMode: 'Visual Diagrams ON',
  focusSubject: 'OS & Algo',
  lastActiveDate: new Date().toISOString().slice(0, 10),
};

export const DEFAULT_WEEKLY_ACCURACY = [
  { day: 'Mon', accuracy: 62 },
  { day: 'Tue', accuracy: 74 },
  { day: 'Wed', accuracy: 68 },
  { day: 'Thu', accuracy: 65 },
  { day: 'Fri', accuracy: 79 },
  { day: 'Sat', accuracy: 81 },
  { day: 'Sun', accuracy: 84 },
];

export const SEEDED_TESTS: TestAttempt[] = [
  {
    id: 'seed-os-pyq-mock',
    title: 'OS Verified PYQ Sprint',
    mode: 'Verified PYQ Test',
    subject: 'Operating Systems',
    topic: 'Paging & TLB EMAT',
    status: 'completed',
    score: 24.5,
    maxScore: 30,
    accuracy: 84,
    correctCount: 13,
    attemptedCount: 15,
    totalQuestions: 15,
    timeTakenSec: 1840,
    dayNumber: 18,
    questions: [
      VERIFIED_PYQ_FALLBACK_PACK[0],
      VERIFIED_PYQ_FALLBACK_PACK[1],
      VERIFIED_PYQ_FALLBACK_PACK[2],
    ],
    answers: {
      [VERIFIED_PYQ_FALLBACK_PACK[0].id]: '122',
      [VERIFIED_PYQ_FALLBACK_PACK[1].id]: 'B',
      [VERIFIED_PYQ_FALLBACK_PACK[2].id]: '32',
    },
    questionTimes: {},
    markedForReview: [VERIFIED_PYQ_FALLBACK_PACK[2].id],
    mistakeTags: { [VERIFIED_PYQ_FALLBACK_PACK[2].id]: 'Conceptual' },
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 5).toISOString(),
  },
  {
    id: 'seed-algo-toc-drill',
    title: 'Algo & TOC Mixed Drill',
    mode: 'Topic Drill 15Q',
    subject: 'Algorithms',
    topic: 'Master Theorem & Undecidability',
    status: 'completed',
    score: 18.67,
    maxScore: 24,
    accuracy: 78,
    correctCount: 10,
    attemptedCount: 12,
    totalQuestions: 12,
    timeTakenSec: 1420,
    dayNumber: 17,
    questions: [
      VERIFIED_PYQ_FALLBACK_PACK[1],
      VERIFIED_PYQ_FALLBACK_PACK[3],
      VERIFIED_PYQ_FALLBACK_PACK[4],
    ],
    answers: {
      [VERIFIED_PYQ_FALLBACK_PACK[1].id]: 'B',
      [VERIFIED_PYQ_FALLBACK_PACK[3].id]: ['A', 'B', 'C'],
      [VERIFIED_PYQ_FALLBACK_PACK[4].id]: '2960',
    },
    questionTimes: {},
    markedForReview: [],
    mistakeTags: { [VERIFIED_PYQ_FALLBACK_PACK[4].id]: 'Calculation' },
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 28).toISOString(),
  },
];

export const SEEDED_NOTES: SavedNote[] = [
  {
    id: 'note-tlb-emat',
    title: 'TLB + Demand Paging EMAT Unit Guard',
    category: 'Trap',
    subject: 'Operating Systems',
    topic: 'Memory Management',
    content:
      'Always convert $t_{\\text{pf}}$ from milliseconds to nanoseconds ($1\\text{ ms} = 10^6\\text{ ns}$) and verify sequential vs parallel TLB lookup before computing $\\text{EMAT}$.',
    createdAt: new Date(Date.now() - 86400000).toISOString(),
    updatedAt: new Date(Date.now() - 86400000).toISOString(),
  },
  {
    id: 'note-master-ext',
    title: 'Extended Master Theorem Case 2',
    category: 'Formula',
    subject: 'Algorithms',
    topic: 'Recurrences',
    content:
      'When $f(n) = \\Theta\\left(n^{\\log_b a} \\log^k n\\right)$ with $k \\ge 0$, the tight bound is $T(n) = \\Theta\\left(n^{\\log_b a} \\log^{k+1} n\\right)$.',
    createdAt: new Date(Date.now() - 172800000).toISOString(),
    updatedAt: new Date(Date.now() - 172800000).toISOString(),
  },
];

export function computeSprintDay(startDateStr: string): number {
  const ms = Date.parse(startDateStr);
  if (Number.isNaN(ms)) return 18;
  return Math.max(1, Math.min(50, Math.floor((Date.now() - ms) / 86400000) + 1));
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
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

function sortByDateDesc<T extends { createdAt?: string; updatedAt?: string }>(items: T[]): T[] {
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

export function getGuestUser(): { displayName: string; email: string } | null {
  return safeReadLocal<{ displayName: string; email: string } | null>(KEYS.GUEST, null);
}

export function setGuestUser(session: { displayName: string; email: string } | null): void {
  if (typeof window === 'undefined') return;
  if (!session) localStorage.removeItem(KEYS.GUEST);
  else safeWriteLocal(KEYS.GUEST, session);
}

export function buildDefaultSyllabusMap(): Record<string, Record<string, MasteryStage>> {
  const map: Record<string, Record<string, MasteryStage>> = {};
  for (const sub of GATE_CSE_2027_SUBJECTS) {
    const topics: Record<string, MasteryStage> = {};
    sub.topics.forEach((t, idx) => {
      topics[t] = idx === 0 ? 'PYQs' : idx === 1 ? 'Theory' : 'Not Started';
    });
    map[sub.id] = topics;
  }
  return map;
}

/* -------------------------------------------------------------------------- */
/* 1. Profile                                                                 */
/* -------------------------------------------------------------------------- */
export async function loadProfile(uid?: string): Promise<UserProfile> {
  const local = safeReadLocal<UserProfile>(KEYS.PROFILE, DEFAULT_PROFILE);
  const hydratedLocal = {
    ...DEFAULT_PROFILE,
    ...local,
    sprintDay: computeSprintDay(local.sprintStartDate || DEFAULT_PROFILE.sprintStartDate),
  };

  if (!uid || !uid.trim()) return hydratedLocal;
  const { db } = getFirebaseClient();
  if (!db) return hydratedLocal;

  try {
    const snap = await getDoc(doc(db, 'users', uid, 'profile', 'main'));
    if (snap.exists()) {
      const d = snap.data();
      const start = d.startDate || d.sprintStartDate || DEFAULT_PROFILE.sprintStartDate;
      const merged: UserProfile = {
        ...DEFAULT_PROFILE,
        displayName: d.displayName || DEFAULT_PROFILE.displayName,
        email: d.email || '',
        sprintStartDate: start,
        sprintDay: computeSprintDay(start),
        streakCount:
          typeof d.streakCount === 'number' ? d.streakCount : DEFAULT_PROFILE.streakCount,
        dailyGoalHours:
          typeof d.dailyGoal === 'number'
            ? d.dailyGoal
            : typeof d.dailyGoalHours === 'number'
              ? d.dailyGoalHours
              : 6,
        targetRank: d.targetRank || DEFAULT_PROFILE.targetRank,
        language: d.language === 'Hinglish' ? 'Hinglish' : 'English',
        weakSubjects: Array.isArray(d.weakSubjects)
          ? d.weakSubjects
          : DEFAULT_PROFILE.weakSubjects,
        responseMode:
          d.responseMode === 'Sprint Fast' ? 'Sprint Fast' : 'AIR 10 Professor',
        diagramMode:
          d.diagramMode === 'Skip Diagrams' ? 'Skip Diagrams' : 'Visual Diagrams ON',
        focusSubject: d.focusSubject || DEFAULT_PROFILE.focusSubject,
        lastActiveDate: d.lastActiveDate || DEFAULT_PROFILE.lastActiveDate,
        avatarUrl: typeof d.avatarUrl === 'string' ? d.avatarUrl : undefined,
        userPhotoUrl: typeof d.userPhotoUrl === 'string' ? d.userPhotoUrl : undefined,
      };
      safeWriteLocal(KEYS.PROFILE, merged);
      clearFirestoreIssue();
      return merged;
    }
  } catch (err) {
    reportFirestoreError(err, 'loadProfile');
  }
  return hydratedLocal;
}

export async function saveProfile(profile: UserProfile, uid?: string): Promise<void> {
  const synced: UserProfile = {
    ...profile,
    sprintDay: computeSprintDay(profile.sprintStartDate),
  };
  safeWriteLocal(KEYS.PROFILE, synced);
  if (!uid || !uid.trim()) return;

  const { db } = getFirebaseClient();
  if (!db) return;

  try {
    const ref = doc(db, 'users', uid, 'profile', 'main');
    await setDoc(
      ref,
      {
        displayName: synced.displayName.slice(0, 100),
        email: synced.email.slice(0, 254),
        startDate: synced.sprintStartDate.slice(0, 40),
        sprintDay: synced.sprintDay,
        streakCount: Math.max(0, Math.round(synced.streakCount)),
        dailyGoal: synced.dailyGoalHours,
        targetRank: synced.targetRank.slice(0, 40),
        language: synced.language,
        weakSubjects: synced.weakSubjects.slice(0, 20),
        responseMode: synced.responseMode,
        diagramMode: synced.diagramMode,
        focusSubject: synced.focusSubject.slice(0, 120),
        avatarUrl: synced.avatarUrl ? synced.avatarUrl.slice(0, 120000) : '',
        userPhotoUrl: synced.userPhotoUrl ? synced.userPhotoUrl.slice(0, 120000) : '',
        lastActiveDate: synced.lastActiveDate.slice(0, 40),
        updatedAt: Timestamp.now(),
        createdAt: Timestamp.now(),
      },
      { merge: true }
    );
    clearFirestoreIssue();
  } catch (err) {
    reportFirestoreError(err, 'saveProfile');
  }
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

  const { db } = getFirebaseClient();
  if (!db) return local;

  try {
    const snap = await getDocs(collection(db, 'users', uid, 'syllabus'));
    if (!snap.empty) {
      const merged = { ...def };
      snap.docs.forEach((d) => {
        const data = d.data();
        if (data.subtopics && typeof data.subtopics === 'object') {
          merged[d.id] = {
            ...(merged[d.id] || {}),
            ...(data.subtopics as Record<string, MasteryStage>),
          };
        }
      });
      safeWriteLocal(KEYS.SYLLABUS, merged);
      return merged;
    }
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
    const { db } = getFirebaseClient();
    if (db) {
      try {
        await setDoc(
          doc(db, 'users', uid, 'syllabus', subjectId),
          {
            subjectId,
            subjectName,
            subtopics: next[subjectId],
            updatedAt: Timestamp.now(),
            createdAt: Timestamp.now(),
          },
          { merge: true }
        );
      } catch (err) {
        reportFirestoreError(err, 'updateSubtopicStage');
      }
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* 3. Tests (Client-Sorted, Composite-Index-Free)                             */
/* -------------------------------------------------------------------------- */
export async function loadTests(uid?: string): Promise<TestAttempt[]> {
  const local = safeReadLocal<TestAttempt[]>(KEYS.TESTS, SEEDED_TESTS);
  if (!uid || !uid.trim()) return local.length > 0 ? local : SEEDED_TESTS;

  const { db } = getFirebaseClient();
  if (!db) return local;

  try {
    const snap = await getDocs(collection(db, 'users', uid, 'tests'));
    if (!snap.empty) {
      const items = sortByDateDesc(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            ...(data as TestAttempt),
            id: d.id,
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        })
      );
      safeWriteLocal(KEYS.TESTS, items);
      return items;
    }
  } catch (err) {
    reportFirestoreError(err, 'loadTests');
  }
  return local;
}

export function subscribeTests(
  uid: string | undefined,
  onUpdate: (tests: TestAttempt[]) => void
): Unsubscribe {
  if (!uid || !uid.trim()) return () => {};
  const { db } = getFirebaseClient();
  if (!db) return () => {};

  try {
    return onSnapshot(
      collection(db, 'users', uid, 'tests'),
      (snap) => {
        if (!snap.empty) {
          const items = sortByDateDesc(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                ...(data as TestAttempt),
                id: d.id,
                createdAt: toIsoString(data.createdAt),
                updatedAt: toIsoString(data.updatedAt),
              };
            })
          );
          safeWriteLocal(KEYS.TESTS, items);
          onUpdate(items);
        }
      },
      (err) => {
        reportFirestoreError(err, 'subscribeTests');
      }
    );
  } catch (err) {
    reportFirestoreError(err, 'subscribeTests:init');
    return () => {};
  }
}

export async function saveTestRecord(
  attempt: TestAttempt,
  uid?: string
): Promise<TestAttempt[]> {
  const current = safeReadLocal<TestAttempt[]>(KEYS.TESTS, SEEDED_TESTS);
  const next = [attempt, ...current.filter((t) => t.id !== attempt.id)];
  safeWriteLocal(KEYS.TESTS, next);

  if (uid && uid.trim()) {
    const { db } = getFirebaseClient();
    if (db) {
      try {
        await setDoc(
          doc(db, 'users', uid, 'tests', attempt.id),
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
            updatedAt: Timestamp.now(),
            createdAt: Timestamp.fromDate(new Date(attempt.createdAt)),
          },
          { merge: true }
        );
      } catch (err) {
        reportFirestoreError(err, 'saveTestRecord');
      }
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* 4. Question Bank                                                           */
/* -------------------------------------------------------------------------- */
export async function loadQuestionBank(uid?: string): Promise<Question[]> {
  const local = safeReadLocal<Question[]>(
    KEYS.QBANK,
    VERIFIED_PYQ_FALLBACK_PACK.slice(0, 6)
  );
  if (!uid || !uid.trim()) return local;

  const { db } = getFirebaseClient();
  if (!db) return local;

  try {
    const snap = await getDocs(collection(db, 'users', uid, 'questionBank'));
    if (!snap.empty) {
      const items = sortByDateDesc(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            ...(data as Question),
            id: d.id,
            createdAt: toIsoString(data.createdAt),
          };
        })
      );
      safeWriteLocal(KEYS.QBANK, items);
      return items;
    }
  } catch (err) {
    reportFirestoreError(err, 'loadQuestionBank');
  }
  return local;
}

export async function saveQuestionsToBank(
  questions: Question[],
  uid?: string
): Promise<Question[]> {
  const current = safeReadLocal<Question[]>(
    KEYS.QBANK,
    VERIFIED_PYQ_FALLBACK_PACK.slice(0, 6)
  );
  const map = new Map<string, Question>();
  [...questions, ...current].forEach((q) => {
    map.set(q.id, { ...q, createdAt: q.createdAt || new Date().toISOString() });
  });
  const merged = Array.from(map.values()).slice(0, 250);
  safeWriteLocal(KEYS.QBANK, merged);

  if (uid && uid.trim()) {
    const { db } = getFirebaseClient();
    if (db) {
      await Promise.all(
        questions.slice(0, 15).map(async (q) => {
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
              createdAt: Timestamp.now(),
            };
            if (q.options) payload.options = q.options;
            if (q.natRange) payload.natRange = q.natRange;
            if (q.mermaidCode) payload.mermaidCode = q.mermaidCode.slice(0, 4000);
            if (q.year) payload.year = q.year;
            if (q.paperSet) payload.paperSet = q.paperSet;
            if (q.questionNumber) payload.questionNumber = q.questionNumber;

            await setDoc(doc(db, 'users', uid, 'questionBank', q.id), payload, {
              merge: true,
            });
          } catch (err) {
            reportFirestoreError(err, 'saveQuestionsToBank');
          }
        })
      );
    }
  }
  return merged;
}

/* -------------------------------------------------------------------------- */
/* 5. Persistent Chats & Messages                                             */
/* -------------------------------------------------------------------------- */
export async function loadChatThreads(uid?: string): Promise<ChatThread[]> {
  const local = safeReadLocal<ChatThread[]>(KEYS.CHATS, []);
  if (!uid || !uid.trim()) return local;

  const { db } = getFirebaseClient();
  if (!db) return local;

  try {
    const snap = await getDocs(collection(db, 'users', uid, 'chats'));
    if (!snap.empty) {
      const threads = sortByDateDesc(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || 'GATE Doubt'),
            skillId: String(data.skillId || 'air10-academy'),
            subject: String(data.subject || 'GATE CSE 2027'),
            messageCount: Number(data.messageCount || 0),
            lastMessagePreview: String(data.lastMessagePreview || ''),
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        })
      );
      safeWriteLocal(KEYS.CHATS, threads);
      return threads;
    }
  } catch (err) {
    reportFirestoreError(err, 'loadChatThreads');
  }
  return local;
}

export async function loadChatMessages(
  chatId: string,
  uid?: string
): Promise<ChatMessage[]> {
  const local = safeReadLocal<ChatMessage[]>(`${KEYS.MESSAGES_PREFIX}${chatId}`, []);
  if (!uid || !uid.trim()) return local;

  const { db } = getFirebaseClient();
  if (!db) return local;

  try {
    const snap = await getDocs(
      collection(db, 'users', uid, 'chats', chatId, 'messages')
    );
    if (!snap.empty) {
      const msgs = sortByDateAsc(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            ...(data as ChatMessage),
            id: d.id,
            createdAt: toIsoString(data.createdAt),
          };
        })
      );
      safeWriteLocal(`${KEYS.MESSAGES_PREFIX}${chatId}`, msgs);
      return msgs;
    }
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
    const { db } = getFirebaseClient();
    if (db) {
      try {
        await setDoc(
          doc(db, 'users', uid, 'chats', thread.id),
          {
            title: thread.title.slice(0, 120),
            skillId: thread.skillId.slice(0, 80),
            subject: thread.subject.slice(0, 80),
            messageCount: allMessages.length,
            lastMessagePreview: thread.lastMessagePreview.slice(0, 200),
            updatedAt: Timestamp.now(),
            createdAt: Timestamp.now(),
          },
          { merge: true }
        );

        await Promise.all(
          newMessages.map(async (m) => {
            const payload: Record<string, unknown> = {
              role: m.role,
              content: (m.content || ' ').slice(0, 20000),
              createdAt: Timestamp.fromDate(new Date(m.createdAt)),
            };
            if (m.trapAlert) payload.trapAlert = m.trapAlert.slice(0, 3000);
            if (m.formulaBlock) payload.formulaBlock = m.formulaBlock.slice(0, 4000);
            if (m.shortcutLabel) payload.shortcutLabel = m.shortcutLabel.slice(0, 200);
            if (m.syllabusTag) payload.syllabusTag = m.syllabusTag.slice(0, 120);
            if (m.revisionNote) payload.revisionNote = m.revisionNote.slice(0, 3000);
            if (m.mermaidCode) payload.mermaidCode = m.mermaidCode.slice(0, 4000);
            if (m.skillName) payload.skillName = m.skillName.slice(0, 100);
            if (m.imageDataUrl && m.imageDataUrl.length < 180000) {
              payload.imageDataUrl = m.imageDataUrl;
            }
            await setDoc(
              doc(db, 'users', uid, 'chats', thread.id, 'messages', m.id),
              payload
            );
          })
        );
      } catch (err) {
        reportFirestoreError(err, 'persistChatTurn');
      }
    }
  }
  return nextThreads;
}

/* -------------------------------------------------------------------------- */
/* 6. Saved Notes / Traps / Formula Sheets                                    */
/* -------------------------------------------------------------------------- */
export async function loadNotes(uid?: string): Promise<SavedNote[]> {
  const local = safeReadLocal<SavedNote[]>(KEYS.NOTES, SEEDED_NOTES);
  if (!uid || !uid.trim()) return local;

  const { db } = getFirebaseClient();
  if (!db) return local;

  try {
    const snap = await getDocs(collection(db, 'users', uid, 'notes'));
    if (!snap.empty) {
      const notes = sortByDateDesc(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || 'Note'),
            category: (data.category || 'Note') as SavedNote['category'],
            subject: String(data.subject || 'General'),
            topic: String(data.topic || 'Core'),
            content: String(data.content || ''),
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        })
      );
      safeWriteLocal(KEYS.NOTES, notes);
      return notes;
    }
  } catch (err) {
    reportFirestoreError(err, 'loadNotes');
  }
  return local;
}

export async function saveNote(note: SavedNote, uid?: string): Promise<SavedNote[]> {
  const current = safeReadLocal<SavedNote[]>(KEYS.NOTES, SEEDED_NOTES);
  const next = [note, ...current.filter((n) => n.id !== note.id)];
  safeWriteLocal(KEYS.NOTES, next);

  if (uid && uid.trim()) {
    const { db } = getFirebaseClient();
    if (db) {
      try {
        await setDoc(
          doc(db, 'users', uid, 'notes', note.id),
          {
            title: note.title.slice(0, 160),
            category: note.category,
            subject: note.subject.slice(0, 100),
            topic: note.topic.slice(0, 120),
            content: note.content.slice(0, 15000),
            createdAt: Timestamp.fromDate(new Date(note.createdAt)),
            updatedAt: Timestamp.now(),
          },
          { merge: true }
        );
      } catch (err) {
        reportFirestoreError(err, 'saveNote');
      }
    }
  }
  return next;
}

export async function deleteNote(noteId: string, uid?: string): Promise<SavedNote[]> {
  const current = safeReadLocal<SavedNote[]>(KEYS.NOTES, SEEDED_NOTES);
  const next = current.filter((n) => n.id !== noteId);
  safeWriteLocal(KEYS.NOTES, next);

  if (uid && uid.trim()) {
    const { db } = getFirebaseClient();
    if (db) {
      try {
        await deleteDoc(doc(db, 'users', uid, 'notes', noteId));
      } catch (err) {
        reportFirestoreError(err, 'deleteNote');
      }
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

  const { db } = getFirebaseClient();
  if (!db) return [...DEFAULT_SKILLS, ...localCustom];

  try {
    const snap = await getDocs(collection(db, 'users', uid, 'skills'));
    if (!snap.empty) {
      const custom: AISkill[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || 'Custom Skill'),
          description: String(data.description || 'Custom AI prompt skill'),
          prompt: String(data.prompt || ''),
          colorTone: (data.colorTone || 'ice') as SkillColorTone,
          isCustom: true,
        };
      });
      safeWriteLocal(KEYS.SKILLS, custom);
      return [...DEFAULT_SKILLS, ...custom];
    }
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
    const { db } = getFirebaseClient();
    if (db) {
      try {
        await setDoc(doc(db, 'users', uid, 'skills', newSkill.id), {
          name: newSkill.name.slice(0, 80),
          description: newSkill.description.slice(0, 200),
          prompt: newSkill.prompt.slice(0, 4000),
          colorTone: newSkill.colorTone,
          createdAt: Timestamp.now(),
        });
      } catch (err) {
        reportFirestoreError(err, 'saveCustomSkill');
      }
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
  const local = safeReadLocal<Record<string, PyqSolution>>(KEYS.PYQ_SOLUTIONS, {});
  if (!uid || !uid.trim()) return local;

  const { db } = getFirebaseClient();
  if (!db) return local;

  try {
    const snap = await getDocs(collection(db, 'users', uid, 'pyqSolutions'));
    if (!snap.empty) {
      const merged: Record<string, PyqSolution> = { ...local };
      snap.docs.forEach((d) => {
        const data = d.data() as PyqSolution;
        merged[d.id] = {
          ...data,
          pyqId: d.id,
          solvedAt: toIsoString(data.solvedAt),
        };
      });
      safeWriteLocal(KEYS.PYQ_SOLUTIONS, merged);
      return merged;
    }
  } catch (err) {
    reportFirestoreError(err, 'loadPyqSolutions');
  }
  return local;
}

export async function savePyqSolution(
  solution: PyqSolution,
  uid?: string
): Promise<Record<string, PyqSolution>> {
  const current = safeReadLocal<Record<string, PyqSolution>>(KEYS.PYQ_SOLUTIONS, {});
  const next = { ...current, [solution.pyqId]: solution };
  safeWriteLocal(KEYS.PYQ_SOLUTIONS, next);

  if (uid && uid.trim()) {
    const { db } = getFirebaseClient();
    if (db) {
      try {
        await setDoc(
          doc(db, 'users', uid, 'pyqSolutions', solution.pyqId),
          {
            ...solution,
            updatedAt: Timestamp.now(),
          },
          { merge: true }
        );
      } catch (err) {
        reportFirestoreError(err, 'savePyqSolution');
      }
    }
  }
  return next;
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
    const { db } = getFirebaseClient();
    if (db) {
      try {
        await deleteDoc(doc(db, 'users', uid, 'skills', skillId));
      } catch (err) {
        reportFirestoreError(err, 'deleteCustomSkill');
      }
    }
  }
  return [...DEFAULT_SKILLS, ...nextCustom];
}
