import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useEffect } from 'react';
import { Pressable, Text } from 'react-native';
import { api, setApiUserId } from '../src/api/client';
import type { User } from '../src/api/types';
import { CurrentUserProvider, useCurrentUser } from '../src/state/CurrentUser';
import { BASE_URL, deferred, installFetch, jsonResponse, mkUser } from './helpers';

const KEY = 'blog.currentUserId';
const users: User[] = [mkUser(1, 'ana'), mkUser(2, 'bo'), mkUser(3, 'cy')];

function Probe() {
  const { currentUser, users: list, switchUser } = useCurrentUser();
  return (
    <>
      <Text testID="current">{currentUser.username}</Text>
      <Text testID="count">{list.length}</Text>
      <Pressable onPress={() => switchUser(3)}>
        <Text>switch-to-3</Text>
      </Pressable>
    </>
  );
}

function renderProvider(children = <Probe />) {
  return render(
    <CurrentUserProvider
      renderLoading={() => <Text>loading-gate</Text>}
      renderError={(msg, retry) => (
        <Pressable onPress={retry}>
          <Text>error-gate: {msg}</Text>
        </Pressable>
      )}
    >
      {children}
    </CurrentUserProvider>,
  );
}

let fetchMock: jest.Mock;

beforeEach(async () => {
  await AsyncStorage.clear();
  setApiUserId(null);
  fetchMock = installFetch({ 'GET /users': () => jsonResponse(200, users) });
});

it('shows the loading gate first, then children', async () => {
  const d = deferred<Response>();
  installFetch({ 'GET /users': () => d.promise });
  await renderProvider();
  expect(screen.getByText('loading-gate')).toBeTruthy();
  expect(screen.queryByTestId('current')).toBeNull();
  await act(async () => d.resolve(jsonResponse(200, users)));
  expect(await screen.findByTestId('current')).toHaveTextContent('ana');
});

it('uses the stored user id when it exists on the server', async () => {
  await AsyncStorage.setItem(KEY, '2');
  await renderProvider();
  expect(await screen.findByTestId('current')).toHaveTextContent('bo');
});

it('falls back to the first user and persists it when nothing is stored', async () => {
  await renderProvider();
  expect(await screen.findByTestId('current')).toHaveTextContent('ana');
  await waitFor(async () => expect(await AsyncStorage.getItem(KEY)).toBe('1'));
});

it('falls back to the first user when the stored id is stale', async () => {
  await AsyncStorage.setItem(KEY, '99');
  await renderProvider();
  expect(await screen.findByTestId('current')).toHaveTextContent('ana');
  await waitFor(async () => expect(await AsyncStorage.getItem(KEY)).toBe('1'));
});

it('falls back when the stored value is garbage', async () => {
  await AsyncStorage.setItem(KEY, 'abc');
  await renderProvider();
  expect(await screen.findByTestId('current')).toHaveTextContent('ana');
});

it('still works when AsyncStorage.getItem throws', async () => {
  (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(new Error('disk'));
  await renderProvider();
  expect(await screen.findByTestId('current')).toHaveTextContent('ana');
});

it('saves the id and updates X-User-Id when switching user', async () => {
  await renderProvider();
  await screen.findByTestId('current');
  await fireEvent.press(screen.getByText('switch-to-3'));
  expect(screen.getByTestId('current')).toHaveTextContent('cy');
  await waitFor(async () => expect(await AsyncStorage.getItem(KEY)).toBe('3'));
  fetchMock.mockClear();
  await act(() => api.listPosts().catch(() => undefined));
  expect(fetchMock.mock.calls[0][1].headers['X-User-Id']).toBe('3');
});

it('children never send a request without X-User-Id', async () => {
  await AsyncStorage.setItem(KEY, '2');
  function Child() {
    useEffect(() => {
      api.listPosts().catch(() => undefined);
    }, []);
    return <Text>child</Text>;
  }
  await renderProvider(<Child />);
  await screen.findByText('child');
  await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/posts'))).toBe(true));
  for (const [url, init] of fetchMock.mock.calls) {
    if (String(url) === `${BASE_URL}/users`) continue; // the gate's own bootstrap GET
    expect(init.headers['X-User-Id']).toBe('2');
  }
});

it('shows the error gate and can retry when GET /users fails', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
  await renderProvider();
  const err = await screen.findByText(/error-gate/);
  expect(err).toHaveTextContent(/Can't reach server/);
  await fireEvent.press(err);
  expect(await screen.findByTestId('current')).toHaveTextContent('ana');
});

it('shows an error when the server has no users', async () => {
  installFetch({ 'GET /users': () => jsonResponse(200, []) });
  await renderProvider();
  expect(await screen.findByText(/error-gate/)).toHaveTextContent(/no users/);
});

it('useCurrentUser throws outside the provider', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await expect(render(<Probe />)).rejects.toThrow(/CurrentUserProvider/);
});
