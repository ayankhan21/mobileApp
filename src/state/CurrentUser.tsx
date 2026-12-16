import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { api, errorMessage, setApiUserId } from '../api/client';
import type { User } from '../api/types';

const STORAGE_KEY = 'blog.currentUserId';

type Status = 'loading' | 'ready' | 'error';

type CurrentUserContextValue = {
  users: User[];
  currentUser: User;
  switchUser: (id: number) => void;
  /** Replace a user in the cached list (e.g. after editing the profile). */
  replaceUser: (user: User) => void;
  reloadUsers: () => Promise<void>;
};

const CurrentUserContext = createContext<CurrentUserContextValue | null>(null);

async function readStoredId(): Promise<number | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const n = raw ? Number(raw) : NaN;
    return Number.isInteger(n) ? n : null;
  } catch {
    return null;
  }
}

function persistId(id: number): void {
  AsyncStorage.setItem(STORAGE_KEY, String(id)).catch(() => {
    // Persisting is best-effort; the in-memory selection still works.
  });
}

type GateProps = {
  children: ReactNode;
  renderLoading: () => ReactNode;
  renderError: (message: string, retry: () => void) => ReactNode;
};

/**
 * Loads the stored user id (AsyncStorage) and GET /users before rendering
 * children, so no request goes out with the wrong / missing X-User-Id.
 */
export function CurrentUserProvider({ children, renderLoading, renderError }: GateProps) {
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState('');
  const [users, setUsers] = useState<User[]>([]);
  const [currentId, setCurrentId] = useState<number | null>(null);

  const init = useCallback(async () => {
    setStatus('loading');
    try {
      const [storedId, list] = await Promise.all([readStoredId(), api.listUsers()]);
      if (list.length === 0) throw new Error('The server has no users. Seed the database first.');
      const chosen = list.find((u) => u.id === storedId) ?? list[0];
      setApiUserId(chosen.id); // set before children render
      if (chosen.id !== storedId) persistId(chosen.id);
      setUsers(list);
      setCurrentId(chosen.id);
      setStatus('ready');
    } catch (e) {
      setError(errorMessage(e));
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    init();
  }, [init]);

  const switchUser = useCallback((id: number) => {
    setApiUserId(id);
    persistId(id);
    setCurrentId(id);
  }, []);

  const replaceUser = useCallback((user: User) => {
    setUsers((prev) => prev.map((u) => (u.id === user.id ? user : u)));
  }, []);

  const reloadUsers = useCallback(async () => {
    const list = await api.listUsers();
    setUsers(list);
  }, []);

  const currentUser = users.find((u) => u.id === currentId) ?? null;

  const value = useMemo<CurrentUserContextValue | null>(
    () =>
      currentUser ? { users, currentUser, switchUser, replaceUser, reloadUsers } : null,
    [users, currentUser, switchUser, replaceUser, reloadUsers],
  );

  if (status === 'loading') return <>{renderLoading()}</>;
  if (status === 'error' || !value) {
    return <>{renderError(error || 'Could not load users', () => void init())}</>;
  }

  return <CurrentUserContext.Provider value={value}>{children}</CurrentUserContext.Provider>;
}

export function useCurrentUser(): CurrentUserContextValue {
  const ctx = useContext(CurrentUserContext);
  if (!ctx) throw new Error('useCurrentUser must be used inside CurrentUserProvider');
  return ctx;
}
