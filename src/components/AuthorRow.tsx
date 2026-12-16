import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { UserSummary } from '../api/types';
import { useNav } from '../nav/Navigator';
import { colors, spacing } from '../theme';
import { Avatar } from './Avatar';

/** Avatar + name; tapping opens the author's profile. */
export function AuthorRow({ author, meta, size = 36 }: { author: UserSummary; meta?: string; size?: number }) {
  const nav = useNav();
  return (
    <Pressable
      onPress={() => nav.push({ name: 'profile', userId: author.id })}
      hitSlop={6}
      style={styles.row}
      accessibilityRole="link"
      accessibilityLabel={`Open ${author.displayName}'s profile`}
    >
      <Avatar user={author} size={size} />
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={1}>
          {author.displayName}
          <Text style={styles.username}>  @{author.username}</Text>
        </Text>
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start' },
  text: { marginLeft: spacing.sm, flexShrink: 1 },
  name: { fontSize: 14, fontWeight: '600', color: colors.text },
  username: { fontWeight: '400', color: colors.textFaint },
  meta: { fontSize: 12, color: colors.textFaint, marginTop: 1 },
});
