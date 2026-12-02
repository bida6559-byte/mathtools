import { initializeApp } from 'firebase/app';
import { getAuth, isSignInWithEmailLink } from 'firebase/auth';

// Only Firebase Auth runs in the browser. All data reads/writes go through the
// GPM API; Firestore security rules deny direct browser access.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const firebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain);

export const auth = firebaseConfigured ? getAuth(initializeApp(firebaseConfig)) : null;

/** True when the page was opened from a pass-recovery email link. */
export function isRecoveryLink() {
  return Boolean(auth && isSignInWithEmailLink(auth, window.location.href));
}
