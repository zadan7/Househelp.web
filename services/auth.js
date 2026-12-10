import { auth, firebase } from '../pages/firebase';

/**
 * Firebase Authentication helpers (email + password, and Google).
 *
 * Google needs the *Web client ID* from Firebase console:
 *   Authentication > Sign-in method > Google > Web SDK configuration
 * Put it in app.json under expo.extra.googleWebClientId.
 */

export const isGoogleConfigured = () => true;

const useSessionPersistence = () =>
  auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);

const normalise = (email) => email.trim().toLowerCase();

/** Sign in with email + password. Throws a Firebase error (check `.code`). */
export const signInWithEmail = async (email, password) => {
  await useSessionPersistence();
  return (await auth.signInWithEmailAndPassword(normalise(email), password)).user;
};

/**
 * Create the Firebase account for a new user and return it.
 * If a previous, interrupted signup already created it with this password, signs in instead,
 * so retrying a half-finished signup is safe.
 */
export const createEmailAccount = async (email, password) => {
  await useSessionPersistence();
  try {
    return (await auth.createUserWithEmailAndPassword(normalise(email), password)).user;
  } catch (e) {
    if (e?.code === 'auth/email-already-in-use') {
      return signInWithEmail(email, password); // throws if the password differs
    }
    throw e;
  }
};

/**
 * Google sign-in. Resolves to { user, profile } or null if the user closed the picker.
 * `profile` is what Google knows: { email, firstname, lastname, photo }.
 */
export const signInWithGoogle = async () => {
  await useSessionPersistence();
  const provider = new firebase.auth.GoogleAuthProvider();
  const result = await auth.signInWithPopup(provider);
  const user = result.user;
  const [first, ...rest] = (user.displayName || '').split(' ');
  return {
    user,
    profile: {
      email: normalise(user.email || ''),
      firstname: first || '',
      lastname: rest.join(' '),
      photo: user.photoURL || null,
    },
  };
};

export const currentUid = () => auth.currentUser?.uid || null;

export const signOut = async () => {
  await auth.signOut();
};

/** Friendly text for the errors the screens can hit. */
export const authErrorMessage = (e) => {
  switch (e?.code) {
    case 'auth/network-request-failed':
      return 'Could not reach the server. Check your connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact support.';
    case 'auth/email-already-in-use':
      return 'This email is already registered. Try logging in.';
    case 'auth/weak-password':
      return 'Choose a stronger password (at least 6 characters).';
    case 'app/google-not-configured':
      return 'Google sign-in is not set up yet. Please use email and password.';
    default:
      return 'Sign-in failed. Please try again.';
  }
};
