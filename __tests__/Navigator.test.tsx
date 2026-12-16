import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { BackHandler, Pressable, Text, View } from 'react-native';
import { TabBar } from '../src/components/TabBar';
import { Navigator, useIsFocused, useNav } from '../src/nav/Navigator';
import type { Route } from '../src/nav/Navigator';

type BackFn = () => boolean | null | undefined;
let backHandlers: BackFn[];
let removeSpy: jest.Mock;

beforeEach(async () => {
  backHandlers = [];
  removeSpy = jest.fn();
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, fn) => {
    backHandlers.push(fn as BackFn);
    return { remove: removeSpy };
  });
});

afterEach(async () => jest.restoreAllMocks());

/** Simulates the Android hardware back button; returns whether it was handled. */
async function pressBack(): Promise<boolean> {
  let handled = false;
  await act(() => {
    handled = !!backHandlers[backHandlers.length - 1]?.();
  });
  return handled;
}

function label(route: Route): string {
  switch (route.name) {
    case 'feed':
      return 'Feed root';
    case 'post':
      return `Post ${route.postId}`;
    case 'postForm':
      return route.postId ? `Edit ${route.postId}` : 'Create root';
    case 'profile':
      return route.userId ? `Profile ${route.userId}` : 'Profile root';
  }
}

function TestScreen({ route }: { route: Route }) {
  const nav = useNav();
  const focused = useIsFocused();
  const name = label(route);
  return (
    <View>
      <Text testID="screen">{name}</Text>
      <Text>{`${name} focused=${focused}`}</Text>
      <Text>{`canGoBack=${nav.canGoBack}`}</Text>
      <Pressable onPress={() => nav.push({ name: 'post', postId: 1 })}>
        <Text>push post 1</Text>
      </Pressable>
      <Pressable onPress={() => nav.push({ name: 'profile', userId: 7 })}>
        <Text>push profile 7</Text>
      </Pressable>
      <Pressable onPress={nav.pop}>
        <Text>pop</Text>
      </Pressable>
      <Pressable onPress={() => nav.resetTo('feed', { name: 'post', postId: 42 })}>
        <Text>reset to feed+post 42</Text>
      </Pressable>
    </View>
  );
}

function renderNav() {
  return render(
    <Navigator
      renderRoute={(route) => <TestScreen route={route} />}
      renderTabBar={(tab, select) => <TabBar active={tab} onSelect={select} />}
    />,
  );
}

const visible = () => screen.getByTestId('screen').props.children as string;

it('starts on the Feed tab root', async () => {
  await renderNav();
  expect(visible()).toBe('Feed root');
  expect(screen.getByText('canGoBack=false')).toBeTruthy();
  expect(screen.getByRole('tab', { name: /Feed/ })).toBeSelected();
});

it('push shows the new screen and pop returns', async () => {
  await renderNav();
  await fireEvent.press(screen.getByText('push post 1'));
  expect(visible()).toBe('Post 1');
  expect(screen.getByText('canGoBack=true')).toBeTruthy();
  await fireEvent.press(screen.getByText('pop'));
  expect(visible()).toBe('Feed root');
});

it('pop on a tab root is a no-op', async () => {
  await renderNav();
  await fireEvent.press(screen.getByText('pop'));
  expect(visible()).toBe('Feed root');
});

it('keeps covered screens mounted but unfocused', async () => {
  await renderNav();
  await fireEvent.press(screen.getByText('push post 1'));
  expect(screen.getByText('Feed root focused=false', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.getByText('Post 1 focused=true')).toBeTruthy();
});

it('switches tabs and keeps each tab stack', async () => {
  await renderNav();
  await fireEvent.press(screen.getByText('push post 1'));
  await fireEvent.press(screen.getByRole('tab', { name: /Profile/ }));
  expect(visible()).toBe('Profile root');
  expect(screen.getByRole('tab', { name: /Profile/ })).toBeSelected();
  await fireEvent.press(screen.getByRole('tab', { name: /New Post/ }));
  expect(visible()).toBe('Create root');
  await fireEvent.press(screen.getByRole('tab', { name: /Feed/ }));
  expect(visible()).toBe('Post 1'); // feed stack preserved
});

it('pressing the active tab pops it to its root', async () => {
  await renderNav();
  await fireEvent.press(screen.getByText('push post 1'));
  await fireEvent.press(screen.getByText('push profile 7'));
  await fireEvent.press(screen.getByRole('tab', { name: /Feed/ }));
  expect(visible()).toBe('Feed root');
});

it('resetTo switches tab, resets its stack and pushes the route', async () => {
  await renderNav();
  await fireEvent.press(screen.getByText('push profile 7')); // feed: root, profile 7
  await fireEvent.press(screen.getByRole('tab', { name: /New Post/ }));
  await fireEvent.press(screen.getByText('reset to feed+post 42'));
  expect(visible()).toBe('Post 42');
  expect(screen.getByRole('tab', { name: /Feed/ })).toBeSelected();
  await fireEvent.press(screen.getByText('pop'));
  expect(visible()).toBe('Feed root'); // profile 7 was dropped
});

describe('Android hardware back', () => {
  it('registers exactly one listener and removes it on unmount', async () => {
    const { unmount } = await renderNav();
    expect(BackHandler.addEventListener).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
    await unmount();
    expect(removeSpy).toHaveBeenCalled();
  });

  it('pops the active stack when it has history', async () => {
    await renderNav();
    await fireEvent.press(screen.getByText('push post 1'));
    await fireEvent.press(screen.getByText('push profile 7'));
    expect(await pressBack()).toBe(true);
    expect(visible()).toBe('Post 1');
    expect(await pressBack()).toBe(true);
    expect(visible()).toBe('Feed root');
  });

  it('goes to the Feed tab from another tab root instead of exiting', async () => {
    await renderNav();
    await fireEvent.press(screen.getByRole('tab', { name: /Profile/ }));
    expect(await pressBack()).toBe(true);
    expect(visible()).toBe('Feed root');
  });

  it('pops a non-feed tab before leaving it', async () => {
    await renderNav();
    await fireEvent.press(screen.getByRole('tab', { name: /Profile/ }));
    await fireEvent.press(screen.getByText('push post 1'));
    expect(await pressBack()).toBe(true);
    expect(visible()).toBe('Profile root');
  });

  it('lets the OS exit only on the Feed root', async () => {
    await renderNav();
    expect(await pressBack()).toBe(false);
    expect(visible()).toBe('Feed root');
  });
});

it('useNav throws outside the Navigator', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await expect(render(<TestScreen route={{ name: 'feed' }} />)).rejects.toThrow(/Navigator/);
});
