import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';
import type { AlertButton } from 'react-native';
import { setApiUserId } from '../src/api/client';
import type { Comment } from '../src/api/types';
import { PostDetailScreen } from '../src/screens/PostDetailScreen';
import { subscribe } from '../src/state/events';
import {
  apiError,
  callsTo,
  installFetch,
  jsonResponse,
  mkComment,
  mkPost,
  mkUser,
  never,
  noContent,
  pullToRefresh,
  renderInApp,
  scrollViewOf,
  summary,
} from './helpers';

const ana = mkUser(1, 'ana');
const bo = mkUser(2, 'bo');

const post = mkPost(7, summary(bo), { title: 'Detail title', body: 'Full body text', commentCount: 3 });
// Server returns oldest first.
const comments: Comment[] = [
  mkComment(1, 7, summary(bo), { body: 'first!' }),
  mkComment(2, 7, summary(ana), { body: 'my comment' }),
  mkComment(3, 7, summary(bo), { body: 'third' }),
];

function routes(extra: Parameters<typeof installFetch>[0] = {}) {
  return installFetch({
    'GET /users': () => jsonResponse(200, [ana, bo]),
    'GET /users/1': never,
    'GET /users/1/posts': never,
    'GET /users/2': never,
    'GET /users/2/posts': never,
    'GET /posts/7': () => jsonResponse(200, post),
    'GET /posts/7/comments': () => jsonResponse(200, comments),
    ...extra,
  });
}

