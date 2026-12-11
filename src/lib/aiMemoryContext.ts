import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import { getAdminDb, isAdminConfigured } from '@/lib/firebaseAdmin';
import { normalizeQuestionStem } from '@/lib/questionDedupe';
import {
  hasAttemptedQuestion,
  isKeyPendingQuestion,
  isQuestionCorrect,
} from '@/lib/scoring';
import {
  AiMemoryDocument,
  AiMemorySessionSummary,
  CompletedPyqRecord,
  InstinctSessionRecord,
  MasteryStage,
  Question,
  SavedNote,
  ScheduledTask,
  TestAttempt,
} from '@/types';

export interface StudentLiveMemorySnapshot {
  formattedPromptBlock: string;
  hasAnyActivity: boolean;
  testsCompleted: number;
  savedTraps: number;
  memoryFactsCount: number;
  recentSessionsCount: number;
  weakestSubjects: string[];
}

interface CachedMemoryEntry {
  expiresAt: number;
  snapshot: StudentLiveMemorySnapshot;
}

const CACHE_TTL_MS = 90000;
const FIRESTORE_TIMEOUT_MS = 1500;
const MAX_FACTS = 25;
const MAX_SESSIONS = 8;

const memoryCache = new Map<string, CachedMemoryEntry>();

export function invalidateStudentMemoryCache(uid: string): void {
  if (!uid) return;
  memoryCache.delete(uid);
}

function emptyMemoryDoc(): AiMemoryDocument {
  return {
    facts: [],
    recentSessions: [],
    lastStudyGoal: '',
    updatedAt: '',
  };
}

export function formatLiveIstClockContext(nowDate = new Date()): {
  readableIst: string;
  todayIsoDate: string;
  tomorrowIsoDate: string;
} {
  const readableIst = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(nowDate);

  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todayIsoDate = dateFmt.format(nowDate);
  const tomorrowIsoDate = dateFmt.format(
    new Date(nowDate.getTime() + 24 * 60 * 60 * 1000)
  );
  return { readableIst, todayIsoDate, tomorrowIsoDate };
}

function formatIstShort(iso?: string): string {
  if (!iso) return 'Scheduled';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return String(iso).slice(0, 16);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(ms));
}

function toShortDate(iso?: string): string {
  if (!iso) return new Date().toISOString().slice(0, 10);
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return String(iso).slice(0, 10);
  return new Date(parsed).toISOString().slice(0, 10);
}

