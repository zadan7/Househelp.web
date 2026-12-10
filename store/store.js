import { useSyncExternalStore, useRef, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { signOut } from '../services/auth';

/**
 * Universal app state.
 *
 * - One store for the whole app, readable from components (hooks) AND from plain code
 *   such as notification handlers (`store.getState()`).
 * - No extra dependencies: built on React 18's useSyncExternalStore.
 * - The signed-in user is persisted under the SAME AsyncStorage keys the screens already
 *   use ('clientdata' / 'househelpdata'), so screens not yet migrated keep working.
 *
 * Usage in a component:
 *   const user = useStore((s) => s.user);
 *   const { updateUser, logout } = useActions();
 */

const USER_KEYS = { client: 'clientdata', househelp: 'househelpdata' };
const ROLE_KEY = 'appRole';
const SESSION_KEY = 'appSession';
const SESSION_LOG_KEY = 'appSessionLog';
const PAGE_LOG_KEY = 'appPageVisitLog';
const LOG_LIMIT = 500;
// Leftovers from the request flow that must not survive a logout.
const TRANSIENT_KEYS = ['chores', 'total', 'requestdata', 'jobId'];

const initialState = {
  hydrated: false, // true once saved data has been read from the device
  role: null, // 'client' | 'househelp' | null
  user: null, // the signed-in user's document ({ id, firstname, ... })
  session: null,
  activeJobId: null, // job currently being tracked/worked on
};

let state = initialState;
const listeners = new Set();

const getState = () => state;

const setState = (patch) => {
  const next = typeof patch === 'function' ? patch(state) : patch;
  if (!next || next === state) return;
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const readLog = async (key) => {
  try {
    const raw = await AsyncStorage.getItem(key);
    const entries = raw ? JSON.parse(raw) : [];
    return Array.isArray(entries) ? entries : [];
  } catch (e) {
    return [];
  }
};

const appendLog = async (key, entry) => {
  const entries = await readLog(key);
  await AsyncStorage.setItem(key, JSON.stringify([...entries, entry].slice(-LOG_LIMIT)));
};

const createSession = (role, user, rememberForDays = 1) => {
  const now = Date.now();
  const durationDays = Math.min(30, Math.max(1, Number(rememberForDays) || 1));
  return {
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    role,
    userId: user?.id || null,
    startedAt: now,
    expiresAt: now + durationDays * 24 * 60 * 60 * 1000,
    rememberForDays: durationDays,
  };
};

// ---------- actions ----------

let hydrating = null;

/** Load the saved session. Safe to call more than once. */
const hydrate = () => {
  if (state.hydrated) return Promise.resolve();
  if (hydrating) return hydrating;
  hydrating = (async () => {
    try {
      const [savedRole, client, househelp, savedSession] = await AsyncStorage.multiGet([
        ROLE_KEY,
        USER_KEYS.client,
        USER_KEYS.househelp,
        SESSION_KEY,
      ]).then((rows) => rows.map(([, v]) => v));

      const users = { client: client && JSON.parse(client), househelp: househelp && JSON.parse(househelp) };
      // Older installs have no saved role: fall back to whichever account exists.
      const role = users[savedRole] ? savedRole : users.client ? 'client' : users.househelp ? 'househelp' : null;
      let session = savedSession ? JSON.parse(savedSession) : null;

      if (session?.expiresAt && Number(session.expiresAt) <= Date.now()) {
        await AsyncStorage.multiRemove([ROLE_KEY, USER_KEYS.client, USER_KEYS.househelp, SESSION_KEY, ...TRANSIENT_KEYS]);
        await signOut().catch(() => {});
        await appendLog(SESSION_LOG_KEY, {
          event: 'expired',
          sessionId: session.id,
          role: session.role || role,
          userId: session.userId || null,
          at: Date.now(),
        });
        setState({ role: null, user: null, session: null, activeJobId: null, hydrated: true });
        return;
      }

      if (role && users[role] && !session) {
        session = createSession(role, users[role], 1);
        await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session));
        await appendLog(SESSION_LOG_KEY, {
          event: 'restored-legacy-session',
          sessionId: session.id,
          role,
          userId: session.userId,
          at: Date.now(),
        });
      }

      setState({ role, user: role ? users[role] : null, session: role ? session : null, hydrated: true });
    } catch (e) {
      setState({ hydrated: true }); // corrupt/unreadable storage: start signed out
    } finally {
      hydrating = null;
    }
  })();
  return hydrating;
};

