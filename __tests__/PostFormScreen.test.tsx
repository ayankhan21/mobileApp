import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { setApiUserId } from '../src/api/client';
import { PostFormScreen } from '../src/screens/PostFormScreen';
import { subscribe } from '../src/state/events';
import {
  apiError,
  bodyOf,
  callsTo,
  installFetch,
  jsonResponse,
  mkPost,
  mkUser,
  never,
  renderInApp,
  summary,
} from './helpers';
import type { Routes } from './helpers';

const ana = mkUser(1, 'ana');
const bo = mkUser(2, 'bo');

function routes(extra: Routes = {}) {
  return installFetch({
    'GET /users': () => jsonResponse(200, [ana, bo]),
    'GET /users/1': never,
    'GET /users/1/posts': never,
    'GET /users/2': never,
    'GET /users/2/posts': never,
    ...extra,
  });
}

const titleInput = () => screen.getByPlaceholderText('Give your post a title');
const bodyInput = () => screen.getByPlaceholderText("What's on your mind?");

let alertSpy: jest.SpyInstance;
beforeEach(async () => {
  await AsyncStorage.clear();
  setApiUserId(null);
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('create', () => {
  it('shows the empty form for the current user', async () => {
    routes();
    await renderInApp(<PostFormScreen />);
    expect(screen.getAllByText('New Post')).toHaveLength(2); // header + tab label
    expect(screen.getByText('Posting as Ana')).toBeTruthy();
    expect(screen.getByText('0/200')).toBeTruthy();
    expect(screen.getByText('0/10000')).toBeTruthy();
    // no errors before the first submit
    expect(screen.queryByText('Title is required')).toBeNull();
  });

  it('requires title and body (whitespace does not count)', async () => {
    const fetchMock = routes();
    await renderInApp(<PostFormScreen />);
    await fireEvent.changeText(titleInput(), '    ');
    await fireEvent.press(screen.getByText('Publish'));
    expect(screen.getByText('Title is required')).toBeTruthy();
    expect(screen.getByText('Body is required')).toBeTruthy();
    expect(callsTo(fetchMock, 'POST', '/posts')).toHaveLength(0);
  });

  it('rejects a title over 200 characters (after trimming)', async () => {
    const fetchMock = routes();
    await renderInApp(<PostFormScreen />);
    await fireEvent.changeText(titleInput(), 'x'.repeat(201));
    await fireEvent.changeText(bodyInput(), 'body');
    await fireEvent.press(screen.getByText('Publish'));
    expect(screen.getByText('Title must be at most 200 characters')).toBeTruthy();
    expect(screen.getByText('201/200')).toBeTruthy();
    expect(callsTo(fetchMock, 'POST', '/posts')).toHaveLength(0);
  });

  it('accepts exactly 200 title characters with surrounding whitespace', async () => {
    const created = mkPost(50, summary(ana));
    const fetchMock = routes({
      'POST /posts': () => jsonResponse(201, created),
      'GET /posts/50': () => jsonResponse(200, created),
      'GET /posts/50/comments': () => jsonResponse(200, []),
    });
    await renderInApp(<PostFormScreen />);
    await fireEvent.changeText(titleInput(), `  ${'x'.repeat(200)}  `);
    await fireEvent.changeText(bodyInput(), 'b');
    await fireEvent.press(screen.getByText('Publish'));
    expect(callsTo(fetchMock, 'POST', '/posts')).toHaveLength(1);
  });

  it('rejects a body over 10000 characters', async () => {
    const fetchMock = routes();
    await renderInApp(<PostFormScreen />);
    await fireEvent.changeText(titleInput(), 'Title');
    await fireEvent.changeText(bodyInput(), 'y'.repeat(10001));
    await fireEvent.press(screen.getByText('Publish'));
    expect(screen.getByText('Body must be at most 10000 characters')).toBeTruthy();
    expect(callsTo(fetchMock, 'POST', '/posts')).toHaveLength(0);
  });

  it('submits the trimmed payload, broadcasts postCreated, resets the form and opens the post', async () => {
    const created = mkPost(50, summary(ana), { title: 'My title', body: 'My body' });
    const fetchMock = routes({
      'POST /posts': () => jsonResponse(201, created),
      'GET /posts/50': () => jsonResponse(200, created),
      'GET /posts/50/comments': () => jsonResponse(200, []),
    });
    const onCreated = jest.fn();
    const off = subscribe('postCreated', onCreated);
    await renderInApp(<PostFormScreen />);
    await fireEvent.changeText(titleInput(), '  My title ');
    await fireEvent.changeText(bodyInput(), '\nMy body  ');
    await fireEvent.press(screen.getByText('Publish'));

    const [[, init]] = callsTo(fetchMock, 'POST', '/posts');
    expect(bodyOf(init)).toEqual({ title: 'My title', body: 'My body' });
    expect(init.headers['X-User-Id']).toBe('1');
    expect(onCreated).toHaveBeenCalledWith(created);
    // navigated to the new post's detail screen
    expect(await screen.findByText('No comments yet. Start the conversation!')).toBeTruthy();
    expect(screen.getByText('My body')).toBeTruthy();
    // the (now hidden) form was cleared; it is the first form in the tree (Feed tab root in this harness)
    const [form] = screen.getAllByPlaceholderText('Give your post a title', { includeHiddenElements: true });
    expect(form.props.value).toBe('');
    off();
  });

  it('alerts and keeps the input when the server rejects the post', async () => {
    routes({ 'POST /posts': () => apiError(400, 'VALIDATION_ERROR', 'title too long') });
    await renderInApp(<PostFormScreen />);
    await fireEvent.changeText(titleInput(), 'T');
    await fireEvent.changeText(bodyInput(), 'B');
    await fireEvent.press(screen.getByText('Publish'));
    expect(alertSpy).toHaveBeenCalledWith('Could not publish post', 'title too long');
    expect(titleInput().props.value).toBe('T');
  });
});

describe('edit', () => {
  const existing = mkPost(3, summary(ana), { title: 'Old title', body: 'Old body' });

  it('loads the post and saves a PATCH with the trimmed fields', async () => {
    const updated = { ...existing, title: 'New title', updatedAt: '2026-02-01T00:00:00.000Z' };
    const fetchMock = routes({
      'GET /posts/3': () => jsonResponse(200, existing),
      'PATCH /posts/3': () => jsonResponse(200, updated),
    });
    const onPatched = jest.fn();
    const off = subscribe('postPatched', onPatched);
    await renderInApp(<PostFormScreen postId={3} />, { asUserId: 1 });
    expect(await screen.findByDisplayValue('Old title')).toBeTruthy();
    expect(screen.getByText('Edit Post')).toBeTruthy();
    expect(screen.getByDisplayValue('Old body')).toBeTruthy();
    expect(screen.queryByText(/Posting as/)).toBeNull();

    await fireEvent.changeText(titleInput(), ' New title ');
    await fireEvent.press(screen.getByText('Save changes'));
    const [[, init]] = callsTo(fetchMock, 'PATCH', '/posts/3');
    expect(bodyOf(init)).toEqual({ title: 'New title', body: 'Old body' });
    expect(init.headers['X-User-Id']).toBe('1');
    expect(onPatched).toHaveBeenCalledWith({ id: 3, patch: updated });
    off();
  });

  it('validates the same limits when editing', async () => {
    const fetchMock = routes({ 'GET /posts/3': () => jsonResponse(200, existing) });
    await renderInApp(<PostFormScreen postId={3} />, { asUserId: 1 });
    await screen.findByDisplayValue('Old title');
    await fireEvent.changeText(bodyInput(), '   ');
    await fireEvent.press(screen.getByText('Save changes'));
    expect(screen.getByText('Body is required')).toBeTruthy();
    expect(callsTo(fetchMock, 'PATCH', '/posts/3')).toHaveLength(0);
  });

  it('refuses to edit someone else’s post', async () => {
    routes({ 'GET /posts/3': () => jsonResponse(200, existing) });
    await renderInApp(<PostFormScreen postId={3} />, { asUserId: 2 });
    expect(await screen.findByText('Only the author can edit this post.')).toBeTruthy();
    expect(screen.queryByText('Save changes')).toBeNull();
  });

  it('shows the load error', async () => {
    routes({ 'GET /posts/3': () => apiError(404, 'NOT_FOUND', 'Post not found') });
    await renderInApp(<PostFormScreen postId={3} />, { asUserId: 1 });
    expect(await screen.findByText('Post not found')).toBeTruthy();
  });

  it('alerts when saving fails', async () => {
    routes({
      'GET /posts/3': () => jsonResponse(200, existing),
      'PATCH /posts/3': () => apiError(403, 'FORBIDDEN', 'Not the author'),
    });
    await renderInApp(<PostFormScreen postId={3} />, { asUserId: 1 });
    await screen.findByDisplayValue('Old title');
    await fireEvent.press(screen.getByText('Save changes'));
    expect(alertSpy).toHaveBeenCalledWith('Could not save post', 'Not the author');
  });
});
