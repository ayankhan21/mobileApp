import { useEffect } from 'react';
import type { Post, User } from '../api/types';

// Tiny typed pub/sub so every list showing a post (feed, profile, detail)
// stays in sync after reactions, comments, edits and deletes.
type EventMap = {
  postPatched: { id: number; patch: Partial<Post> };
  postCreated: Post;
  postDeleted: number;
  userUpdated: User;
};

type Listener<K extends keyof EventMap> = (payload: EventMap[K]) => void;

const listeners: { [K in keyof EventMap]?: Set<Listener<K>> } = {};

export function emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
  const set = listeners[event] as Set<Listener<K>> | undefined;
  set?.forEach((fn) => fn(payload));
}

export function subscribe<K extends keyof EventMap>(event: K, fn: Listener<K>): () => void {
  let set = listeners[event] as Set<Listener<K>> | undefined;
  if (!set) {
    set = new Set<Listener<K>>();
    (listeners as Record<string, unknown>)[event] = set;
  }
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}

/** Applies post-related events to a list of posts held in component state. */
export function usePostListSync(setPosts: (updater: (prev: Post[]) => Post[]) => void): void {
  useEffect(() => {
    const offPatch = subscribe('postPatched', ({ id, patch }) =>
      setPosts((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p))),
    );
    const offDelete = subscribe('postDeleted', (id) =>
      setPosts((prev) => prev.filter((p) => p.id !== id)),
    );
    const offUser = subscribe('userUpdated', (u) =>
      setPosts((prev) =>
        prev.map((p) =>
          p.author.id === u.id
            ? {
                ...p,
                author: {
                  id: u.id,
                  username: u.username,
                  displayName: u.displayName,
                  avatarUrl: u.avatarUrl,
                },
              }
            : p,
        ),
      ),
    );
    return () => {
      offPatch();
      offDelete();
      offUser();
    };
  }, [setPosts]);
}
