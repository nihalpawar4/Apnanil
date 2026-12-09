import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  onAuthStateChanged,
  Auth,
  User,
} from 'firebase/auth';

export const firebaseConfig = {
  apiKey:
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    'AIzaSyAADkkfzHkwR2BFXjq-yBsCyUpOV6yoT1g',
  authDomain:
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'apna-nil.firebaseapp.com',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'apna-nil',
  storageBucket:
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    'apna-nil.firebasestorage.app',
  messagingSenderId:
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '612931258064',
  appId:
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID ||
    '1:612931258064:web:036ce0814c7df6e36e00d5',
};

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;

/**
 * Browser-only Firebase Auth initializer locked to project apna-nil.
 * Client Firestore is intentionally excluded; all Firestore operations
 * execute through the Firebase Admin /api/db route.
 */
export function getFirebaseClient(): {
  app: FirebaseApp | null;
  auth: Auth | null;
} {
  if (typeof window === 'undefined') {
    return { app: null, auth: null };
  }

  try {
    if (!appInstance) {
      appInstance = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    }
    if (!authInstance) {
      authInstance = getAuth(appInstance);
    }
    return { app: appInstance, auth: authInstance };
  } catch (err) {
    console.error('[Firebase Auth Init Error]', err);
    return { app: null, auth: null };
  }
}

export async function signInWithGoogle(): Promise<User> {
  const { auth } = getFirebaseClient();
  if (!auth) throw new Error('Firebase Auth unavailable.');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const res = await signInWithPopup(auth, provider);
  return res.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const { auth } = getFirebaseClient();
  if (!auth) throw new Error('Firebase Auth unavailable.');
  const res = await signInWithEmailAndPassword(auth, email, password);
  return res.user;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  const { auth } = getFirebaseClient();
  if (!auth) throw new Error('Firebase Auth unavailable.');
  const res = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName.trim()) {
    await updateProfile(res.user, { displayName: displayName.trim() });
  }
  return res.user;
}

export async function signOutUser(): Promise<void> {
  const { auth } = getFirebaseClient();
  if (auth) await signOut(auth);
}

export function subscribeAuthState(cb: (user: User | null) => void): () => void {
  const { auth } = getFirebaseClient();
  if (!auth) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(auth, cb);
}
