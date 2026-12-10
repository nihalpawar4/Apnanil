import { invalidateStudentMemoryCache } from '@/lib/aiMemoryContext';
import { getAdminDb, isAdminConfigured } from '@/lib/firebaseAdmin';
import {
  GATE_CSE_2027_TEXTBOOKS_PREFIX,
  IITM_2027_CALC_PREFIX,
} from '@/lib/gateElitePrompts';
import { callSubqChatCompletion, hasSubqApiKey } from '@/lib/subqClient';
import { SavedNote, ScheduledTask } from '@/types';

const STATIC_SCHEDULE_NOTES_PROMPT = `You are ApnaNil, IIT Madras GATE CSE 2027 Mentor.
${GATE_CSE_2027_TEXTBOOKS_PREFIX}
${IITM_2027_CALC_PREFIX}
Generate crisp, exam-ready structured revision notes for GATE CSE 2027 in Markdown + KaTeX ($...$, $$...$$).
Include:
1. Core Concepts & Standard Textbook Invariants
2. Must-Know Formulas & Corner Cases
3. Classic IIT Madras Traps & Quick Numerical Triggers
Keep prose clear, tight, mathematically accurate, and free of filler.`;

export interface RunScheduledTaskResult {
  ok: boolean;
  status: number;
  task?: ScheduledTask;
  noteCreated?: SavedNote;
  alreadyCompleted?: boolean;
  alreadyRunning?: boolean;
  notDueYet?: boolean;
  delegateTest?: boolean;
  error?: string;
}

function normalizeTaskDoc(
  docId: string,
  raw: Record<string, unknown>
): ScheduledTask {
  const rawType = String(raw.taskType || 'revision_notes');
  const taskType =
    rawType === 'generate_test' || rawType === 'reminder'
      ? rawType
      : 'revision_notes';
  const rawStatus = String(raw.status || 'pending');
  const status =
    rawStatus === 'running' || rawStatus === 'completed' || rawStatus === 'failed'
      ? rawStatus
      : 'pending';

  return {
    id: String(raw.id || docId),
    title: String(raw.title || 'Scheduled GATE Task'),
    taskType,
    subject: String(raw.subject || 'GATE CSE'),
    topic: String(raw.topic || 'Core Revision'),
    instructions: String(raw.instructions || ''),
    questionCount:
      typeof raw.questionCount === 'number' ? raw.questionCount : undefined,
    scheduledFor: String(raw.scheduledFor || ''),
    status,
    resultContent:
      typeof raw.resultContent === 'string' ? raw.resultContent : undefined,
    resultTestId:
      typeof raw.resultTestId === 'string' ? raw.resultTestId : undefined,
    vaultItemId:
      typeof raw.vaultItemId === 'string' ? raw.vaultItemId : undefined,
    error: typeof raw.error === 'string' ? raw.error : undefined,
    createdAt: String(raw.createdAt || ''),
    completedAt:
      typeof raw.completedAt === 'string' ? raw.completedAt : undefined,
    notified: Boolean(raw.notified),
  };
}

/**
 * Atomically claims a due scheduled task via Firestore transaction and executes
 * server-side preparation (`revision_notes` or `reminder`) or signals client test run (`generate_test`).
 */
