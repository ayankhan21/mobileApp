import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Post } from '../api/types';
import { useNav } from '../nav/Navigator';
import { colors, radius, shadow, spacing } from '../theme';
import { relativeTime } from '../utils/time';
import { AuthorRow } from './AuthorRow';
import { ReactionBar } from './ReactionBar';

export function PostCard({ post }: { post: Post }) {
  const nav = useNav();
  const open = () => nav.push({ name: 'post', postId: post.id });
  const edited = post.updatedAt !== post.createdAt;
  return (
    <Pressable onPress={open} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <AuthorRow
        author={post.author}
        meta={`${relativeTime(post.createdAt)}${edited ? ' · edited' : ''}`}
      />
      <Text style={styles.title} numberOfLines={2}>
        {post.title}
      </Text>
      <Text style={styles.preview} numberOfLines={3}>
        {post.body}
      </Text>
      <View style={styles.footer}>
        <ReactionBar post={post} onCommentsPress={open} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    ...shadow,
  },
  pressed: { opacity: 0.9 },
  title: { marginTop: spacing.md, fontSize: 17, fontWeight: '700', color: colors.text },
  preview: { marginTop: spacing.xs, fontSize: 15, lineHeight: 21, color: colors.textMuted },
  footer: { marginTop: spacing.md },
});