let alertSpy: jest.SpyInstance;
beforeEach(async () => {
  await AsyncStorage.clear();
  setApiUserId(null);
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
afterEach(async () => jest.restoreAllMocks());

/** Presses the button with the given text in the most recent Alert.alert call. */
async function pressAlertButton(text: string) {
  const buttons = alertSpy.mock.calls[alertSpy.mock.calls.length - 1][2] as AlertButton[];
  const btn = buttons.find((b) => b.text === text);
  expect(btn).toBeDefined();
  await act(async () => {
    await btn!.onPress?.();
  });
}

async function open(asUserId = 1) {
  await renderInApp(<PostDetailScreen postId={7} />, { asUserId });
  await screen.findByText('Detail title');
}

it('shows the full post and comments oldest-first', async () => {
  routes();
  await open();
  expect(screen.getByText('Full body text')).toBeTruthy();
  expect(screen.getByText('Comments (3)')).toBeTruthy();
  const bodies = screen.getAllByText(/^(first!|my comment|third)$/).map((n) => n.props.children);
  expect(bodies).toEqual(['first!', 'my comment', 'third']);
});

it('shows an error with retry when the post is missing', async () => {
  routes({ 'GET /posts/7': () => apiError(404, 'NOT_FOUND', 'Post not found') });
  await renderInApp(<PostDetailScreen postId={7} />, { asUserId: 1 });
  expect(await screen.findByText('Post not found')).toBeTruthy();
  expect(screen.getByText('Try again')).toBeTruthy();
});

it('shows an empty comments message', async () => {
  routes({ 'GET /posts/7/comments': () => jsonResponse(200, []) });
  await open();
  expect(screen.getByText('No comments yet. Start the conversation!')).toBeTruthy();
});

describe('adding a comment', () => {
  it('posts the trimmed body, appends it and clears the input', async () => {
    const created = mkComment(4, 7, summary(ana), { body: 'new one' });
    const fetchMock = routes({ 'POST /posts/7/comments': () => jsonResponse(201, created) });
    const patched = jest.fn();
    const off = subscribe('postPatched', patched);
    await open();
    const input = screen.getByPlaceholderText('Comment as Ana…');
    await fireEvent.changeText(input, '   new one  ');
    await fireEvent.press(screen.getByText('Send'));
    const [[, init]] = callsTo(fetchMock, 'POST', '/posts/7/comments');
    expect(JSON.parse(init.body as string)).toEqual({ body: 'new one' });
    expect(init.headers['X-User-Id']).toBe('1');
    expect(screen.getByText('new one')).toBeTruthy();
    expect(screen.getByText('Comments (4)')).toBeTruthy();
    expect(input.props.value).toBe('');
    expect(patched).toHaveBeenCalledWith({ id: 7, patch: { commentCount: 4 } });
    off();
  });

  it('does not send an empty / whitespace comment', async () => {
    const fetchMock = routes();
    await open();
    await fireEvent.changeText(screen.getByPlaceholderText('Comment as Ana…'), '    ');
    await fireEvent.press(screen.getByText('Send'));
    expect(callsTo(fetchMock, 'POST', '/posts/7/comments')).toHaveLength(0);
  });

  it('blocks comments over 2000 characters and shows the counter', async () => {
    const fetchMock = routes();
    await open();
    await fireEvent.changeText(screen.getByPlaceholderText('Comment as Ana…'), 'x'.repeat(2001));
    expect(screen.getByText('2001/2000 characters')).toBeTruthy();
    await fireEvent.press(screen.getByText('Send'));
    expect(callsTo(fetchMock, 'POST', '/posts/7/comments')).toHaveLength(0);
  });

  it('allows exactly 2000 characters', async () => {
    const fetchMock = routes({
      'POST /posts/7/comments': () => jsonResponse(201, mkComment(9, 7, summary(ana), { body: 'x'.repeat(2000) })),
    });
    await open();
    await fireEvent.changeText(screen.getByPlaceholderText('Comment as Ana…'), 'x'.repeat(2000));
    await fireEvent.press(screen.getByText('Send'));
    expect(callsTo(fetchMock, 'POST', '/posts/7/comments')).toHaveLength(1);
  });

  it('measures the limit after trimming, so surrounding spaces do not block a 2000-char comment', async () => {
    const body = 'x'.repeat(2000);
    const fetchMock = routes({
      'POST /posts/7/comments': () => jsonResponse(201, mkComment(9, 7, summary(ana), { body })),
    });
    await open();
    await fireEvent.changeText(screen.getByPlaceholderText('Comment as Ana…'), `   ${body}   `);
    expect(screen.queryByText(/characters$/)).toBeNull();
    await fireEvent.press(screen.getByText('Send'));
    const [[, init]] = callsTo(fetchMock, 'POST', '/posts/7/comments');
    expect(JSON.parse(init.body as string)).toEqual({ body });
  });

  it('alerts and keeps the draft when the server rejects it', async () => {
    routes({ 'POST /posts/7/comments': () => apiError(400, 'VALIDATION_ERROR', 'body too long') });
    await open();
    const input = screen.getByPlaceholderText('Comment as Ana…');
    await fireEvent.changeText(input, 'hello');
    await fireEvent.press(screen.getByText('Send'));
    expect(alertSpy).toHaveBeenCalledWith('Could not add comment', 'body too long');
    expect(input.props.value).toBe('hello');
  });
});

describe('deleting a comment', () => {
  it('only shows Delete on my own comments', async () => {
    routes();
    await open(1);
    // Exactly one "Delete" link (my comment); post is Bo's so no post Delete button.
    expect(screen.getAllByText('Delete')).toHaveLength(1);
  });

  it('asks for confirmation, then deletes on the destructive button', async () => {
    const fetchMock = routes({ 'DELETE /comments/2': () => noContent() });
    await open(1);
    await fireEvent.press(screen.getByText('Delete'));
    expect(alertSpy).toHaveBeenCalledWith('Delete comment?', expect.any(String), expect.any(Array));
    const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
    expect(buttons.find((b) => b.text === 'Delete')?.style).toBe('destructive');
    expect(callsTo(fetchMock, 'DELETE', '/comments/2')).toHaveLength(0); // not before confirming
    await pressAlertButton('Delete');
    expect(callsTo(fetchMock, 'DELETE', '/comments/2')).toHaveLength(1);
    expect(screen.queryByText('my comment')).toBeNull();
    expect(screen.getByText('Comments (2)')).toBeTruthy();
  });

  it('cancel does nothing', async () => {
    const fetchMock = routes();
    await open(1);
    await fireEvent.press(screen.getByText('Delete'));
    await pressAlertButton('Cancel');
    expect(callsTo(fetchMock, 'DELETE', '/comments/2')).toHaveLength(0);
    expect(screen.getByText('my comment')).toBeTruthy();
  });

  it('keeps the comment and alerts when the delete fails', async () => {
    routes({ 'DELETE /comments/2': () => apiError(403, 'FORBIDDEN', 'Not yours') });
    await open(1);
    await fireEvent.press(screen.getByText('Delete'));
    await pressAlertButton('Delete');
    expect(screen.getByText('my comment')).toBeTruthy();
    expect(alertSpy).toHaveBeenLastCalledWith('Could not delete comment', 'Not yours');
  });
});

describe('post owner actions', () => {
  it('non-authors do not see Edit/Delete for the post', async () => {
    routes();
    await open(1);
    expect(screen.queryByText('Edit')).toBeNull();
  });

  it('author sees Edit, which opens the edit form', async () => {
    routes();
    await open(2);
    await fireEvent.press(screen.getByText('Edit'));
    expect(await screen.findByText('Edit Post')).toBeTruthy();
    expect(await screen.findByDisplayValue('Detail title')).toBeTruthy();
  });

  it('author can delete the post after confirming', async () => {
    const fetchMock = routes({ 'DELETE /posts/7': () => noContent() });
    const deleted = jest.fn();
    const off = subscribe('postDeleted', deleted);
    await open(2);
    // Bo authored comments 1 and 3 -> those Delete links + the post's Delete button.
    const postDelete = screen.getAllByRole('button', { name: 'Delete' });
    await fireEvent.press(postDelete[postDelete.length - 1]);
    expect(alertSpy).toHaveBeenLastCalledWith('Delete post?', expect.any(String), expect.any(Array));
    await pressAlertButton('Delete');
    expect(callsTo(fetchMock, 'DELETE', '/posts/7')).toHaveLength(1);
    expect(deleted).toHaveBeenCalledWith(7);
    off();
  });
});

it('reacting on the detail page updates the counts', async () => {
  routes({
    'PUT /posts/7/reaction': () => jsonResponse(200, { postId: 7, likes: 1, dislikes: 0, myReaction: 1 }),
  });
  await open(1);
  await fireEvent.press(screen.getByLabelText('Like'));
  expect(screen.getByLabelText('Remove like')).toHaveTextContent('▲1');
});

it('pull-to-refresh refetches post and comments', async () => {
  let latest = comments;
  const fetchMock = routes({ 'GET /posts/7/comments': () => jsonResponse(200, latest) });
  await open(1);
  latest = [...comments, mkComment(8, 7, summary(bo), { body: 'fresh reply' })];
  await pullToRefresh(scrollViewOf(screen.getByText('Detail title')));
  expect(await screen.findByText('fresh reply')).toBeTruthy();
  expect(callsTo(fetchMock, 'GET', '/posts/7')).toHaveLength(2);
  expect(callsTo(fetchMock, 'GET', '/posts/7/comments')).toHaveLength(2);
});
