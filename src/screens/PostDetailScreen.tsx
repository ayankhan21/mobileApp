import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { api, errorMessage } from '../api/client';
import { LIMITS } from '../api/types';
import type { Comment, Post } from '../api/types';
import { AuthorRow } from '../components/AuthorRow';
import { Button } from '../components/Button';
import { Header } from '../components/Header';
import { ReactionBar } from '../components/ReactionBar';
import { ErrorView, LoadingView } from '../components/StateViews';
import { useNav } from '../nav/Navigator';
import { useCurrentUser } from '../state/CurrentUser';
import { emit, subscribe } from '../state/events';
import { colors, radius, shadow, spacing } from '../theme';
import { formatDate, relativeTime } from '../utils/time';

export function PostDetailScreen({ postId }: { postId: number }) {
  const nav = useNav();
  const { currentUser } = useCurrentUser();
  const [post, setPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(
    async (mode: 'initial' | 'refresh') => {
      if (mode === 'initial') setLoading(true);
      else setRefreshing(true);
      try {
        const [p, c] = await Promise.all([api.getPost(postId), api.listComments(postId)]);
        setPost(p);
        setComments(c);
        setError(null);
        // Keep other lists (feed/profile) consistent with the fresh copy.
        emit('postPatched', { id: p.id, patch: p });
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [postId],
  );

  useEffect(() => {
    load('initial');
  }, [load, currentUser.id]);

  useEffect(() => {
    return subscribe('postPatched', ({ id, patch }) => {
      if (id === postId) setPost((p) => (p ? { ...p, ...patch } : p));
    });
  }, [postId]);

  const trimmed = draft.trim();
  const tooLong = trimmed.length > LIMITS.commentBody.max;
  const canSend = trimmed.length >= LIMITS.commentBody.min && !tooLong && !sending;

  const sendComment = async () => {
    if (!canSend || !post) return;
    setSending(true);
    try {
      const c = await api.addComment(post.id, trimmed);
      setComments((prev) => [...prev, c]);
      setDraft('');
      emit('postPatched', { id: post.id, patch: { commentCount: post.commentCount + 1 } });
    } catch (e) {
      Alert.alert('Could not add comment', errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  const confirmDeleteComment = (c: Comment) => {
    Alert.alert('Delete comment?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deleteComment(c.id);
            setComments((prev) => prev.filter((x) => x.id !== c.id));
            emit('postPatched', {
              id: c.postId,
              patch: { commentCount: Math.max(0, comments.length - 1) },
            });
          } catch (e) {
            Alert.alert('Could not delete comment', errorMessage(e));
          }
        },
      },
    ]);
  };

  const confirmDeletePost = () => {
    if (!post) return;
    Alert.alert('Delete post?', 'The post, its comments and reactions will be removed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setDeleting(true);
          try {
            await api.deletePost(post.id);
            emit('postDeleted', post.id);
            nav.resetTo('feed');
          } catch (e) {
            setDeleting(false);
            Alert.alert('Could not delete post', errorMessage(e));
          }
        },
      },
    ]);
  };

  if (loading) {
    return (
      <View style={styles.screen}>
        <Header title="Post" />
        <LoadingView />
      </View>
    );
  }

  if (!post) {
    return (
      <View style={styles.screen}>
        <Header title="Post" />
        <ErrorView message={error ?? 'Post not found'} onRetry={() => load('initial')} />
      </View>
    );
  }

  const isAuthor = post.author.id === currentUser.id;
  const edited = post.updatedAt !== post.createdAt;

  const postHeader = (
    <View>
      <View style={styles.card}>
        <AuthorRow author={post.author} meta={formatDate(post.createdAt) + (edited ? ' · edited' : '')} size={40} />
        <Text style={styles.title}>{post.title}</Text>
        <Text style={styles.body}>{post.body}</Text>
        <View style={styles.reactions}>
          <ReactionBar post={post} />
        </View>
        {isAuthor ? (
          <View style={styles.ownerActions}>
            <Button
              title="Edit"
              variant="secondary"
              small
              onPress={() => nav.push({ name: 'postForm', postId: post.id })}
              style={styles.flex}
            />
            <Button
              title="Delete"
              variant="danger"
              small
              loading={deleting}
              onPress={confirmDeletePost}
              style={styles.flex}
            />
          </View>
        ) : null}
      </View>
      <Text style={styles.sectionTitle}>Comments ({comments.length})</Text>
    </View>
  );

  return (
    <View style={styles.screen}>
      <Header title="Post" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
      >
        <FlatList
          data={comments}
          keyExtractor={(c) => String(c.id)}
          ListHeaderComponent={postHeader}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => load('refresh')}
              colors={[colors.primary]}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={<Text style={styles.noComments}>No comments yet. Start the conversation!</Text>}
          renderItem={({ item }) => (
            <View style={styles.comment}>
              <View style={styles.commentTop}>
                <AuthorRow author={item.author} meta={relativeTime(item.createdAt)} size={28} />
                {item.author.id === currentUser.id ? (
                  <Pressable onPress={() => confirmDeleteComment(item)} hitSlop={10}>
                    <Text style={styles.deleteLink}>Delete</Text>
                  </Pressable>
                ) : null}
              </View>
              <Text style={styles.commentBody}>{item.body}</Text>
            </View>
          )}
        />
        <View style={styles.composer}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={`Comment as ${currentUser.displayName}…`}
            placeholderTextColor={colors.textFaint}
            style={styles.input}
            multiline
            maxLength={LIMITS.commentBody.max + 100}
          />
          <Button title="Send" onPress={sendComment} disabled={!canSend} loading={sending} small />
        </View>
        {tooLong ? (
          <Text style={styles.limit}>
            {trimmed.length}/{LIMITS.commentBody.max} characters
          </Text>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  list: { padding: spacing.lg, paddingBottom: spacing.xl },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, ...shadow },
  title: { marginTop: spacing.lg, fontSize: 22, fontWeight: '800', color: colors.text },
  body: { marginTop: spacing.md, fontSize: 16, lineHeight: 24, color: colors.text },
  reactions: { marginTop: spacing.lg },
  ownerActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  sectionTitle: {
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
    fontSize: 15,
    fontWeight: '700',
    color: colors.textMuted,
  },
  noComments: { color: colors.textFaint, textAlign: 'center', paddingVertical: spacing.xl },
  comment: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  commentTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  commentBody: { marginTop: spacing.sm, fontSize: 15, lineHeight: 21, color: colors.text },
  deleteLink: { color: colors.danger, fontSize: 13, fontWeight: '600' },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
    fontSize: 15,
    color: colors.text,
  },
  limit: { color: colors.danger, fontSize: 12, paddingHorizontal: spacing.md, paddingBottom: spacing.sm, backgroundColor: colors.card },
});
