import { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import type { TabName } from '../nav/Navigator';
import { colors, insets, spacing } from '../theme';

const TABS: { name: TabName; label: string; icon: string }[] = [
  { name: 'feed', label: 'Feed', icon: '☰' },
  { name: 'create', label: 'New Post', icon: '＋' },
  { name: 'profile', label: 'Profile', icon: '◉' },
];

export function TabBar({ active, onSelect }: { active: TabName; onSelect: (t: TabName) => void }) {
  // Hide while the keyboard is open so it doesn't sit above the keyboard.
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  if (keyboardOpen) return null;

  return (
    <View style={styles.bar}>
      {TABS.map((t) => {
        const isActive = t.name === active;
        return (
          <Pressable
            key={t.name}
            onPress={() => onSelect(t.name)}
            style={styles.tab}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
          >
            <Text style={[styles.icon, isActive && styles.active]}>{t.icon}</Text>
            <Text style={[styles.label, isActive && styles.active]}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingBottom: insets.bottom,
  },
  tab: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm },
  icon: { fontSize: 20, color: colors.textFaint },
  label: { fontSize: 12, marginTop: 2, color: colors.textFaint, fontWeight: '600' },
  active: { color: colors.primary },
});
