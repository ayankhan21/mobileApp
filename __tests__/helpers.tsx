/**
 * Shared test helpers (not a test file: jest only picks up *.test.ts(x)).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Text } from 'react-native';
import type { TestInstance } from 'test-renderer';
import type { Comment, Post, User, UserSummary } from '../src/api/types';
import { TabBar } from '../src/components/TabBar';
import { Navigator } from '../src/nav/Navigator';
import type { Route } from '../src/nav/Navigator';
import { FeedScreen } from '../src/screens/FeedScreen';
import { PostDetailScreen } from '../src/screens/PostDetailScreen';
import { PostFormScreen } from '../src/screens/PostFormScreen';
import { ProfileScreen } from '../src/screens/ProfileScreen';
import { CurrentUserProvider } from '../src/state/CurrentUser';

/** Must match EXPO_PUBLIC_API_URL in jest.setup.ts. */
export const BASE_URL = 'http://test.local:4000/api';

// ---------------------------------------------------------------------------
// fetch stubbing
// ---------------------------------------------------------------------------

export type FetchInit = RequestInit & { headers: Record<string, string> };

export function jsonResponse(status: number, data?: unknown): Response {
  const text = data === undefined ? '' : JSON.stringify(data);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(text),
    json: () => Promise.resolve(data),
  } as unknown as Response;
}

export const noContent = () => jsonResponse(204);

export const apiError = (status: number, code: string, message: string) =>
  jsonResponse(status, { error: { code, message } });

/** A response that never arrives (keeps a screen in its loading state). */
export const never = () => new Promise<Response>(() => undefined);

export type Handler = (url: URL, init: FetchInit) => Response | Promise<Response>;
export type Routes = Record<string, Handler>;

/**
 * Installs a global fetch mock routed by "METHOD /path" (path relative to the
 * API base, query string ignored). Unrouted requests return 404 NOT_FOUND.
 * Returns the jest.fn so tests can inspect calls.
 */
export function installFetch(routes: Routes): jest.Mock {
  const fn = jest.fn(async (input: string, init: FetchInit) => {
    const url = new URL(input);
    const path = url.pathname.replace(/^\/api/, '');
    const key = `${init?.method ?? 'GET'} ${path}`;
    const handler = routes[key];
    if (!handler) return apiError(404, 'NOT_FOUND', `no route for ${key}`);
    return handler(url, init);
  });
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

/** Calls made to "METHOD /path" (query ignored), as [url, init] tuples. */
export function callsTo(fn: jest.Mock, method: string, path: string): [string, FetchInit][] {
  return fn.mock.calls.filter(([u, init]: [string, FetchInit]) => {
    const p = new URL(u).pathname.replace(/^\/api/, '');
    return (init?.method ?? 'GET') === method && p === path;
  });
}

export const bodyOf = (init: FetchInit) => JSON.parse(init.body as string);

export function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// ---------------------------------------------------------------------------
// fixtures
// ---------------------------------------------------------------------------

export function mkUser(id: number, username = `user${id}`, over: Partial<User> = {}): User {
  return {
    id,
    username,
    displayName: username[0].toUpperCase() + username.slice(1),
    avatarUrl: null,
    bio: `bio of ${username}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

export const summary = (u: User): UserSummary => ({
  id: u.id,
  username: u.username,
  displayName: u.displayName,
  avatarUrl: u.avatarUrl,
});

export function mkPost(id: number, author: UserSummary, over: Partial<Post> = {}): Post {
  const ts = new Date(Date.UTC(2026, 0, 1) - id * 60_000).toISOString();
  return {
    id,
    title: `Post title ${id}`,
    body: `Body of post ${id}`,
    author,
    createdAt: ts,
    updatedAt: ts,
    likes: 0,
    dislikes: 0,
    commentCount: 0,
    myReaction: 0,
    ...over,
  };
}

export function mkComment(id: number, postId: number, author: UserSummary, over: Partial<Comment> = {}): Comment {
  return {
    id,
    postId,
    body: `Comment ${id}`,
    author,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, id)).toISOString(),
    ...over,
  };
}

// ---------------------------------------------------------------------------
// Screen harness: real CurrentUserProvider + Navigator + TabBar. The Feed tab's
// root renders `root` (the screen under test); every other route renders the
// real screen, exactly as App.tsx does.
// ---------------------------------------------------------------------------

export function realRoute(route: Route): ReactElement {
  switch (route.name) {
    case 'feed':
      return <FeedScreen />;
    case 'post':
      return <PostDetailScreen postId={route.postId} />;
    case 'postForm':
      return <PostFormScreen postId={route.postId} />;
    case 'profile':
      return <ProfileScreen userId={route.userId} />;
  }
}

export async function renderInApp(root: ReactElement, opts: { asUserId?: number } = {}) {
  if (opts.asUserId !== undefined) {
    await AsyncStorage.setItem('blog.currentUserId', String(opts.asUserId));
  }
  const utils = await render(
    <CurrentUserProvider
      renderLoading={() => <Text>gate-loading</Text>}
      renderError={(m) => <Text>gate-error: {m}</Text>}
    >
      <Navigator
        renderRoute={(route) => (route.name === 'feed' ? root : realRoute(route))}
        renderTabBar={(tab, select) => <TabBar active={tab} onSelect={select} />}
      />
    </CurrentUserProvider>,
  );
  // Wait for the current-user gate to open.
  await screen.findByRole('tab', { name: /Feed/ });
  return utils;
}

// ---------------------------------------------------------------------------
// FlatList helpers (FlatList renders to a host RCTScrollView)
// ---------------------------------------------------------------------------

/** The nearest host ScrollView containing `el`. */
export function scrollViewOf(el: TestInstance): TestInstance {
  let n: TestInstance | null = el;
  while (n && n.type !== 'RCTScrollView') n = n.parent;
  if (!n) throw new Error('no ScrollView ancestor');
  return n;
}

let fakeContentHeight = 2000;

/**
 * Scrolls a vertical list to its bottom, triggering onEndReached.
 * VirtualizedList only re-fires onEndReached once the content length changes,
 * so every call reports a taller content size (as if a page was appended).
 */
export async function scrollToEnd(list: TestInstance) {
  fakeContentHeight += 2000;
  const user = userEvent.setup();
  const sizes = {
    contentSize: { width: 400, height: fakeContentHeight },
    layoutMeasurement: { width: 400, height: 500 },
  };
  // onEndReached only fires once the last item is inside the render window, so
  // first scroll near the end (the list grows its window), let the batched
  // window update run, then reach the very end.
  await user.scrollTo(list, { y: fakeContentHeight - 600, ...sizes });
  await act(() => new Promise((r) => setTimeout(r, 100)));
  await user.scrollTo(list, { y: fakeContentHeight - 500, ...sizes });
}

export async function pullToRefresh(list: TestInstance) {
  const user = userEvent.setup();
  await user.pullToRefresh(list);
}
