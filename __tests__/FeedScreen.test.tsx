import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { setApiUserId } from '../src/api/client';
import type { Post } from '../src/api/types';
import { FeedScreen } from '../src/screens/FeedScreen';
import { emit } from '../src/state/events';
import {
  apiError,
  callsTo,
  deferred,
  installFetch,
  jsonResponse,
  mkPost,
  mkUser,
  never,
  pullToRefresh,
  renderInApp,
  scrollToEnd,
  scrollViewOf,
  summary,
} from './helpers';
import type { Handler, Routes } from './helpers';

const ana = mkUser(1, 'ana');
const bo = mkUser(2, 'bo');

function makePosts(n: number, from = 1): Post[] {
  return Array.from({ length: n }, (_, i) => mkPost(from + i, summary((from + i) % 2 ? ana : bo)));
}

/** Paginates `getAll()` like the real GET /posts. */
const pageOf =
  (getAll: () => Post[]): Handler =>
  (url) => {
    const all = getAll();
    const limit = Number(url.searchParams.get('limit'));
    const offset = Number(url.searchParams.get('offset'));
    return jsonResponse(200, { items: all.slice(offset, offset + limit), total: all.length, limit, offset });
  };

function routes(posts: Handler, extra: Routes = {}) {
  return installFetch({
    'GET /users': () => jsonResponse(200, [ana, bo]),
    // keep the always-mounted Profile tab quiet
    'GET /users/1': never,
    'GET /users/1/posts': never,
    'GET /posts': posts,
    ...extra,
  });
}

const offsets = (fetchMock: jest.Mock) =>
  callsTo(fetchMock, 'GET', '/posts').map(([u]) => Number(new URL(u).searchParams.get('offset')));

/** The feed's FlatList (host ScrollView), found via its first post. */
const feedList = () => scrollViewOf(screen.getByText('Post title 1'));

beforeEach(async () => {
  await AsyncStorage.clear();
  setApiUserId(null);
});

it('shows a loading state, then the posts', async () => {
  const d = deferred<Response>();
  routes(() => d.promise);
  await renderInApp(<FeedScreen />);
  expect(screen.getByText('Loading posts…')).toBeTruthy();
  await act(async () => d.resolve(jsonResponse(200, { items: makePosts(2), total: 2, limit: 20, offset: 0 })));
  expect(screen.queryByText('Loading posts…')).toBeNull();
  expect(screen.getByText('Post title 1')).toBeTruthy();
  expect(screen.getByText('Post title 2')).toBeTruthy();
});

it('renders title, author, body preview, like/dislike counts and comment count', async () => {
  const p = mkPost(1, summary(bo), { title: 'Hello', body: 'World body', likes: 4, dislikes: 2, commentCount: 7 });
  routes(pageOf(() => [p]));
  await renderInApp(<FeedScreen />);
  expect(await screen.findByText('Hello')).toBeTruthy();
  expect(screen.getByText('World body')).toBeTruthy();
  expect(screen.getByLabelText("Open Bo's profile")).toBeTruthy();
  expect(screen.getByLabelText('Like')).toHaveTextContent('▲4');
  expect(screen.getByLabelText('Dislike')).toHaveTextContent('▼2');
  expect(screen.getByText('7')).toBeTruthy();
});

it('requests the first page with limit=20&offset=0 and the current user header', async () => {
  const fetchMock = routes(pageOf(() => makePosts(3)));
  await renderInApp(<FeedScreen />, { asUserId: 2 });
  await screen.findByText('Post title 1');
  const [[url, init]] = callsTo(fetchMock, 'GET', '/posts');
  expect(new URL(url).search).toBe('?limit=20&offset=0');
  expect(init.headers['X-User-Id']).toBe('2');
});

it('shows the empty state when there are no posts', async () => {
  routes(pageOf(() => []));
  await renderInApp(<FeedScreen />);
  expect(await screen.findByText('No posts yet')).toBeTruthy();
  expect(screen.queryByText("You're all caught up")).toBeNull();
});

