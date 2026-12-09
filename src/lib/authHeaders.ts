import { getFirebaseClient } from './firebase';

/**
 * Waits cleanly until Firebase Auth completes initial hydration (`authStateReady`)
 * and returns authenticated JSON headers + optional force token refresh on 401.
 */
export async function getAuthHeaders(
  forceRefresh = false
): Promise<Record<string, string>> {
  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (typeof window === 'undefined') {
    return baseHeaders;
  }

  const { auth } = getFirebaseClient();
  if (!auth) return baseHeaders;

  try {
    const authWithReady = auth as typeof auth & {
      authStateReady?: () => Promise<void>;
    };
    if (typeof authWithReady.authStateReady === 'function') {
      await authWithReady.authStateReady();
    }
  } catch {
    // fallback safely to currentUser check
  }

  const user = auth.currentUser;
  if (!user) return baseHeaders;

  try {
    const token = await user.getIdToken(forceRefresh);
    if (token) {
      return {
        ...baseHeaders,
        Authorization: `Bearer ${token}`,
      };
    }
  } catch {
    // return base headers if token retrieval temporarily fails
  }

  return baseHeaders;
}

/**
 * Fetches a protected endpoint attaching Firebase Bearer ID token,
 * automatically force-refreshing the token and retrying once on HTTP 401.
 */
export async function fetchWithFirebaseAuth(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const buildMergedHeaders = async (forceRefresh: boolean) => {
    const authHeaders = await getAuthHeaders(forceRefresh);
    const merged = new Headers(init.headers);
    Object.entries(authHeaders).forEach(([k, v]) => {
      if (k.toLowerCase() === 'authorization' || !merged.has(k)) {
        merged.set(k, v);
      }
    });
    return merged;
  };

  const firstHeaders = await buildMergedHeaders(false);
  let res = await fetch(input, { ...init, headers: firstHeaders });

  if (res.status === 401) {
    const refreshedHeaders = await buildMergedHeaders(true);
    if (refreshedHeaders.has('Authorization')) {
      res = await fetch(input, { ...init, headers: refreshedHeaders });
    }
  }

  return res;
}
