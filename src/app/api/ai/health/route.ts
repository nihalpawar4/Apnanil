import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, isAdminConfigured } from '@/lib/firebaseAdmin';
import { pingSubqHealth } from '@/lib/subqClient';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

    if (isAdminConfigured()) {
      if (!token) {
        return NextResponse.json(
          { ok: false, error: 'Missing Firebase auth token' },
          { status: 401 }
        );
      }
      try {
        await getAdminAuth().verifyIdToken(token);
      } catch {
        return NextResponse.json(
          { ok: false, error: 'Invalid or expired Firebase auth token' },
          { status: 401 }
        );
      }
    } else if (!token) {
      return NextResponse.json(
        { ok: false, error: 'Authentication required for diagnostic check' },
        { status: 401 }
      );
    }

    const health = await pingSubqHealth();
    return NextResponse.json(health, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        status: 500,
        latencyMs: 0,
        model: 'subq-savant-1.4',
        keyConfigured: false,
        error: err instanceof Error ? err.message : 'Health diagnostic failed',
      },
      { status: 500 }
    );
  }
}
