import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, isAdminConfigured } from '@/lib/firebaseAdmin';
import { claimAndExecuteScheduledTask } from '@/lib/scheduledTaskServer';

export const runtime = 'nodejs';
export const maxDuration = 120;
export const dynamic = 'force-dynamic';

interface RunTaskBody {
  taskId?: string;
  force?: boolean;
}

export async function POST(req: NextRequest) {
  try {
    const authHeader =
      req.headers.get('authorization') ||
      req.headers.get('Authorization') ||
      '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!isAdminConfigured()) {
      return NextResponse.json(
        { error: 'Firebase Admin not configured' },
        { status: 503 }
      );
    }
    if (!token) {
      return NextResponse.json(
        { error: 'Missing Firebase auth token' },
        { status: 401 }
      );
    }

    let uid = '';
    try {
      const decoded = await getAdminAuth().verifyIdToken(token);
      uid = decoded.uid;
    } catch {
      return NextResponse.json(
        { error: 'Session expired — refreshing...' },
        { status: 401 }
      );
    }

    const body = (await req.json()) as RunTaskBody;
    const taskId = String(body.taskId || '').trim();
    if (!taskId) {
      return NextResponse.json(
        { error: 'taskId is required' },
        { status: 400 }
      );
    }

    const result = await claimAndExecuteScheduledTask({
      uid,
      taskId,
      force: Boolean(body.force),
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error || 'Failed to execute scheduled task' },
        { status: result.status || 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      task: result.task,
      noteCreated: result.noteCreated,
      alreadyCompleted: result.alreadyCompleted,
      alreadyRunning: result.alreadyRunning,
      notDueYet: result.notDueYet,
      delegateTest: result.delegateTest,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Run task failure' },
      { status: 500 }
    );
  }
}