it('shows an error with retry when the first load fails', async () => {
  let fail = true;
  const ok = pageOf(() => makePosts(1));
  routes((url, init) => (fail ? apiError(500, 'INTERNAL', 'DB down') : ok(url, init)));
  await renderInApp(<FeedScreen />);
  expect(await screen.findByText('DB down')).toBeTruthy();
  fail = false;
  await fireEvent.press(screen.getByText('Try again'));
  expect(await screen.findByText('Post title 1')).toBeTruthy();
});

it('opens post detail when a card is tapped', async () => {
  const [p] = makePosts(1);
  routes(pageOf(() => [p]), {
    'GET /posts/1': () => jsonResponse(200, p),
    'GET /posts/1/comments': () => jsonResponse(200, []),
  });
  await renderInApp(<FeedScreen />);
  await fireEvent.press(await screen.findByText('Post title 1'));
  expect(await screen.findByText('No comments yet. Start the conversation!')).toBeTruthy();
  expect(screen.getByLabelText('Back')).toBeTruthy();
});

describe('infinite scroll', () => {
  it('fetches the next offset on end reached, appends, and stops when exhausted', async () => {
    const all = makePosts(45);
    const fetchMock = routes(pageOf(() => all));
    await renderInApp(<FeedScreen />);
    await screen.findByText('Post title 1');
    expect(offsets(fetchMock)).toEqual([0]);

    await scrollToEnd(feedList());
    await waitFor(() => expect(offsets(fetchMock)).toEqual([0, 20]));
    expect(screen.queryByText("You're all caught up")).toBeNull(); // 40 of 45

    await scrollToEnd(feedList());
    await waitFor(() => expect(offsets(fetchMock)).toEqual([0, 20, 40]));
    expect(await screen.findByText("You're all caught up")).toBeTruthy(); // 45 of 45

    await scrollToEnd(feedList());
    expect(offsets(fetchMock)).toEqual([0, 20, 40]); // no more requests
  });

  it('does not fetch more when the first page already has everything', async () => {
    const fetchMock = routes(pageOf(() => makePosts(5)));
    await renderInApp(<FeedScreen />);
    await screen.findByText('Post title 1');
    await scrollToEnd(feedList());
    expect(offsets(fetchMock)).toEqual([0]);
    expect(screen.getByText("You're all caught up")).toBeTruthy();
  });

  it('does not double-fetch while a page is in flight', async () => {
    const all = makePosts(45);
    const d = deferred<Response>();
    const ok = pageOf(() => all);
    const fetchMock = routes((url, init) => (url.searchParams.get('offset') === '20' ? d.promise : ok(url, init)));
    await renderInApp(<FeedScreen />);
    await screen.findByText('Post title 1');
    await scrollToEnd(feedList());
    await scrollToEnd(feedList());
    expect(offsets(fetchMock)).toEqual([0, 20]);
    await act(async () => d.resolve(jsonResponse(200, { items: all.slice(20, 40), total: 45, limit: 20, offset: 20 })));
    expect(offsets(fetchMock)).toEqual([0, 20]);
  });

  it('de-duplicates posts that shifted between pages', async () => {
    // Page 2 overlaps page 1 by one post (id 20) and total grew to 26.
    // Deduped: 25 unique posts < 26, so the next end-reached asks for offset 25.
    // Without dedupe the list would hold 26 entries and stop (and use duplicate keys).
    const all = makePosts(25);
    const ok = pageOf(() => all);
    const fetchMock = routes((url, init) =>
      url.searchParams.get('offset') === '20'
        ? jsonResponse(200, { items: makePosts(6, 20), total: 26, limit: 20, offset: 20 })
        : url.searchParams.get('offset') === '25'
          ? jsonResponse(200, { items: makePosts(1, 26), total: 26, limit: 20, offset: 25 })
          : ok(url, init),
    );
    await renderInApp(<FeedScreen />);
    await screen.findByText('Post title 1');
    await scrollToEnd(feedList());
    await waitFor(() => expect(offsets(fetchMock)).toEqual([0, 20]));
    await scrollToEnd(feedList());
    await waitFor(() => expect(offsets(fetchMock)).toEqual([0, 20, 25]));
  });

  it('shows a tappable retry footer when the next page fails', async () => {
    const all = makePosts(30);
    const ok = pageOf(() => all);
    let fail = true;
    const fetchMock = routes((url, init) =>
      fail && url.searchParams.get('offset') === '20' ? apiError(500, 'INTERNAL', 'boom') : ok(url, init),
    );
    await renderInApp(<FeedScreen />);
    await screen.findByText('Post title 1');
    await scrollToEnd(feedList());
    const retry = await screen.findByText('boom — tap to retry');
    fail = false;
    await fireEvent.press(retry);
    expect(await screen.findByText("You're all caught up")).toBeTruthy();
    expect(offsets(fetchMock)).toEqual([0, 20, 20]);
  });
});