/** Call after a successful sign-in. */
const login = async (role, user, { rememberForDays = 1 } = {}) => {
  const session = createSession(role, user, rememberForDays);
  setState({ role, user, session });
  await AsyncStorage.multiSet([
    [ROLE_KEY, role],
    [USER_KEYS[role], JSON.stringify(user)],
    [SESSION_KEY, JSON.stringify(session)],
  ]);
  await appendLog(SESSION_LOG_KEY, {
    event: 'login',
    sessionId: session.id,
    role,
    userId: session.userId,
    at: session.startedAt,
    expiresAt: session.expiresAt,
  });
};

/** Merge changes into the signed-in user and save them. Does not touch Firestore. */
const updateUser = async (patch) => {
  const { role, user } = state;
  if (!role || !user) return;
  const next = { ...user, ...patch };
  setState({ user: next });
  await AsyncStorage.setItem(USER_KEYS[role], JSON.stringify(next));
};

const setActiveJobId = (activeJobId) => setState({ activeJobId });

const expireSession = async () => {
  const { role, session } = state;
  setState({ role: null, user: null, session: null, activeJobId: null });
  await signOut().catch(() => {});
  await AsyncStorage.multiRemove([ROLE_KEY, ...(role ? [USER_KEYS[role]] : []), SESSION_KEY, ...TRANSIENT_KEYS]);
  if (session) {
    await appendLog(SESSION_LOG_KEY, {
      event: 'expired', sessionId: session.id, role, userId: session.userId, at: Date.now(),
    });
  }
};

const recordPage = async (pageName) => {
  const { session } = state;
  if (!session || !pageName) return true;
  if (Number(session.expiresAt) <= Date.now()) {
    await expireSession();
    return false;
  }

  const visits = await readLog(PAGE_LOG_KEY);
  const last = visits[visits.length - 1];
  if (last?.sessionId === session.id && last.page === pageName) return true;
  await appendLog(PAGE_LOG_KEY, {
    sessionId: session.id,
    role: session.role,
    userId: session.userId,
    page: pageName,
    at: Date.now(),
  });
  return true;
};

const logout = async () => {
  const { role, session } = state;
  if (session) {
    await appendLog(SESSION_LOG_KEY, {
      event: 'logout', sessionId: session.id, role, userId: session.userId, at: Date.now(),
    });
  }
  setState({ role: null, user: null, session: null, activeJobId: null });
  await signOut().catch(() => {});
  await AsyncStorage.multiRemove([ROLE_KEY, ...(role ? [USER_KEYS[role]] : []), SESSION_KEY, ...TRANSIENT_KEYS]);
};

const getSessionLog = () => readLog(SESSION_LOG_KEY);
const getPageVisitLog = () => readLog(PAGE_LOG_KEY);
const actions = { hydrate, login, updateUser, setActiveJobId, recordPage, getSessionLog, getPageVisitLog, logout };

const store = { getState, setState, subscribe, ...actions };

// ---------- hooks ----------

/**
 * Subscribe to part of the state. The component re-renders only when the selected value
 * changes. Select primitives or existing objects (e.g. `s.user`), not freshly built ones.
 */
function useStore(selector) {
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  const getSnapshot = useCallback(() => selectorRef.current(state), []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** The actions, for components. They never change, so this never causes a re-render. */
const useActions = () => actions;

export { store, useStore, useActions, initialState };
