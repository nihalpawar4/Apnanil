import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { invalidateStudentMemoryCache } from '@/lib/aiMemoryContext';
import {
  getAdminAuth,
  getAdminDb,
  isAdminConfigured,
} from '@/lib/firebaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MEMORY_INVALIDATING_COLLECTIONS = new Set([
  'aiMemory',
  'scheduled_tasks',
  'tests',
  'notes',
  'syllabus',
  'completedPyqs',
  'profile',
  'instinctSessions',
]);

function shouldInvalidateMemoryCache(path: string): boolean {
  const parts = path.split('/').filter(Boolean);
  const collection = parts[2] || '';
  return MEMORY_INVALIDATING_COLLECTIONS.has(collection);
}

type DbAction =
  | 'getDoc'
  | 'setDoc'
  | 'updateDoc'
  | 'deleteDoc'
  | 'listCollection';

interface DbRequestBody {
  action?: DbAction;
  path?: string;
  data?: Record<string, unknown>;
  merge?: boolean;
  orderByField?: string;
  orderDirection?: 'asc' | 'desc';
  limitCount?: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively converts Firestore Timestamp / Date instances to ISO strings
 * for safe JSON serialization.
 */
function serializeFirestoreValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (Array.isArray(val)) {
    return val.map((item) => serializeFirestoreValue(item));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = serializeFirestoreValue(v);
    }
    return out;
  }
  return val;
}

function serializeDocData(
  data: Record<string, unknown> | undefined
): Record<string, unknown> | null {
  if (!data) return null;
  const serialized = serializeFirestoreValue(data);
  return isPlainObject(serialized) ? serialized : {};
}

/**
 * Strips undefined values deeply because Firestore rejects undefined properties.
 */
function stripUndefinedDeep(val: unknown): unknown {
  if (Array.isArray(val)) {
    return val
      .filter((v) => v !== undefined)
      .map((item) => stripUndefinedDeep(item));
  }
  if (isPlainObject(val)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out;
  }
  return val;
}

function validateOwnerPath(
  rawPath: unknown,
  uid: string,
  expectedKind: 'doc' | 'collection'
): { ok: true; path: string } | { ok: false; status: number; error: string } {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    return { ok: false, status: 400, error: 'INVALID_PATH' };
  }

  const trimmed = rawPath.trim().replace(/^\/+|\/+$/g, '');
  if (trimmed.includes('..') || trimmed.includes('\\') || trimmed.includes('//')) {
    return { ok: false, status: 403, error: 'FORBIDDEN_PATH_TRAVERSAL' };
  }

  const segments = trimmed.split('/').filter(Boolean);
  if (segments.some((s) => s === '.' || s === '..')) {
    return { ok: false, status: 403, error: 'FORBIDDEN_PATH_TRAVERSAL' };
  }

  const normalized = segments.join('/');
  const ownerPrefix = `users/${uid}`;
  if (normalized !== ownerPrefix && !normalized.startsWith(`${ownerPrefix}/`)) {
    return { ok: false, status: 403, error: 'FORBIDDEN_NON_OWNER_PATH' };
  }

  if (expectedKind === 'doc' && (segments.length < 2 || segments.length % 2 !== 0)) {
    return { ok: false, status: 400, error: 'INVALID_DOC_PATH' };
  }
  if (
    expectedKind === 'collection' &&
    (segments.length < 3 || segments.length % 2 !== 1)
  ) {
    return { ok: false, status: 400, error: 'INVALID_COLLECTION_PATH' };
  }

  return { ok: true, path: normalized };
}