function cleanLine(val: unknown, maxLen = 110): string {
  return String(val || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Computes normalized student telemetry & cross-session memory snapshot.
 * Exported as pure helper so both live Firestore and unit tests can run it deterministically.
 */
export function buildStudentMemorySnapshotFromRecords(params: {
  profileData?: Record<string, unknown> | null;
  tests: TestAttempt[];
  notes: SavedNote[];
  questionBank: Question[];
  syllabusDocs: Array<{ id: string; subtopics?: Record<string, MasteryStage> }>;
  chats: Array<{
    id: string;
    title?: string;
    subject?: string;
    lastMessagePreview?: string;
    summary?: string;
    updatedAt?: string;
  }>;
  aiMemory: AiMemoryDocument;
  completedPyqs?: CompletedPyqRecord[];
  instinctSessions?: InstinctSessionRecord[];
  scheduledTasks?: ScheduledTask[];
}): StudentLiveMemorySnapshot {
  const profile = params.profileData || {};
  const completedTests = [...params.tests]
    .filter((t) => t && t.status !== 'in_progress')
    .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));

  const subjectStats = new Map<string, { correct: number; attempted: number }>();
  const topicStats = new Map<
    string,
    { subject: string; correct: number; attempted: number }
  >();
  const mistakeItems: string[] = [];
  const seenMistakes = new Set<string>();

  for (const test of completedTests) {
    const qs = Array.isArray(test.questions) ? test.questions : [];
    const answers = test.answers || {};
    const mistakeTags = test.mistakeTags || {};

    for (const q of qs) {
      if (!q || isKeyPendingQuestion(q)) continue;
      const ans = answers[q.id];
      if (!hasAttemptedQuestion(ans)) continue;

      const sub = q.subject || test.subject || 'General';
      const top = q.topic || 'Core';
      const correct = isQuestionCorrect(q, ans);

      const sStat = subjectStats.get(sub) || { correct: 0, attempted: 0 };
      sStat.attempted += 1;
      if (correct) sStat.correct += 1;
      subjectStats.set(sub, sStat);

      const tKey = `${sub}::${top}`;
      const tStat = topicStats.get(tKey) || {
        subject: sub,
        correct: 0,
        attempted: 0,
      };
      tStat.attempted += 1;
      if (correct) tStat.correct += 1;
      topicStats.set(tKey, tStat);

      if (!correct && mistakeItems.length < 8) {
        const tag = mistakeTags[q.id] ? ` (${mistakeTags[q.id]})` : '';
        const noteText = cleanLine(q.gateTrap || q.question, 95);
        const dedupeKey = `${sub}|${top}|${noteText.slice(0, 35)}`;
        if (!seenMistakes.has(dedupeKey)) {
          seenMistakes.add(dedupeKey);
          mistakeItems.push(`- [${sub} • ${cleanLine(top, 36)}]${tag} ${noteText}`);
        }
      }
    }
  }

  // Include explicit Vault trap / note entries alongside test mistakes (total cap 8)
  const sortedNotes = [...params.notes].sort(
    (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
  );
  const trapNotes = sortedNotes.filter((n) => n.category === 'Trap' || n.category === 'Recall');
  const displayNotes = trapNotes.length > 0 ? trapNotes : sortedNotes;
  for (const n of displayNotes) {
    if (mistakeItems.length >= 8) break;
    const line = `- [${n.subject} • ${cleanLine(n.topic || n.category, 32)}] ${cleanLine(n.title || n.content, 95)}`;
    if (!seenMistakes.has(line.slice(0, 40))) {
      seenMistakes.add(line.slice(0, 40));
      mistakeItems.push(line);
    }
  }

  const rankedSubjects = Array.from(subjectStats.entries())
    .map(([sub, st]) => ({
      sub,
      correct: st.correct,
      attempted: st.attempted,
      pct: Math.round((st.correct / Math.max(1, st.attempted)) * 100),
    }))
    .sort((a, b) => a.pct - b.pct || b.attempted - a.attempted);

  const rankedTopics = Array.from(topicStats.entries())
    .map(([k, st]) => ({
      topic: k.split('::')[1] || k,
      subject: st.subject,
      correct: st.correct,
      attempted: st.attempted,
      pct: Math.round((st.correct / Math.max(1, st.attempted)) * 100),
    }))
    .sort((a, b) => a.pct - b.pct || b.attempted - a.attempted);

  // Syllabus mastery %
  const totalSyllabusTopics = GATE_CSE_2027_SUBJECTS.reduce(
    (sum, s) => sum + s.topics.length,
    0
  );
  let touchedSubtopics = 0;
  let weightedPoints = 0;
  for (const doc of params.syllabusDocs) {
    const subs = doc.subtopics || {};
    for (const stage of Object.values(subs)) {
      if (!stage || stage === 'Not Started') continue;
      touchedSubtopics++;
      if (stage === 'Mastered') weightedPoints += 1;
      else if (stage === 'Revision' || stage === 'Advanced') weightedPoints += 0.75;
      else weightedPoints += 0.4;
    }
  }
  const syllabusPct =
    totalSyllabusTopics > 0
      ? Math.round((weightedPoints / totalSyllabusTopics) * 100)
      : 0;

  // Profile metrics
  const completedPyqsList = Array.isArray(params.completedPyqs)
    ? params.completedPyqs
    : [];
  const legacySolvedIds = Array.isArray(profile.solvedPyqIds)
    ? (profile.solvedPyqIds as string[]).filter(Boolean)
    : [];
  const mergedSolvedPyqs = new Set<string>([
    ...legacySolvedIds,
    ...completedPyqsList.map((p) => p.pyqId).filter(Boolean),
  ]);
  const solvedPyqCount = mergedSolvedPyqs.size;
  const declaredWeak = Array.isArray(profile.weakSubjects)
    ? (profile.weakSubjects as string[]).filter(Boolean)
    : [];
  const sprintDay = Number(profile.sprintDay) || 1;
  const streakCount = Number(profile.streakCount) || 0;
  const focusSubject = String(profile.focusSubject || 'Not set');
  const targetRank = String(profile.targetRank || 'AIR 1–10');

  // Recent 5 completed tests
  const recentTestsSummary = completedTests.slice(0, 5).map((t) => {
    const dt = toShortDate(t.createdAt);
    return `[${dt}] ${cleanLine(t.title, 40)} (${t.score}/${t.maxScore}, ${Math.round(t.accuracy)}%)`;
  });

  // Weak PYQ subjects inferred from notes/bank/profile if tests empty
  const bookmarkedPyqSubjects = new Map<string, number>();
  for (const q of params.questionBank) {
    if (q.source === 'VERIFIED_PYQ' && q.bookmarked) {
      bookmarkedPyqSubjects.set(
        q.subject,
        (bookmarkedPyqSubjects.get(q.subject) || 0) + 1
      );
    }
  }

  const facts = Array.isArray(params.aiMemory?.facts)
    ? params.aiMemory.facts.slice(0, MAX_FACTS)
    : [];
  const recentSessions = Array.isArray(params.aiMemory?.recentSessions)
    ? params.aiMemory.recentSessions.slice(0, MAX_SESSIONS)
    : [];

  // Merge recentSessions from aiMemory + chat thread summaries/previews for last 6 sessions
  const sessionLines: string[] = [];
  const seenChatIds = new Set<string>();
  for (const s of recentSessions) {
    if (sessionLines.length >= 6) break;
    if (s.chatId) seenChatIds.add(s.chatId);
    sessionLines.push(
      `- [${s.date}] ${cleanLine(s.topic, 35)}: ${cleanLine(s.summary, 110)}${
        s.unresolvedDoubt ? ` (Open doubt: ${cleanLine(s.unresolvedDoubt, 50)})` : ''
      }`
    );
  }
  const sortedChats = [...params.chats].sort(
    (a, b) => Date.parse(b.updatedAt || '') - Date.parse(a.updatedAt || '')
  );
  for (const c of sortedChats) {
    if (sessionLines.length >= 6) break;
    if (seenChatIds.has(c.id)) continue;
    const summaryText = cleanLine(c.summary || c.lastMessagePreview, 100);
    if (!summaryText) continue;
    sessionLines.push(
      `- [${toShortDate(c.updatedAt)}] ${cleanLine(c.title, 42)}: ${summaryText}`
    );
  }

  const allScheduledTasks = [...(params.scheduledTasks || [])].sort(
    (a, b) => Date.parse(a.scheduledFor || '') - Date.parse(b.scheduledFor || '')
  );
  const activeOrRecentTasks = allScheduledTasks
    .filter(
      (t) =>
        t.status === 'pending' ||
        t.status === 'running' ||
        t.status === 'completed'
    )
    .slice(0, 8);

  const lines: string[] = [];
  lines.push(
    `Telemetry: Day ${sprintDay}/50 | Streak: ${streakCount}d | Target: ${targetRank} | Focus: ${focusSubject} | Completed Tests: ${completedTests.length} | Solved PYQs: ${solvedPyqCount} | Syllabus Mastery: ${syllabusPct}% (${touchedSubtopics}/${totalSyllabusTopics} topics active)`
  );

  if (rankedSubjects.length > 0) {
    lines.push(
      `Weakest Subjects (lowest accuracy first): ${rankedSubjects
        .slice(0, 6)
        .map((r) => `${r.sub} ${r.pct}% (${r.correct}/${r.attempted})`)
        .join(', ')}`
    );
  } else if (declaredWeak.length > 0) {
    lines.push(`Self-declared Weak Subjects: ${declaredWeak.join(', ')}`);
  }

  if (rankedTopics.length > 0) {
    lines.push(
      `Weakest Topics: ${rankedTopics
        .slice(0, 5)
        .map((r) => `${r.topic} (${r.subject}) ${r.pct}% [${r.correct}/${r.attempted}]`)
        .join(', ')}`
    );
  }

  if (bookmarkedPyqSubjects.size > 0) {
    const pyqBreakdown = Array.from(bookmarkedPyqSubjects.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([sub, cnt]) => `${sub} (${cnt})`)
      .join(', ');
    lines.push(`Bookmarked PYQ Focus: ${pyqBreakdown}`);
  }

  const instinctSessionsList = Array.isArray(params.instinctSessions)
    ? params.instinctSessions
    : [];
  if (instinctSessionsList.length > 0) {
    const avgInstinctAcc = Math.round(
      instinctSessionsList.reduce(
        (sum, s) => sum + (Number(s.instinctAccuracyPct) || 0),
        0
      ) / instinctSessionsList.length
    );
    const totalMinSaved =
      Math.round(
        instinctSessionsList.reduce(
          (sum, s) => sum + (Number(s.estimatedMinutesSaved) || 0),
          0
        ) * 10
      ) / 10;
    const totalOver = instinctSessionsList.reduce(
      (sum, s) => sum + (Number(s.overCommitCount) || 0),
      0
    );
    const totalCautious = instinctSessionsList.reduce(
      (sum, s) => sum + (Number(s.tooCautiousCount) || 0),
      0
    );
    const tendency =
      totalOver > totalCautious
        ? `tends to over-commit on slow traps (${totalOver}x)`
        : totalCautious > totalOver
          ? `tends to be too cautious / skip solvable Qs (${totalCautious}x)`
          : 'balanced Round-1 judgment';
    lines.push(
      `Instinct Drills (${instinctSessionsList.length}): ${avgInstinctAcc}% avg accuracy, ${totalMinSaved >= 0 ? `+${totalMinSaved}` : totalMinSaved}m saved (${tendency})`
    );
  }

  if (completedPyqsList.length > 0) {
    const pyqCorrect = completedPyqsList.filter((p) => p.isCorrect === true).length;
    const pyqWrong = completedPyqsList.filter((p) => p.isCorrect === false).length;
    const pyqManual = completedPyqsList.length - pyqCorrect - pyqWrong;
    const bySub = new Map<string, { total: number; wrong: number }>();
    for (const p of completedPyqsList) {
      const sub = p.subject || 'General';
      const cur = bySub.get(sub) || { total: 0, wrong: 0 };
      cur.total += 1;
      if (p.isCorrect === false) cur.wrong += 1;
      bySub.set(sub, cur);
    }
    const topSubs = Array.from(bySub.entries())
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, 4)
      .map(
        ([sub, st]) =>
          `${sub} (${st.total}${st.wrong > 0 ? `, ${st.wrong} wrong` : ''})`
      )
      .join(', ');
    lines.push(
      `Completed PYQs: ${completedPyqsList.length} finished (${pyqCorrect} correct, ${pyqWrong} wrong${
        pyqManual > 0 ? `, ${pyqManual} marked done` : ''
      }${topSubs ? `; Subjects: ${topSubs}` : ''})`
    );
  }

  if (recentTestsSummary.length > 0) {
    lines.push(`Recent Tests (last ${recentTestsSummary.length}): ${recentTestsSummary.join('; ')}`);
  }

  if (mistakeItems.length > 0) {
    lines.push('Active Mistakes & Vault Traps:');
    lines.push(...mistakeItems.slice(0, 6));
  }

  if (params.aiMemory?.lastStudyGoal?.trim()) {
    lines.push(`Active Study Goal: ${cleanLine(params.aiMemory.lastStudyGoal, 140)}`);
  }

  if (activeOrRecentTasks.length > 0) {
    lines.push(`Scheduled Tasks (${activeOrRecentTasks.length}):`);
    for (const t of activeOrRecentTasks) {
      const readyArtifact =
        t.status === 'completed'
          ? t.resultTestId
            ? ` | Test ready (id=${t.resultTestId})`
            : ' | Ready'
          : '';
      lines.push(
        `- [${t.status.toUpperCase()} @ ${formatIstShort(t.scheduledFor)} IST] ${cleanLine(t.title, 55)} (${t.taskType}, ${t.subject})${readyArtifact}`
      );
    }
  }

  if (facts.length > 0) {
    lines.push(`Persistent Student Memory (${facts.length}):`);
    facts.slice(0, 18).forEach((f) => lines.push(`- ${cleanLine(f, 125)}`));
  }

  if (sessionLines.length > 0) {
    lines.push(`Recent Chat Sessions (${sessionLines.length}):`);
    sessionLines.slice(0, 6).forEach((s) => lines.push(s));
  }

  // Keep snapshot compact & fast (~750-850 tokens) without truncating Scheduled Tasks / Memory
  const formattedPromptBlock = lines.join('\n').slice(0, 3200);
  const savedTraps = mistakeItems.length;
  const hasAnyActivity =
    completedTests.length > 0 ||
    savedTraps > 0 ||
    facts.length > 0 ||
    solvedPyqCount > 0 ||
    completedPyqsList.length > 0 ||
    instinctSessionsList.length > 0 ||
    touchedSubtopics > 0 ||
    activeOrRecentTasks.length > 0 ||
    sessionLines.length > 0;

  return {
    formattedPromptBlock,
    hasAnyActivity,
    testsCompleted: completedTests.length,
    savedTraps,
    memoryFactsCount: facts.length,
    recentSessionsCount: sessionLines.length,
    weakestSubjects:
      rankedSubjects.length > 0
        ? rankedSubjects.slice(0, 4).map((s) => s.sub)
        : declaredWeak,
  };
}