export async function claimAndExecuteScheduledTask(params: {
  uid: string;
  taskId: string;
  force?: boolean;
}): Promise<RunScheduledTaskResult> {
  const { uid, taskId, force = false } = params;
  if (!uid || !taskId) {
    return { ok: false, status: 400, error: 'uid and taskId are required' };
  }
  if (!isAdminConfigured()) {
    return { ok: false, status: 503, error: 'Firebase Admin not configured' };
  }

  const db = getAdminDb();
  const taskRef = db.doc(`users/${uid}/scheduled_tasks/${taskId}`);
  const nowIso = new Date().toISOString();

  type ClaimVerdict =
    | { kind: 'missing' }
    | { kind: 'already_completed'; task: ScheduledTask }
    | { kind: 'already_running'; task: ScheduledTask }
    | { kind: 'not_due'; task: ScheduledTask }
    | { kind: 'claimed'; task: ScheduledTask };

  const claim = await db.runTransaction<ClaimVerdict>(async (tx) => {
    const snap = await tx.get(taskRef);
    if (!snap.exists) {
      return { kind: 'missing' };
    }
    const raw = (snap.data() || {}) as Record<string, unknown>;
    const task = normalizeTaskDoc(snap.id, raw);

    if (task.status === 'completed') {
      return { kind: 'already_completed', task };
    }

    const updatedMs = Date.parse(String(raw.updatedAt || task.createdAt || ''));
    if (
      task.status === 'running' &&
      !Number.isNaN(updatedMs) &&
      Date.now() - updatedMs < 120000
    ) {
      return { kind: 'already_running', task };
    }

    const dueMs = Date.parse(task.scheduledFor);
    if (!force && !Number.isNaN(dueMs) && dueMs > Date.now()) {
      return { kind: 'not_due', task };
    }

    const runningTask: ScheduledTask = {
      ...task,
      status: 'running',
      error: undefined,
    };
    tx.set(
      taskRef,
      {
        status: 'running',
        error: '',
        updatedAt: nowIso,
      },
      { merge: true }
    );
    return { kind: 'claimed', task: runningTask };
  });

  if (claim.kind === 'missing') {
    return { ok: false, status: 404, error: 'Scheduled task not found' };
  }
  if (claim.kind === 'already_completed') {
    return {
      ok: true,
      status: 200,
      alreadyCompleted: true,
      task: claim.task,
    };
  }
  if (claim.kind === 'already_running') {
    return {
      ok: true,
      status: 200,
      alreadyRunning: true,
      task: claim.task,
    };
  }
  if (claim.kind === 'not_due') {
    return {
      ok: true,
      status: 200,
      notDueYet: true,
      task: claim.task,
    };
  }

  const task = claim.task;

  if (task.taskType === 'generate_test') {
    return {
      ok: true,
      status: 200,
      delegateTest: true,
      task,
    };
  }

  if (task.taskType === 'reminder') {
    const completedAt = new Date().toISOString();
    const completedTask: ScheduledTask = {
      ...task,
      status: 'completed',
      resultContent:
        task.instructions || `Scheduled study reminder: ${task.title} (${task.subject})`,
      completedAt,
      notified: false,
    };
    await taskRef.set(
      {
        status: 'completed',
        resultContent: completedTask.resultContent,
        completedAt,
        notified: false,
        updatedAt: completedAt,
      },
      { merge: true }
    );
    invalidateStudentMemoryCache(uid);
    return {
      ok: true,
      status: 200,
      task: completedTask,
    };
  }

  // Execute revision_notes via SubQ (subq-savant-1.4, reasoning_effort='low')
  if (!hasSubqApiKey()) {
    const errMsg = 'SUBQ_API_KEY not configured on server.';
    await taskRef.set(
      { status: 'failed', error: errMsg, updatedAt: new Date().toISOString() },
      { merge: true }
    );
    return { ok: false, status: 503, error: errMsg };
  }

  const userPrompt = `Prepare scheduled GATE CSE 2027 revision notes:
Title: ${task.title}
Subject: ${task.subject}
Topic: ${task.topic}
Instructions: ${task.instructions || 'Concise, textbook-accurate GATE CSE revision notes with formulas, corner cases, and traps.'}
Output clean Markdown with KaTeX math directly (no JSON wrapper).`;

  const subqRes = await callSubqChatCompletion({
    systemPrompt: STATIC_SCHEDULE_NOTES_PROMPT,
    userPrompt,
    reasoningEffort: 'low',
    timeoutMs: 42000,
    stream: true,
  });

  if (!subqRes.ok || !subqRes.content.trim()) {
    const errMsg = subqRes.error || 'Failed to prepare scheduled revision notes';
    await taskRef.set(
      { status: 'failed', error: errMsg, updatedAt: new Date().toISOString() },
      { merge: true }
    );
    return { ok: false, status: subqRes.status || 502, error: errMsg };
  }

  const completedAt = new Date().toISOString();
  const resultContent = subqRes.content.trim().slice(0, 18000);
  const vaultItemId = `sched-note-${task.id}`;

  const noteRecord: SavedNote = {
    id: vaultItemId,
    title: `${task.title}`,
    category: 'Note',
    subject: task.subject || 'GATE CSE',
    topic: `Scheduled Notes • ${task.topic || task.subject}`,
    content: resultContent,
    createdAt: completedAt,
    updatedAt: completedAt,
  };

  await Promise.all([
    db.doc(`users/${uid}/notes/${vaultItemId}`).set(noteRecord, { merge: true }),
    taskRef.set(
      {
        status: 'completed',
        resultContent,
        vaultItemId,
        completedAt,
        notified: false,
        error: '',
        updatedAt: completedAt,
      },
      { merge: true }
    ),
  ]);

  invalidateStudentMemoryCache(uid);

  const completedTask: ScheduledTask = {
    ...task,
    status: 'completed',
    resultContent,
    vaultItemId,
    completedAt,
    notified: false,
  };

  return {
    ok: true,
    status: 200,
    task: completedTask,
    noteCreated: noteRecord,
  };
}
