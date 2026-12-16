import { Image, StyleSheet, Text, View } from 'react-native';
import type { UserSummary } from '../api/types';

const PALETTE = ['#6366F1', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899'];

export function Avatar({ user, size = 36 }: { user: UserSummary; size?: number }) {
  const dims = { width: size, height: size, borderRadius: size / 2 };
  if (user.avatarUrl) {
    return <Image source={{ uri: user.avatarUrl }} style={[dims, styles.img]} />;
  }
  const initials =
    user.displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join('') || user.username.slice(0, 1).toUpperCase();
  return (
    <View style={[dims, styles.fallback, { backgroundColor: PALETTE[user.id % PALETTE.length] }]}>
      <Text style={[styles.initials, { fontSize: size * 0.4 }]}>{initials}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  img: { backgroundColor: '#E5E7EB' },
  fallback: { alignItems: 'center', justifyContent: 'center' },
  initials: { color: '#fff', fontWeight: '700' },
});