export async function loadAiMemoryServer(uid: string): Promise<AiMemoryDocument> {
  if (!uid || !isAdminConfigured()) return emptyMemoryDoc();
  try {
    const db = getAdminDb();
    const snap = await db.doc(`users/${uid}/aiMemory/main`).get();
    if (!snap.exists) return emptyMemoryDoc();
    const d = snap.data() as Record<string, unknown>;
    return {
      facts: Array.isArray(d.facts)
        ? d.facts.map((f) => String(f)).filter(Boolean).slice(0, MAX_FACTS)
        : [],
      recentSessions: Array.isArray(d.recentSessions)
        ? (d.recentSessions as AiMemorySessionSummary[]).slice(0, MAX_SESSIONS)
        : [],
      lastStudyGoal:
        typeof d.lastStudyGoal === 'string' ? d.lastStudyGoal : '',
      updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : '',
    };
  } catch {
    return emptyMemoryDoc();
  }
}

/**
 * Merges newly extracted facts & session summary cleanly into users/{uid}/aiMemory/main
 * with stem deduplication, 25-fact cap, 8-session cap, and cache invalidation.
 */
export async function mergeAndSaveAiMemory(
  uid: string,
  update: {
    newFacts?: string[];
    studyGoal?: string;
    session?: AiMemorySessionSummary;
  }
): Promise<AiMemoryDocument & { savedCount: number }> {
  const existing = await loadAiMemoryServer(uid);
  const existingNorms = new Set(
    (existing.facts || []).map((f) => normalizeQuestionStem(f)).filter(Boolean)
  );
  const mergedFacts: string[] = [];
  const seenStems: string[] = [];

  // Prioritize newly extracted facts at the front, preserving non-duplicate existing ones
  const candidateFacts = [
    ...(update.newFacts || []),
    ...(existing.facts || []),
  ];

  for (const rawFact of candidateFacts) {
    const clean = cleanLine(rawFact, 160);
    if (!clean || clean.length < 6) continue;
    const norm = normalizeQuestionStem(clean);
    if (!norm) continue;
    const isDup = seenStems.some((prev) => {
      if (prev === norm) return true;
      const a = new Set(prev.split(' ').filter((w) => w.length > 2));
      const b = new Set(norm.split(' ').filter((w) => w.length > 2));
      if (a.size === 0 || b.size === 0) return false;
      let inter = 0;
      a.forEach((w) => {
        if (b.has(w)) inter++;
      });
      return inter / (a.size + b.size - inter) >= 0.72;
    });
    if (isDup) continue;
    seenStems.push(norm);
    mergedFacts.push(clean);
    if (mergedFacts.length >= MAX_FACTS) break;
  }

  const newFactCount = mergedFacts.filter((f) => {
    const n = normalizeQuestionStem(f);
    return n && !existingNorms.has(n);
  }).length;

  let recentSessions = [...(existing.recentSessions || [])];
  let sessionChanged = false;
  if (update.session && update.session.chatId) {
    const prevSession = recentSessions.find(
      (s) => s.chatId === update.session!.chatId
    );
    sessionChanged =
      !prevSession ||
      prevSession.summary !== update.session.summary ||
      prevSession.topic !== update.session.topic ||
      (prevSession.unresolvedDoubt || '') !==
        (update.session.unresolvedDoubt || '');
    recentSessions = [
      update.session,
      ...recentSessions.filter((s) => s.chatId !== update.session!.chatId),
    ].slice(0, MAX_SESSIONS);
  }

  const nextGoal = update.studyGoal?.trim()
    ? cleanLine(update.studyGoal, 160)
    : existing.lastStudyGoal || '';
  const goalChanged = nextGoal !== (existing.lastStudyGoal || '');
  const savedCount =
    newFactCount + (goalChanged ? 1 : 0) + (sessionChanged ? 1 : 0);

  const nextDoc: AiMemoryDocument = {
    facts: mergedFacts,
    recentSessions,
    lastStudyGoal: nextGoal,
    updatedAt: savedCount > 0 ? new Date().toISOString() : existing.updatedAt || '',
  };

  if (savedCount > 0 && uid && isAdminConfigured()) {
    const db = getAdminDb();
    await db.doc(`users/${uid}/aiMemory/main`).set(nextDoc, { merge: false });
  }

  return { ...nextDoc, savedCount };
}

