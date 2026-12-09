import { getAuthHeaders } from './authHeaders';
import { getFirebaseClient } from './firebase';

export { getAuthHeaders };

export type CloudSyncStatus =
  | 'checking'
  | 'active'
  | 'local-fallback'
  | 'unauthenticated';

type StatusListener = (status: CloudSyncStatus) => void;

let currentSyncStatus: CloudSyncStatus = 'checking';
const statusListeners = new Set<StatusListener>();

export function getCloudSyncStatus(): CloudSyncStatus {
  return currentSyncStatus;
}

export function subscribeCloudSyncStatus(cb: StatusListener): () => void {
  statusListeners.add(cb);
  cb(currentSyncStatus);
  return () => {
    statusListeners.delete(cb);
  };
}

function updateCloudSyncStatus(next: CloudSyncStatus): void {
  if (currentSyncStatus === next) return;
  currentSyncStatus = next;
  statusListeners.forEach((cb) => cb(next));
}

export function resetCloudSyncStatus(): void {
  updateCloudSyncStatus('unauthenticated');
}

interface DbCallResult<T> {
  fallback: boolean;
  data?: T;
}

async function fetchWithTimeout(
  headers: Record<string, string>,
  payload: Record<string, unknown>
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    return await fetch('/api/db', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function postDb<T>(payload: Record<string, unknown>): Promise<DbCallResult<T>> {
  if (typeof window === 'undefined') {
    return { fallback: true };
  }

  let headers = await getAuthHeaders(false);
  const { auth } = getFirebaseClient();
  if (!auth?.currentUser || !headers.Authorization) {
    updateCloudSyncStatus('local-fallback');
    return { fallback: true };
  }

  let res = await fetchWithTimeout(headers, payload);

  // Retry once with refreshed token if expired/rotated
  if (res.status === 401) {
    headers = await getAuthHeaders(true);
    if (headers.Authorization) {
      res = await fetchWithTimeout(headers, payload);
    }
  }

  if (res.status === 503) {
    updateCloudSyncStatus('local-fallback');
    return { fallback: true };
  }

  if (!res.ok) {
    let errText = `Database request failed (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: string; message?: string };
      errText = errJson.message || errJson.error || errText;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(errText);
  }

  const json = (await res.json()) as T;
  updateCloudSyncStatus('active');
  return { fallback: false, data: json };
}

export async function dbGetDoc<T = Record<string, unknown>>(
  path: string
): Promise<{ exists: boolean; data: T | null } | null> {
  const res = await postDb<{ exists: boolean; data: T | null }>({
    action: 'getDoc',
    path,
  });
  if (res.fallback || !res.data) return null;
  return res.data;
}

export async function dbSetDoc(
  path: string,
  data: Record<string, unknown>,
  merge = true
): Promise<boolean> {
  const res = await postDb<{ ok: boolean }>({
    action: 'setDoc',
    path,
    data,
    merge,
  });
  return !res.fallback;
}

export async function dbUpdateDoc(
  path: string,
  data: Record<string, unknown>
): Promise<boolean> {
  const res = await postDb<{ ok: boolean }>({
    action: 'updateDoc',
    path,
    data,
  });
  return !res.fallback;
}

export async function dbDeleteDoc(path: string): Promise<boolean> {
  const res = await postDb<{ ok: boolean }>({
    action: 'deleteDoc',
    path,
  });
  return !res.fallback;
}

export async function dbListCollection<T = Record<string, unknown>>(
  path: string,
  options?: {
    orderByField?: string;
    orderDirection?: 'asc' | 'desc';
    limitCount?: number;
  }
): Promise<Array<T & { id: string }> | null> {
  const res = await postDb<{ items: Array<T & { id: string }> }>({
    action: 'listCollection',
    path,
    orderByField: options?.orderByField,
    orderDirection: options?.orderDirection,
    limitCount: options?.limitCount,
  });
  if (res.fallback || !res.data) return null;
  return res.data.items;
}
