import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, isAdminConfigured } from '@/lib/firebaseAdmin';
import { claimAndExecuteScheduledTask } from '@/lib/scheduledTaskServer';

export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const configuredSecret = (process.env.CRON_SECRET || '').trim();
  if (!configuredSecret) {
    return NextResponse.json(
      { error: 'CRON_SECRET not configured on server' },
      { status: 503 }
    );
  }

  const authHeader =
    req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
  const querySecret = req.nextUrl.searchParams.get('secret')?.trim() || '';

  if (bearer !== configuredSecret && querySecret !== configuredSecret) {
    return NextResponse.json({ error: 'Unauthorized cron call' }, { status: 401 });
  }

  if (!isAdminConfigured()) {
    return NextResponse.json(
      { error: 'Firebase Admin not configured' },
      { status: 503 }
    );
  }

  const db = getAdminDb();
  const nowMs = Date.now();
  const dueCandidates: Array<{ uid: string; taskId: string }> = [];

  try {
    // Primary path: collectionGroup query for pending tasks
    const cgSnap = await db
      .collectionGroup('scheduled_tasks')
      .where('status', '==', 'pending')
      .limit(25)
      .get();

    for (const d of cgSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      const taskType = String(data.taskType || 'revision_notes');
      if (taskType !== 'revision_notes' && taskType !== 'reminder') continue;
      const dueMs = Date.parse(String(data.scheduledFor || ''));
      if (Number.isNaN(dueMs) || dueMs > nowMs) continue;
      const parts = d.ref.path.split('/');
      const uid = parts[0] === 'users' && parts[1] ? parts[1] : '';
      if (uid) dueCandidates.push({ uid, taskId: d.id });
    }
  } catch {
    // Safe fallback if collectionGroup index is absent: scan users/*/scheduled_tasks
    const userDocs = await db.collection('users').listDocuments();
    for (const userRef of userDocs.slice(0, 50)) {
      const snap = await userRef
        .collection('scheduled_tasks')
        .where('status', '==', 'pending')
        .get();
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        const taskType = String(data.taskType || 'revision_notes');
        if (taskType !== 'revision_notes' && taskType !== 'reminder') continue;
        const dueMs = Date.parse(String(data.scheduledFor || ''));
        if (Number.isNaN(dueMs) || dueMs > nowMs) continue;
        dueCandidates.push({ uid: userRef.id, taskId: d.id });
        if (dueCandidates.length >= 10) break;
      }
      if (dueCandidates.length >= 10) break;
    }
  }

  const results: Array<{ uid: string; taskId: string; ok: boolean; error?: string }> = [];
  for (const item of dueCandidates.slice(0, 10)) {
    const res = await claimAndExecuteScheduledTask({
      uid: item.uid,
      taskId: item.taskId,
      force: false,
    });
    results.push({
      uid: item.uid,
      taskId: item.taskId,
      ok: res.ok,
      ...(res.error ? { error: res.error } : {}),
    });
  }

  return NextResponse.json({
    ok: true,
    checked: dueCandidates.length,
    processed: results.length,
    results,
  });
}
