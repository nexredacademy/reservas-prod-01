import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.addScope('https://www.googleapis.com/auth/gmail.send');
googleAuthProvider.setCustomParameters({
  prompt: 'select_account',
});

// Token de acceso OAuth de Gmail almacenado exclusivamente en memoria
let cachedGmailAccessToken: string | null = null;

export function getCachedGmailAccessToken(): string | null {
  return cachedGmailAccessToken;
}

export function subscribeToAuth(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedGmailAccessToken = null;
    }
    callback(user);
  });
}

export async function signInWithGoogleAndGmail(): Promise<{
  user: User;
  idToken: string;
  gmailAccessToken: string | null;
}> {
  const result = await signInWithPopup(auth, googleAuthProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  cachedGmailAccessToken = credential?.accessToken || null;
  const idToken = await result.user.getIdToken();
  return {
    user: result.user,
    idToken,
    gmailAccessToken: cachedGmailAccessToken,
  };
}

export async function signOutAdmin(): Promise<void> {
  cachedGmailAccessToken = null;
  await signOut(auth);
}
