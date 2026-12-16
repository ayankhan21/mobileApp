import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { api, errorMessage } from '../api/client';
import type { Post } from '../api/types';
import { Header } from '../components/Header';
import { PostCard } from '../components/PostCard';
import { EmptyView, ErrorView, LoadingView } from '../components/StateViews';
import { useCurrentUser } from '../state/CurrentUser';
import { subscribe, usePostListSync } from '../state/events';
import { colors, spacing } from '../theme';

const PAGE_SIZE = 20;

export function FeedScreen() {
  const { currentUser } = useCurrentUser();
  const [posts, setPosts] = useState<Post[]>([]);
  const [total, setTotal] = useState(0);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const busy = useRef(false);
  const reqId = useRef(0);

  usePostListSync(setPosts);

  const loadFirstPage = useCallback(async (mode: 'initial' | 'refresh') => {
    const id = ++reqId.current;
    busy.current = true;
    if (mode === 'initial') setInitialLoading(true);
    else setRefreshing(true);
    try {
      const page = await api.listPosts(PAGE_SIZE, 0);
      if (id !== reqId.current) return;
      setPosts(page.items);
      setTotal(page.total);
      setError(null);
      setMoreError(null);
    } catch (e) {
      if (id !== reqId.current) return;
      setError(errorMessage(e));
    } finally {
      if (id === reqId.current) {
        busy.current = false;
        setInitialLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  // Reload when the current user changes (myReaction is per-user).
  useEffect(() => {
    loadFirstPage('initial');
  }, [currentUser.id, loadFirstPage]);

  // New/deleted posts shift offsets, so refetch from the top.
  useEffect(() => {
    const offCreate = subscribe('postCreated', () => loadFirstPage('refresh'));
    const offDelete = subscribe('postDeleted', () => loadFirstPage('refresh'));
    return () => {
      offCreate();
      offDelete();
    };
  }, [loadFirstPage]);

  const loadMore = useCallback(async () => {
    if (busy.current || posts.length >= total) return;
    const id = reqId.current;
    busy.current = true;
    setLoadingMore(true);
    try {
      const page = await api.listPosts(PAGE_SIZE, posts.length);
      if (id !== reqId.current) return;
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...page.items.filter((p) => !seen.has(p.id))];
      });
      setTotal(page.total);
      setMoreError(null);
    } catch (e) {
      if (id === reqId.current) setMoreError(errorMessage(e));
    } finally {
      if (id === reqId.current) {
        busy.current = false;
        setLoadingMore(false);
      }
    }
  }, [posts.length, total]);

  let content;
  if (initialLoading) {
    content = <LoadingView label="Loading posts…" />;
  } else if (error && posts.length === 0) {
    content = <ErrorView message={error} onRetry={() => loadFirstPage('initial')} />;
  } else {
    content = (
      <FlatList
        data={posts}
        keyExtractor={(p) => String(p.id)}
        renderItem={({ item }) => <PostCard post={item} />}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadFirstPage('refresh')}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={
          error ? <Text style={styles.banner}>Couldn't refresh: {error}</Text> : undefined
        }
        ListEmptyComponent={
          <EmptyView title="No posts yet" subtitle="Be the first — tap New Post below." />
        }
        ListFooterComponent={
          loadingMore ? (
            <ActivityIndicator style={styles.footer} color={colors.primary} />
          ) : moreError ? (
            <Text style={styles.footerError} onPress={loadMore}>
              {moreError} — tap to retry
            </Text>
          ) : posts.length > 0 && posts.length >= total ? (
            <Text style={styles.end}>You're all caught up</Text>
          ) : undefined
        }
      />
    );
  }

  return (
    <View style={styles.screen}>
      <Header title="Feed" />
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  list: { paddingTop: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  footer: { marginVertical: spacing.lg },
  footerError: { textAlign: 'center', color: colors.danger, margin: spacing.lg },
  end: { textAlign: 'center', color: colors.textFaint, marginVertical: spacing.lg, fontSize: 13 },
  banner: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    padding: spacing.md,
    borderRadius: 8,
    backgroundColor: colors.dislikeSoft,
    color: colors.danger,
  },
});
