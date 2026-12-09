import {
  cert,
  getApp,
  getApps,
  initializeApp,
  App,
} from 'firebase-admin/app';
import { Auth, getAuth } from 'firebase-admin/auth';
import { Firestore, getFirestore } from 'firebase-admin/firestore';

function cleanPrivateKey(raw?: string): string {
  if (!raw) return '';
  let key = raw.trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\\\n/g, '\n').replace(/\\n/g, '\n').trim();
}

function getAdminEnv() {
  const projectId = (
    process.env.FIREBASE_ADMIN_PROJECT_ID || 'apna-nil'
  ).trim();
  const clientEmail = (process.env.FIREBASE_ADMIN_CLIENT_EMAIL || '').trim();
  const privateKey = cleanPrivateKey(process.env.FIREBASE_ADMIN_PRIVATE_KEY);
  return { projectId, clientEmail, privateKey };
}

/**
 * Returns true only when server-side Firebase Admin credentials are configured.
 * Safe to call during Next.js build when env vars may be absent.
 */
export function isAdminConfigured(): boolean {
  const { projectId, clientEmail, privateKey } = getAdminEnv();
  return Boolean(
    projectId &&
      clientEmail &&
      privateKey &&
      privateKey.includes('BEGIN PRIVATE KEY')
  );
}

let cachedApp: App | null = null;

function getAdminApp(): App {
  if (cachedApp) return cachedApp;
  if (getApps().length > 0) {
    cachedApp = getApp();
    return cachedApp;
  }

  const { projectId, clientEmail, privateKey } = getAdminEnv();
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error('ADMIN_NOT_CONFIGURED');
  }

  cachedApp = initializeApp({
    credential: cert({
      projectId,
      clientEmail,
      privateKey,
    }),
    projectId,
  });

  return cachedApp;
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

export function getAdminDb(): Firestore {
  return getFirestore(getAdminApp());
}