/**
 * Loads live telemetry + persistent memory via Firebase Admin SDK in parallel
 * with a strict 1.5s timeout and 30s per-uid in-memory cache.
 */
export async function buildLiveStudentContext(
  uid: string
): Promise<StudentLiveMemorySnapshot> {
  const withLiveClock = (snap: StudentLiveMemorySnapshot): StudentLiveMemorySnapshot => {
    const ist = formatLiveIstClockContext();
    const clockLine = `Current Time: ${ist.readableIst} IST (Asia/Kolkata) | Today: ${ist.todayIsoDate} | Tomorrow: ${ist.tomorrowIsoDate}`;
    return {
      ...snap,
      formattedPromptBlock: `${clockLine}\n${snap.formattedPromptBlock}`,
    };
  };

  if (!uid || !isAdminConfigured()) {
    return withLiveClock(
      buildStudentMemorySnapshotFromRecords({
        profileData: null,
        tests: [],
        notes: [],
        questionBank: [],
        syllabusDocs: [],
        chats: [],
        aiMemory: emptyMemoryDoc(),
        scheduledTasks: [],
      })
    );
  }

  const cached = memoryCache.get(uid);
  if (cached && cached.expiresAt > Date.now()) {
    return withLiveClock(cached.snapshot);
  }

  const fetchPromise = (async (): Promise<StudentLiveMemorySnapshot> => {
    const db = getAdminDb();
    const [
      profileSnap,
      testsSnap,
      notesSnap,
      qbSnap,
      sylSnap,
      memSnap,
      chatsSnap,
      completedPyqsSnap,
      instinctSnap,
      scheduledSnap,
    ] = await Promise.all([
      db.doc(`users/${uid}/profile/main`).get(),
      db
        .collection(`users/${uid}/tests`)
        .select(
          'title',
          'subject',
          'status',
          'score',
          'maxScore',
          'accuracy',
          'createdAt',
          'answers',
          'mistakeTags',
          'questions'
        )
        .limit(15)
        .get(),
      db
        .collection(`users/${uid}/notes`)
        .select('title', 'subject', 'topic', 'category', 'createdAt')
        .limit(20)
        .get(),
      db
        .collection(`users/${uid}/questionBank`)
        .select('subject', 'source', 'bookmarked')
        .limit(40)
        .get(),
      db.collection(`users/${uid}/syllabus`).limit(20).get(),
      db.doc(`users/${uid}/aiMemory/main`).get(),
      db
        .collection(`users/${uid}/chats`)
        .select('title', 'subject', 'lastMessagePreview', 'summary', 'updatedAt')
        .limit(12)
        .get(),
      db
        .collection(`users/${uid}/completedPyqs`)
        .select(
          'pyqId',
          'subject',
          'year',
          'questionType',
          'isCorrect',
          'completedAt',
          'attempts'
        )
        .limit(200)
        .get(),
      db
        .collection(`users/${uid}/instinctSessions`)
        .select(
          'instinctAccuracyPct',
          'estimatedMinutesSaved',
          'overCommitCount',
          'tooCautiousCount'
        )
        .limit(20)
        .get(),
      db
        .collection(`users/${uid}/scheduled_tasks`)
        .select(
          'title',
          'taskType',
          'subject',
          'topic',
          'scheduledFor',
          'status',
          'resultTestId',
          'notified'
        )
        .limit(20)
        .get(),
    ]);

    const profileData = profileSnap.exists
      ? (profileSnap.data() as Record<string, unknown>)
      : null;
    const tests = testsSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<TestAttempt, 'id'>),
    }));
    const notes = notesSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SavedNote, 'id'>),
    }));
    const questionBank = qbSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<Question, 'id'>),
    }));
    const syllabusDocs = sylSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as { subtopics?: Record<string, MasteryStage> }),
    }));
    const chats = chatsSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as {
        title?: string;
        subject?: string;
        lastMessagePreview?: string;
        summary?: string;
        updatedAt?: string;
      }),
    }));
    const rawMem = memSnap.exists
      ? (memSnap.data() as Partial<AiMemoryDocument>)
      : {};
    const aiMemory: AiMemoryDocument = {
      facts: Array.isArray(rawMem.facts)
        ? rawMem.facts.map(String).slice(0, MAX_FACTS)
        : [],
      recentSessions: Array.isArray(rawMem.recentSessions)
        ? (rawMem.recentSessions as AiMemorySessionSummary[]).slice(0, MAX_SESSIONS)
        : [],
      lastStudyGoal:
        typeof rawMem.lastStudyGoal === 'string' ? rawMem.lastStudyGoal : '',
      updatedAt: typeof rawMem.updatedAt === 'string' ? rawMem.updatedAt : '',
    };

    const completedPyqs: CompletedPyqRecord[] = completedPyqsSnap.docs.map((d) => {
      const data = d.data() as Partial<CompletedPyqRecord>;
      return {
        pyqId: String(data.pyqId || d.id),
        subject: String(data.subject || 'General'),
        year: Number(data.year) || 2023,
        questionType: data.questionType || 'MCQ',
        isCorrect: typeof data.isCorrect === 'boolean' ? data.isCorrect : null,
        userAnswer: data.userAnswer,
        completedAt: String(data.completedAt || ''),
        attempts: Math.max(1, Number(data.attempts) || 1),
      };
    });

    const instinctSessions: InstinctSessionRecord[] = instinctSnap.docs.map((d) => {
      const data = d.data() as Partial<InstinctSessionRecord>;
      return {
        id: String(data.id || d.id),
        subject: String(data.subject || 'Mixed GATE CSE'),
        source: data.source === 'ai_iitm' ? 'ai_iitm' : 'gater_pyqs',
        totalCards: Number(data.totalCards) || 0,
        correctCalls: Number(data.correctCalls) || 0,
        instinctAccuracyPct: Number(data.instinctAccuracyPct) || 0,
        trapAvoidancePct: Number(data.trapAvoidancePct) || 0,
        estimatedMinutesSaved: Number(data.estimatedMinutesSaved) || 0,
        overCommitCount: Number(data.overCommitCount) || 0,
        tooCautiousCount: Number(data.tooCautiousCount) || 0,
        timedOutCount: Number(data.timedOutCount) || 0,
        cards: Array.isArray(data.cards) ? data.cards : [],
        createdAt: String(data.createdAt || ''),
      };
    });

    const scheduledTasks: ScheduledTask[] = scheduledSnap.docs.map((d) => {
      const data = d.data() as Partial<ScheduledTask>;
      return {
        id: String(data.id || d.id),
        title: String(data.title || 'Scheduled GATE Task'),
        taskType:
          data.taskType === 'generate_test' || data.taskType === 'reminder'
            ? data.taskType
            : 'revision_notes',
        subject: String(data.subject || 'GATE CSE'),
        topic: String(data.topic || 'Revision'),
        instructions: String(data.instructions || ''),
        questionCount:
          typeof data.questionCount === 'number' ? data.questionCount : undefined,
        scheduledFor: String(data.scheduledFor || ''),
        status:
          data.status === 'running' ||
          data.status === 'completed' ||
          data.status === 'failed'
            ? data.status
            : 'pending',
        resultContent:
          typeof data.resultContent === 'string' ? data.resultContent : undefined,
        resultTestId:
          typeof data.resultTestId === 'string' ? data.resultTestId : undefined,
        vaultItemId:
          typeof data.vaultItemId === 'string' ? data.vaultItemId : undefined,
        createdAt: String(data.createdAt || ''),
        completedAt:
          typeof data.completedAt === 'string' ? data.completedAt : undefined,
        notified: Boolean(data.notified),
      };
    });

    const snapshot = buildStudentMemorySnapshotFromRecords({
      profileData,
      tests,
      notes,
      questionBank,
      syllabusDocs,
      chats,
      aiMemory,
      completedPyqs,
      instinctSessions,
      scheduledTasks,
    });

    memoryCache.set(uid, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      snapshot,
    });
    return withLiveClock(snapshot);
  })();

  const fallbackTimeout = new Promise<StudentLiveMemorySnapshot>((resolve) => {
    setTimeout(() => {
      resolve(
        withLiveClock(
          cached?.snapshot ||
            buildStudentMemorySnapshotFromRecords({
              profileData: null,
              tests: [],
              notes: [],
              questionBank: [],
              syllabusDocs: [],
              chats: [],
              aiMemory: emptyMemoryDoc(),
              scheduledTasks: [],
            })
        )
      );
    }, FIRESTORE_TIMEOUT_MS);
  });

  try {
    return await Promise.race([fetchPromise, fallbackTimeout]);
  } catch {
    return withLiveClock(
      cached?.snapshot ||
        buildStudentMemorySnapshotFromRecords({
          profileData: null,
          tests: [],
          notes: [],
          questionBank: [],
          syllabusDocs: [],
          chats: [],
          aiMemory: emptyMemoryDoc(),
          scheduledTasks: [],
        })
    );
  }
}
