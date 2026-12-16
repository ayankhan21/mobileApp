import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

// Minimal state-based navigator: one stack per bottom tab.
export type Route =
  | { name: 'feed' }
  | { name: 'post'; postId: number }
  | { name: 'postForm'; postId?: number }
  | { name: 'profile'; userId?: number }; // undefined = current user

export type TabName = 'feed' | 'create' | 'profile';

const TAB_ROOTS: Record<TabName, Route> = {
  feed: { name: 'feed' },
  create: { name: 'postForm' },
  profile: { name: 'profile' },
};

type Entry = { key: string; route: Route };

type NavState = { tab: TabName; stacks: Record<TabName, Entry[]> };

type NavContextValue = {
  tab: TabName;
  push: (route: Route) => void;
  pop: () => void;
  /** Switch tab; pressing the active tab pops it to its root. */
  selectTab: (tab: TabName) => void;
  /** Switch to `tab`, reset it to its root, then optionally push `route`. */
  resetTo: (tab: TabName, route?: Route) => void;
  canGoBack: boolean;
};

const NavContext = createContext<NavContextValue | null>(null);

let keySeq = 0;
const entry = (route: Route): Entry => ({ key: `r${++keySeq}`, route });

const initialState = (): NavState => ({
  tab: 'feed',
  stacks: {
    feed: [entry(TAB_ROOTS.feed)],
    create: [entry(TAB_ROOTS.create)],
    profile: [entry(TAB_ROOTS.profile)],
  },
});

type Props = {
  renderRoute: (route: Route) => ReactNode;
  renderTabBar: (tab: TabName, select: (tab: TabName) => void) => ReactNode;
};

export function Navigator({ renderRoute, renderTabBar }: Props) {
  const [state, setState] = useState<NavState>(initialState);
  const stateRef = useRef(state);
  stateRef.current = state;

  const push = useCallback((route: Route) => {
    setState((s) => ({ ...s, stacks: { ...s.stacks, [s.tab]: [...s.stacks[s.tab], entry(route)] } }));
  }, []);

  const pop = useCallback(() => {
    setState((s) => {
      const stack = s.stacks[s.tab];
      if (stack.length <= 1) return s;
      return { ...s, stacks: { ...s.stacks, [s.tab]: stack.slice(0, -1) } };
    });
  }, []);

  const selectTab = useCallback((tab: TabName) => {
    setState((s) => {
      if (s.tab === tab) {
        const stack = s.stacks[tab];
        if (stack.length <= 1) return s;
        return { ...s, stacks: { ...s.stacks, [tab]: stack.slice(0, 1) } };
      }
      return { ...s, tab };
    });
  }, []);

  const resetTo = useCallback((tab: TabName, route?: Route) => {
    setState((s) => {
      const root = s.stacks[tab][0];
      return {
        tab,
        stacks: { ...s.stacks, [tab]: route ? [root, entry(route)] : [root] },
      };
    });
  }, []);

  // Android hardware back: pop the active stack, else go to Feed, else exit.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const s = stateRef.current;
      if (s.stacks[s.tab].length > 1) {
        pop();
        return true;
      }
      if (s.tab !== 'feed') {
        selectTab('feed');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [pop, selectTab]);

  const canGoBack = state.stacks[state.tab].length > 1;
  const value = useMemo<NavContextValue>(
    () => ({ tab: state.tab, push, pop, selectTab, resetTo, canGoBack }),
    [state.tab, push, pop, selectTab, resetTo, canGoBack],
  );

  // All screens stay mounted (so scroll position/state survive); only the
  // top screen of the active tab is visible.
  const tabs = Object.keys(state.stacks) as TabName[];
  return (
    <NavContext.Provider value={value}>
      <View style={styles.flex}>
        {tabs.map((tab) =>
          state.stacks[tab].map((e, i, arr) => {
            const visible = tab === state.tab && i === arr.length - 1;
            return (
              <View
                key={e.key}
                style={[StyleSheet.absoluteFill, !visible && styles.hidden]}
                pointerEvents={visible ? 'auto' : 'none'}
              >
                <ScreenFocus visible={visible}>{renderRoute(e.route)}</ScreenFocus>
              </View>
            );
          }),
        )}
      </View>
      {renderTabBar(state.tab, selectTab)}
    </NavContext.Provider>
  );
}

const FocusContext = createContext(true);

function ScreenFocus({ visible, children }: { visible: boolean; children: ReactNode }) {
  return <FocusContext.Provider value={visible}>{children}</FocusContext.Provider>;
}

/** True when the screen is the visible one. */
export function useIsFocused(): boolean {
  return useContext(FocusContext);
}

export function useNav(): NavContextValue {
  const ctx = useContext(NavContext);
  if (!ctx) throw new Error('useNav must be used inside Navigator');
  return ctx;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hidden: { display: 'none' },
});
