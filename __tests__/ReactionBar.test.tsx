import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { setApiUserId } from '../src/api/client';
import type { Post, Reaction } from '../src/api/types';
import { ReactionBar } from '../src/components/ReactionBar';
import { subscribe } from '../src/state/events';
import { apiError, callsTo, deferred, installFetch, jsonResponse, mkPost, mkUser, summary } from './helpers';

const author = summary(mkUser(2, 'bo'));

/** Holds the post in state and applies postPatched like the real lists do. */
function Harness({ initial, onComments }: { initial: Post; onComments?: () => void }) {
  const [post, setPost] = useState(initial);
  useEffect(
    () => subscribe('postPatched', ({ id, patch }) => id === post.id && setPost((p) => ({ ...p, ...patch }))),
    [post.id],
  );
  return <ReactionBar post={post} onCommentsPress={onComments} />;
}

async function setup(over: Partial<Post> = {}) {
  const post = mkPost(5, author, { likes: 3, dislikes: 1, commentCount: 2, ...over });
  await render(<Harness initial={post} />);
  return post;
}

const like = () => screen.getByLabelText(/^(Like|Remove like)$/);
const dislike = () => screen.getByLabelText(/^(Dislike|Remove dislike)$/);
const summaryOf = (likes: number, dislikes: number, myReaction: Reaction) =>
  jsonResponse(200, { postId: 5, likes, dislikes, myReaction });

let alertSpy: jest.SpyInstance;
beforeEach(async () => {
  setApiUserId(1);
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
afterEach(async () => jest.restoreAllMocks());

it('renders counts and active state labels', async () => {
  await setup({ myReaction: 1 });
  expect(like()).toHaveAccessibleName('Remove like');
  expect(like()).toHaveTextContent('▲3');
  expect(dislike()).toHaveAccessibleName('Dislike');
  expect(dislike()).toHaveTextContent('▼1');
});

/** Records every postPatched emitted by the bar (optimistic first, then server). */
function recordPatches() {
  const patches: Partial<Post>[] = [];
  const off = subscribe('postPatched', ({ patch }) => patches.push(patch));
  return { patches, off };
}

it('likes optimistically, then sends PUT {value:1} and applies the server summary', async () => {
  const d = deferred<Response>();
  const fetchMock = installFetch({ 'PUT /posts/5/reaction': () => d.promise });
  const rec = recordPatches();
  await setup();
  // fireEvent awaits the async onPress, so do not await it while the request is pending
  const pressed = fireEvent.press(like());
  await waitFor(() => expect(callsTo(fetchMock, 'PUT', '/posts/5/reaction')).toHaveLength(1));
  // optimistic patch was emitted before the server answered
  expect(rec.patches).toEqual([{ likes: 4, dislikes: 1, myReaction: 1 }]);
  const [[, init]] = callsTo(fetchMock, 'PUT', '/posts/5/reaction');
  expect(JSON.parse(init.body as string)).toEqual({ value: 1 });
  expect(init.headers['X-User-Id']).toBe('1');
  d.resolve(summaryOf(4, 1, 1));
  await pressed;
  expect(rec.patches[1]).toEqual({ likes: 4, dislikes: 1, myReaction: 1 });
  expect(like()).toHaveTextContent('▲4');
  expect(like()).toHaveAccessibleName('Remove like');
  rec.off();
});

it('tapping the active reaction sends 0 and clears it', async () => {
  const fetchMock = installFetch({ 'PUT /posts/5/reaction': () => summaryOf(2, 1, 0) });
  await setup({ myReaction: 1 });
  await fireEvent.press(like());
  const [[, init]] = callsTo(fetchMock, 'PUT', '/posts/5/reaction');
  expect(JSON.parse(init.body as string)).toEqual({ value: 0 });
  expect(like()).toHaveAccessibleName('Like');
  expect(like()).toHaveTextContent('▲2');
});

it('switching from like to dislike moves the count optimistically', async () => {
  const d = deferred<Response>();
  const fetchMock = installFetch({ 'PUT /posts/5/reaction': () => d.promise });
  const rec = recordPatches();
  await setup({ myReaction: 1 });
  const pressed = fireEvent.press(dislike());
  await waitFor(() => expect(callsTo(fetchMock, 'PUT', '/posts/5/reaction')).toHaveLength(1));
  expect(rec.patches[0]).toEqual({ likes: 2, dislikes: 2, myReaction: -1 });
  d.resolve(summaryOf(2, 2, -1));
  await pressed;
  expect(like()).toHaveTextContent('▲2');
  expect(dislike()).toHaveTextContent('▼2');
  expect(dislike()).toHaveAccessibleName('Remove dislike');
  rec.off();
});

it('reconciles with the server ReactionSummary', async () => {
  // Someone else liked in the meantime: server says 10 likes.
  installFetch({ 'PUT /posts/5/reaction': () => summaryOf(10, 0, 1) });
  await setup();
  await fireEvent.press(like());
  expect(like()).toHaveTextContent('▲10');
  expect(dislike()).toHaveTextContent('▼0');
});

it('rolls back and alerts on error', async () => {
  installFetch({ 'PUT /posts/5/reaction': () => apiError(401, 'UNAUTHORIZED', 'Unknown user') });
  await setup({ myReaction: -1 });
  await fireEvent.press(like());
  expect(like()).toHaveTextContent('▲3');
  expect(dislike()).toHaveTextContent('▼1');
  expect(dislike()).toHaveAccessibleName('Remove dislike');
  expect(alertSpy).toHaveBeenCalledWith('Could not update reaction', 'Unknown user');
});

it('ignores taps while a request is in flight', async () => {
  const d = deferred<Response>();
  const fetchMock = installFetch({ 'PUT /posts/5/reaction': () => d.promise });
  await setup();
  const first = fireEvent.press(like());
  await waitFor(() => expect(callsTo(fetchMock, 'PUT', '/posts/5/reaction')).toHaveLength(1));
  await fireEvent.press(like()); // ignored: returns immediately
  await fireEvent.press(dislike()); // ignored
  expect(callsTo(fetchMock, 'PUT', '/posts/5/reaction')).toHaveLength(1);
  d.resolve(summaryOf(4, 1, 1));
  await first;
  expect(like()).toHaveTextContent('▲4');
  // accepts taps again afterwards
  installFetch({ 'PUT /posts/5/reaction': () => summaryOf(3, 1, 0) });
  await fireEvent.press(like());
  expect(like()).toHaveAccessibleName('Like');
  expect(like()).toHaveTextContent('▲3');
});

it('comment chip calls onCommentsPress', async () => {
  const onComments = jest.fn();
  await render(<Harness initial={mkPost(5, author, { commentCount: 2 })} onComments={onComments} />);
  await fireEvent.press(screen.getByText('2'));
  expect(onComments).toHaveBeenCalled();
});
