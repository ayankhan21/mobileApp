import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { setApiUserId } from '../src/api/client';
import type { User, UserProfile } from '../src/api/types';
import { ProfileScreen } from '../src/screens/ProfileScreen';
import { subscribe } from '../src/state/events';
import { apiError, bodyOf, callsTo, installFetch, jsonResponse, mkPost, mkUser, renderInApp, summary } from './helpers';
import type { Routes } from './helpers';

const ana = mkUser(1, 'ana', { bio: 'Ana writes about tea' });
const bo = mkUser(2, 'bo', { bio: '' });
const cy = mkUser(3, 'cy');

const profileOf = (u: User, stats = { posts: 2, likesReceived: 5, comments: 4 }): UserProfile => ({ ...u, stats });

function routes(extra: Routes = {}) {
  return installFetch({
    'GET /users': () => jsonResponse(200, [ana, bo, cy]),
    'GET /users/1': () => jsonResponse(200, profileOf(ana)),
    'GET /users/1/posts': () =>
      jsonResponse(200, [mkPost(11, summary(ana), { title: 'Ana post A' }), mkPost(12, summary(ana), { title: 'Ana post B' })]),
    'GET /users/2': () => jsonResponse(200, profileOf(bo, { posts: 1, likesReceived: 0, comments: 9 })),
    'GET /users/2/posts': () => jsonResponse(200, [mkPost(21, summary(bo), { title: 'Bo post' })]),
    'GET /users/3': () => jsonResponse(200, profileOf(cy)),
    'GET /users/3/posts': () => jsonResponse(200, []),
    ...extra,
  });
}

