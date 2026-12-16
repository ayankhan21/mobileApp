import { useRef } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { api, errorMessage } from '../api/client';
import type { Post } from '../api/types';
import { emit } from '../state/events';
import { colors, radius, spacing } from '../theme';
import { applyReaction, nextReaction } from '../utils/reactions';

type Props = {
  post: Post;
  showComments?: boolean;
  onCommentsPress?: () => void;
};

/**
 * Like / dislike buttons. Updates are optimistic and broadcast via the
 * `postPatched` event so feed, profile and detail stay in sync; the server's
 * ReactionSummary is the final word.
 */
export function ReactionBar({ post, showComments = true, onCommentsPress }: Props) {
  const inFlight = useRef(false);

  const react = async (tapped: 1 | -1) => {
    if (inFlight.current) return;
    inFlight.current = true;
    const before = { likes: post.likes, dislikes: post.dislikes, myReaction: post.myReaction };
    const value = nextReaction(post.myReaction, tapped);
    emit('postPatched', { id: post.id, patch: applyReaction(before, value) });
    try {
      const s = await api.setReaction(post.id, value);
      emit('postPatched', {
        id: post.id,
        patch: { likes: s.likes, dislikes: s.dislikes, myReaction: s.myReaction },
      });
    } catch (e) {
      emit('postPatched', { id: post.id, patch: before });
      Alert.alert('Could not update reaction', errorMessage(e));
    } finally {
      inFlight.current = false;
    }
  };

  const liked = post.myReaction === 1;
  const disliked = post.myReaction === -1;

  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => react(1)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={liked ? 'Remove like' : 'Like'}
        style={[styles.chip, liked && { backgroundColor: colors.likeSoft, borderColor: colors.like }]}
      >
        <Text style={[styles.icon, liked && { color: colors.like }]}>▲</Text>
        <Text style={[styles.count, liked && { color: colors.like }]}>{post.likes}</Text>
      </Pressable>
      <Pressable
        onPress={() => react(-1)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={disliked ? 'Remove dislike' : 'Dislike'}
        style={[
          styles.chip,
          disliked && { backgroundColor: colors.dislikeSoft, borderColor: colors.dislike },
        ]}
      >
        <Text style={[styles.icon, disliked && { color: colors.dislike }]}>▼</Text>
        <Text style={[styles.count, disliked && { color: colors.dislike }]}>{post.dislikes}</Text>
      </Pressable>
      {showComments ? (
        <Pressable
          onPress={onCommentsPress}
          disabled={!onCommentsPress}
          hitSlop={6}
          style={[styles.chip, styles.comments]}
        >
          <Text style={styles.icon}>💬</Text>
          <Text style={styles.count}>{post.commentCount}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  comments: { marginLeft: 'auto' },
  icon: { fontSize: 12, color: colors.textMuted },
  count: { fontSize: 13, fontWeight: '600', color: colors.text },
});