function sortItemsSafely(
  items: Array<Record<string, unknown> & { id: string }>,
  orderByField?: string,
  orderDirection: 'asc' | 'desc' = 'desc'
): Array<Record<string, unknown> & { id: string }> {
  if (!orderByField) return items;
  const dir = orderDirection === 'asc' ? 1 : -1;

  return [...items].sort((a, b) => {
    const va = a[orderByField];
    const vb = b[orderByField];

    if (va === vb) return 0;
    if (va === undefined || va === null) return 1;
    if (vb === undefined || vb === null) return -1;

    if (typeof va === 'number' && typeof vb === 'number') {
      return (va - vb) * dir;
    }

    const sa = String(va);
    const sb = String(vb);
    const ta = Date.parse(sa);
    const tb = Date.parse(sb);
    if (!Number.isNaN(ta) && !Number.isNaN(tb)) {
      return (ta - tb) * dir;
    }
    return sa.localeCompare(sb) * dir;
  });
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED_MISSING_BEARER_TOKEN' },
      { status: 401 }
    );
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED_EMPTY_TOKEN' },
      { status: 401 }
    );
  }

  if (!isAdminConfigured()) {
    return NextResponse.json(
      { error: 'ADMIN_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  let uid = '';
  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken);
    uid = decoded.uid;
    if (!uid) {
      return NextResponse.json({ error: 'INVALID_TOKEN_UID' }, { status: 401 });
    }
  } catch {
    return NextResponse.json({ error: 'INVALID_TOKEN' }, { status: 401 });
  }

  let body: DbRequestBody;
  try {
    body = (await req.json()) as DbRequestBody;
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON_BODY' }, { status: 400 });
  }

  const { action, path, data, merge, orderByField, orderDirection, limitCount } =
    body;

  if (!action) {
    return NextResponse.json({ error: 'MISSING_ACTION' }, { status: 400 });
  }

  const db = getAdminDb();

  try {
    if (action === 'getDoc') {
      const check = validateOwnerPath(path, uid, 'doc');
      if (!check.ok) {
        return NextResponse.json({ error: check.error }, { status: check.status });
      }
      const snap = await db.doc(check.path).get();
      return NextResponse.json({
        exists: snap.exists,
        data: snap.exists ? serializeDocData(snap.data()) : null,
      });
    }

    if (action === 'setDoc') {
      const check = validateOwnerPath(path, uid, 'doc');
      if (!check.ok) {
        return NextResponse.json({ error: check.error }, { status: check.status });
      }
      if (!isPlainObject(data)) {
        return NextResponse.json({ error: 'INVALID_DATA_PAYLOAD' }, { status: 400 });
      }

      const cleaned = stripUndefinedDeep(data) as Record<string, unknown>;
      await db.doc(check.path).set(
        {
          ...cleaned,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: merge ?? true }
      );
      if (shouldInvalidateMemoryCache(check.path)) {
        invalidateStudentMemoryCache(uid);
      }
      return NextResponse.json({ ok: true });
    }

    if (action === 'updateDoc') {
      const check = validateOwnerPath(path, uid, 'doc');
      if (!check.ok) {
        return NextResponse.json({ error: check.error }, { status: check.status });
      }
      if (!isPlainObject(data)) {
        return NextResponse.json({ error: 'INVALID_DATA_PAYLOAD' }, { status: 400 });
      }

      const cleaned = stripUndefinedDeep(data) as Record<string, unknown>;
      await db.doc(check.path).update({
        ...cleaned,
        updatedAt: FieldValue.serverTimestamp(),
      });
      if (shouldInvalidateMemoryCache(check.path)) {
        invalidateStudentMemoryCache(uid);
      }
      return NextResponse.json({ ok: true });
    }

    if (action === 'deleteDoc') {
      const check = validateOwnerPath(path, uid, 'doc');
      if (!check.ok) {
        return NextResponse.json({ error: check.error }, { status: check.status });
      }
      await db.doc(check.path).delete();
      if (shouldInvalidateMemoryCache(check.path)) {
        invalidateStudentMemoryCache(uid);
      }
      return NextResponse.json({ ok: true });
    }

    if (action === 'listCollection') {
      const check = validateOwnerPath(path, uid, 'collection');
      if (!check.ok) {
        return NextResponse.json({ error: check.error }, { status: check.status });
      }

      // Fetch collection and sort in JS so composite indexes never trigger failed-precondition
      const snap = await db.collection(check.path).get();
      let items: Array<Record<string, unknown> & { id: string }> = snap.docs.map(
        (d) => ({
          id: d.id,
          ...(serializeDocData(d.data()) || {}),
        })
      );

      if (orderByField) {
        items = sortItemsSafely(
          items,
          orderByField,
          orderDirection === 'asc' ? 'asc' : 'desc'
        );
      }

      if (
        typeof limitCount === 'number' &&
        Number.isFinite(limitCount) &&
        limitCount > 0
      ) {
        items = items.slice(0, Math.floor(limitCount));
      }

      return NextResponse.json({ items });
    }

    return NextResponse.json({ error: 'UNSUPPORTED_ACTION' }, { status: 400 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Server database error';
    console.error(`[/api/db:${action}]`, err);
    return NextResponse.json(
      { error: 'DB_OPERATION_FAILED', message },
      { status: 500 }
    );
  }
}