let alertSpy: jest.SpyInstance;
beforeEach(async () => {
  await AsyncStorage.clear();
  setApiUserId(null);
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('own profile', () => {
  it('shows name, @username, bio, stats and my posts', async () => {
    routes();
    await renderInApp(<ProfileScreen />, { asUserId: 1 });
    expect(await screen.findByText('My Profile')).toBeTruthy();
    expect(screen.getAllByText('@ana').length).toBeGreaterThan(0); // header (+ post cards)
    expect(screen.getByText('Ana writes about tea')).toBeTruthy();
    expect(screen.getByText('Posts').parent).toHaveTextContent('2Posts');
    expect(screen.getByText('Likes received').parent).toHaveTextContent('5Likes received');
    expect(screen.getByText('Comments').parent).toHaveTextContent('4Comments');
    expect(screen.getByText('My posts')).toBeTruthy();
    expect(screen.getByText('Ana post A')).toBeTruthy();
    expect(screen.getByText('Ana post B')).toBeTruthy();
    expect(screen.getByText('Edit profile')).toBeTruthy();
    expect(screen.getByText('Switch user')).toBeTruthy();
  });

  it('treats an explicit userId equal to the current user as own profile', async () => {
    routes();
    await renderInApp(<ProfileScreen userId={1} />, { asUserId: 1 });
    expect(await screen.findByText('My Profile')).toBeTruthy();
    expect(screen.getByText('Edit profile')).toBeTruthy();
  });

  it('shows an empty-posts state', async () => {
    routes();
    await renderInApp(<ProfileScreen />, { asUserId: 3 });
    expect(await screen.findByText('Use the New Post tab to write your first one.')).toBeTruthy();
  });
});

describe("someone else's profile", () => {
  it('shows their profile without edit or switch controls', async () => {
    routes();
    await renderInApp(<ProfileScreen userId={2} />, { asUserId: 1 });
    expect(await screen.findByText('Posts by Bo')).toBeTruthy();
    expect(screen.getAllByText('Profile', { exact: true })).toHaveLength(2); // header + tab label
    expect(screen.queryByText('My Profile')).toBeNull();
    expect(screen.getAllByText('@bo').length).toBeGreaterThan(0);
    expect(screen.getByText('No bio yet.')).toBeTruthy();
    expect(screen.getByText('Bo post')).toBeTruthy();
    expect(screen.queryByText('Edit profile')).toBeNull();
    expect(screen.queryByText('Switch user')).toBeNull();
  });

  it('tapping an author on a post card pushes their profile', async () => {
    routes();
    await renderInApp(<ProfileScreen userId={2} />, { asUserId: 1 });
    await screen.findByText('Bo post');
    expect(screen.queryByLabelText('Back')).toBeNull();
    await fireEvent.press(screen.getByLabelText("Open Bo's profile"));
    expect(await screen.findByLabelText('Back')).toBeTruthy();
    expect(await screen.findByText('Posts by Bo')).toBeTruthy();
  });

  it('shows an error when the user does not exist', async () => {
    routes({ 'GET /users/99': () => apiError(404, 'NOT_FOUND', 'User not found') });
    await renderInApp(<ProfileScreen userId={99} />, { asUserId: 1 });
    expect(await screen.findByText('User not found')).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
  });
});

describe('editing my profile', () => {
  const nameInput = () => screen.getByPlaceholderText('Your name');
  const bioInput = () => screen.getByPlaceholderText('Tell people about yourself');

  async function startEditing() {
    await renderInApp(<ProfileScreen />, { asUserId: 1 });
    await fireEvent.press(await screen.findByText('Edit profile'));
  }

  it('prefills the form and PATCHes trimmed displayName and bio', async () => {
    const updated: User = { ...ana, displayName: 'Ana B', bio: 'New bio' };
    const fetchMock = routes({ 'PATCH /users/1': () => jsonResponse(200, updated) });
    const onUpdated = jest.fn();
    const off = subscribe('userUpdated', onUpdated);
    await startEditing();
    expect(nameInput().props.value).toBe('Ana');
    expect(bioInput().props.value).toBe('Ana writes about tea');

    await fireEvent.changeText(nameInput(), '  Ana B ');
    await fireEvent.changeText(bioInput(), ' New bio  ');
    await fireEvent.press(screen.getByText('Save'));

    const [[, init]] = callsTo(fetchMock, 'PATCH', '/users/1');
    expect(bodyOf(init)).toEqual({ displayName: 'Ana B', bio: 'New bio' });
    expect(init.headers['X-User-Id']).toBe('1');
    expect(onUpdated).toHaveBeenCalledWith(updated);
    expect(await screen.findByText('New bio')).toBeTruthy();
    expect(screen.queryByPlaceholderText('Your name')).toBeNull();
    off();
  });

  it('requires a display name', async () => {
    const fetchMock = routes();
    await startEditing();
    await fireEvent.changeText(nameInput(), '   ');
    expect(screen.getByText('Display name is required')).toBeTruthy();
    await fireEvent.press(screen.getByText('Save'));
    expect(callsTo(fetchMock, 'PATCH', '/users/1')).toHaveLength(0);
  });

  it('limits display name to 50 and bio to 280 characters', async () => {
    const fetchMock = routes({ 'PATCH /users/1': () => jsonResponse(200, ana) });
    await startEditing();
    await fireEvent.changeText(nameInput(), 'n'.repeat(51));
    expect(screen.getByText('At most 50 characters')).toBeTruthy();
    await fireEvent.changeText(nameInput(), 'n'.repeat(50));
    expect(screen.queryByText('At most 50 characters')).toBeNull();

    await fireEvent.changeText(bioInput(), 'b'.repeat(281));
    expect(screen.getByText('At most 280 characters')).toBeTruthy();
    await fireEvent.press(screen.getByText('Save'));
    expect(callsTo(fetchMock, 'PATCH', '/users/1')).toHaveLength(0);

    await fireEvent.changeText(bioInput(), 'b'.repeat(280));
    await fireEvent.press(screen.getByText('Save'));
    expect(callsTo(fetchMock, 'PATCH', '/users/1')).toHaveLength(1);
  });

  it('allows an empty bio (0–280)', async () => {
    const fetchMock = routes({ 'PATCH /users/1': () => jsonResponse(200, { ...ana, bio: '' }) });
    await startEditing();
    await fireEvent.changeText(bioInput(), '');
    await fireEvent.press(screen.getByText('Save'));
    expect(bodyOf(callsTo(fetchMock, 'PATCH', '/users/1')[0][1])).toEqual({ displayName: 'Ana', bio: '' });
  });

  it('cancel leaves the profile unchanged', async () => {
    const fetchMock = routes();
    await startEditing();
    await fireEvent.changeText(nameInput(), 'Changed');
    await fireEvent.press(screen.getByText('Cancel'));
    expect(screen.queryByPlaceholderText('Your name')).toBeNull();
    expect(screen.getByText('Ana writes about tea')).toBeTruthy();
    expect(callsTo(fetchMock, 'PATCH', '/users/1')).toHaveLength(0);
  });

  it('alerts and stays in edit mode when saving fails', async () => {
    routes({ 'PATCH /users/1': () => apiError(403, 'FORBIDDEN', 'You can only edit yourself') });
    await startEditing();
    await fireEvent.press(screen.getByText('Save'));
    expect(alertSpy).toHaveBeenCalledWith('Could not save profile', 'You can only edit yourself');
    expect(nameInput()).toBeTruthy();
  });
});

describe('switching user', () => {
  it('lists users, marks the current one, and switches + persists on tap', async () => {
    const fetchMock = routes();
    await renderInApp(<ProfileScreen />, { asUserId: 1 });
    await fireEvent.press(await screen.findByText('Switch user'));
    expect(screen.getByText('Act as another user')).toBeTruthy();
    expect(screen.getByText('Current')).toBeTruthy();
    expect(screen.getByText('@cy')).toBeTruthy();

    fetchMock.mockClear();
    await fireEvent.press(screen.getByText('@bo'));

    // now acting as Bo: own profile reloads for Bo
    expect(await screen.findByText('My posts')).toBeTruthy();
    expect(await screen.findByText('Bo post')).toBeTruthy();
    expect(screen.queryByText('Act as another user')).toBeNull(); // picker closes
    await waitFor(async () => expect(await AsyncStorage.getItem('blog.currentUserId')).toBe('2'));
    const [[, init]] = callsTo(fetchMock, 'GET', '/users/2');
    expect(init.headers['X-User-Id']).toBe('2');
  });

  it('Hide users collapses the picker', async () => {
    routes();
    await renderInApp(<ProfileScreen />, { asUserId: 1 });
    await fireEvent.press(await screen.findByText('Switch user'));
    await fireEvent.press(screen.getByText('Hide users'));
    expect(screen.queryByText('Act as another user')).toBeNull();
  });
});