describe('pull to refresh', () => {
  it('resets to the first page', async () => {
    let all = makePosts(45);
    const fetchMock = routes(pageOf(() => all));
    await renderInApp(<FeedScreen />);
    await screen.findByText('Post title 1');
    await scrollToEnd(feedList());
    await waitFor(() => expect(offsets(fetchMock)).toEqual([0, 20]));

    all = [mkPost(100, summary(ana), { title: 'Brand new' }), ...all];
    await pullToRefresh(feedList());
    await waitFor(() => expect(offsets(fetchMock)).toEqual([0, 20, 0]));
    expect(await screen.findByText('Brand new')).toBeTruthy();
    // back to a single page: 20 of 46 loaded, so the next end-reached asks for offset 20 again
    await scrollToEnd(feedList());
    await waitFor(() => expect(offsets(fetchMock)).toEqual([0, 20, 0, 20]));
  });

  it('keeps the posts and shows a banner if refresh fails', async () => {
    let fail = false;
    const ok = pageOf(() => makePosts(3));
    routes((url, init) => (fail ? apiError(500, 'INTERNAL', 'offline') : ok(url, init)));
    await renderInApp(<FeedScreen />);
    await screen.findByText('Post title 1');
    fail = true;
    await pullToRefresh(feedList());
    expect(await screen.findByText("Couldn't refresh: offline")).toBeTruthy();
    expect(screen.getByText('Post title 1')).toBeTruthy();
  });

  it('still loads more posts after a failed refresh', async () => {
    let fail = false;
    const ok = pageOf(() => makePosts(30));
    const fetchMock = routes((url, init) => (fail ? apiError(500, 'INTERNAL', 'offline') : ok(url, init)));
    await renderInApp(<FeedScreen />);
    await screen.findByText('Post title 1');
    fail = true;
    await pullToRefresh(feedList());
    expect(await screen.findByText("Couldn't refresh: offline")).toBeTruthy();
    fail = false;
    await scrollToEnd(feedList());
    await waitFor(() => expect(offsets(fetchMock)).toEqual([0, 0, 20]));
    expect(await screen.findByText("You're all caught up")).toBeTruthy();
  });
});

describe('live updates', () => {
  it('refetches from the top when a post is created elsewhere', async () => {
    const fetchMock = routes(pageOf(() => makePosts(2)));
    await renderInApp(<FeedScreen />);
    await screen.findByText('Post title 1');
    await act(async () => emit('postCreated', mkPost(99, summary(ana))));
    expect(offsets(fetchMock)).toEqual([0, 0]);
  });

  it('applies postPatched from other screens', async () => {
    routes(pageOf(() => makePosts(2)));
    await renderInApp(<FeedScreen />);
    await screen.findByText('Post title 2');
    await act(async () => emit('postPatched', { id: 2, patch: { title: 'Renamed' } }));
    expect(screen.getByText('Renamed')).toBeTruthy();
  });

});
