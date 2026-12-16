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
import type { Post, UserProfile } from '../api/types';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { Header } from '../components/Header';
import { PostCard } from '../components/PostCard';
import { EmptyView, ErrorView, LoadingView } from '../components/StateViews';
import { useCurrentUser } from '../state/CurrentUser';
import { emit, subscribe, usePostListSync } from '../state/events';
import { colors, radius, shadow, spacing } from '../theme';
import { formatDate } from '../utils/time';

/** Profile of `userId`, or of the current user when omitted. */
export function ProfileScreen({ userId }: { userId?: number }) {
  const { currentUser, users, switchUser, replaceUser } = useCurrentUser();
  const targetId = userId ?? currentUser.id;
  const isMe = targetId === currentUser.id;

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [showSwitcher, setShowSwitcher] = useState(false);

  usePostListSync(setPosts);

  const load = useCallback(
    async (mode: 'initial' | 'refresh') => {
      if (mode === 'initial') setLoading(true);
      else setRefreshing(true);
      try {
        const [p, list] = await Promise.all([api.getUser(targetId), api.getUserPosts(targetId)]);
        setProfile(p);
        setPosts(list);
        setError(null);
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [targetId],
  );

  // Reload on target change and on user switch (myReaction is per-user).
  useEffect(() => {
    setEditing(false);
    setShowSwitcher(false);
    load('initial');
  }, [load, currentUser.id]);

  // Keep this user's post list/stats fresh when they post or delete.
  useEffect(() => {
    const offCreate = subscribe('postCreated', (p) => {
      if (p.author.id === targetId) load('refresh');
    });
    const offDelete = subscribe('postDeleted', () => load('refresh'));
    return () => {
      offCreate();
      offDelete();
    };
  }, [load, targetId]);

  const startEdit = () => {
    if (!profile) return;
    setDisplayName(profile.displayName);
    setBio(profile.bio);
    setEditing(true);
  };

  const nameTrim = displayName.trim();
  const nameError =
    nameTrim.length < LIMITS.displayName.min
      ? 'Display name is required'
      : nameTrim.length > LIMITS.displayName.max
        ? `At most ${LIMITS.displayName.max} characters`
        : null;
  const bioError = bio.trim().length > LIMITS.bio.max ? `At most ${LIMITS.bio.max} characters` : null;

  const saveProfile = async () => {
    if (!profile || nameError || bioError) return;
    setSaving(true);
    try {
      const updated = await api.updateUser(profile.id, {
        displayName: nameTrim,
        bio: bio.trim(),
      });
      setProfile((p) => (p ? { ...p, ...updated } : p));
      replaceUser(updated);
      emit('userUpdated', updated);
      setEditing(false);
    } catch (e) {
      Alert.alert('Could not save profile', errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const title = isMe ? 'My Profile' : 'Profile';

  if (loading) {
    return (
      <View style={styles.screen}>
        <Header title={title} />
        <LoadingView />
      </View>
    );
  }
  if (!profile) {
    return (
      <View style={styles.screen}>
        <Header title={title} />
        <ErrorView message={error ?? 'User not found'} onRetry={() => load('initial')} />
      </View>
    );
  }

  const profileHeader = (
    <View>
      <View style={styles.card}>
        <View style={styles.identity}>
          <Avatar user={profile} size={64} />
          <View style={styles.identityText}>
            <Text style={styles.name}>{profile.displayName}</Text>
            <Text style={styles.username}>@{profile.username}</Text>
            <Text style={styles.joined}>Joined {formatDate(profile.createdAt)}</Text>
          </View>
        </View>

        {editing ? (
          <View style={styles.editBox}>
            <Text style={styles.label}>Display name</Text>
            <TextInput
              value={displayName}
              onChangeText={setDisplayName}
              style={[styles.input, nameError && styles.inputError]}
              placeholder="Your name"
              placeholderTextColor={colors.textFaint}
            />
            <View style={styles.metaRow}>
              <Text style={styles.error}>{nameError ?? ''}</Text>
              <Text style={styles.counter}>
                {nameTrim.length}/{LIMITS.displayName.max}
              </Text>
            </View>
            <Text style={styles.label}>Bio</Text>
            <TextInput
              value={bio}
              onChangeText={setBio}
              style={[styles.input, styles.bioInput, bioError && styles.inputError]}
              placeholder="Tell people about yourself"
              placeholderTextColor={colors.textFaint}
              multiline
              textAlignVertical="top"
            />
            <View style={styles.metaRow}>
              <Text style={styles.error}>{bioError ?? ''}</Text>
              <Text style={styles.counter}>
                {bio.trim().length}/{LIMITS.bio.max}
              </Text>
            </View>
            <View style={styles.buttonRow}>
              <Button
                title="Cancel"
                variant="secondary"
                onPress={() => setEditing(false)}
                style={styles.flex}
              />
              <Button
                title="Save"
                onPress={saveProfile}
                loading={saving}
                disabled={!!nameError || !!bioError}
                style={styles.flex}
              />
            </View>
          </View>
        ) : (
          <>
            {profile.bio ? (
              <Text style={styles.bio}>{profile.bio}</Text>
            ) : (
              <Text style={styles.bioEmpty}>{isMe ? 'No bio yet — add one!' : 'No bio yet.'}</Text>
            )}
            {isMe ? (
              <View style={styles.buttonRow}>
                <Button title="Edit profile" variant="secondary" small onPress={startEdit} style={styles.flex} />
                <Button
                  title={showSwitcher ? 'Hide users' : 'Switch user'}
                  variant="secondary"
                  small
                  onPress={() => setShowSwitcher((s) => !s)}
                  style={styles.flex}
                />
              </View>
            ) : null}
          </>
        )}

        <View style={styles.stats}>
          <Stat label="Posts" value={profile.stats.posts} />
          <Stat label="Likes received" value={profile.stats.likesReceived} />
          <Stat label="Comments" value={profile.stats.comments} />
        </View>
      </View>

      {isMe && showSwitcher ? (
        <View style={[styles.card, styles.switcher]}>
          <Text style={styles.sectionLabel}>Act as another user</Text>
          {users.map((u) => {
            const active = u.id === currentUser.id;
            return (
              <Pressable
                key={u.id}
                onPress={() => switchUser(u.id)}
                disabled={active}
                style={({ pressed }) => [styles.userRow, active && styles.userRowActive, pressed && styles.pressed]}
              >
                <Avatar user={u} size={32} />
                <View style={styles.userRowText}>
                  <Text style={styles.userRowName}>{u.displayName}</Text>
                  <Text style={styles.userRowHandle}>@{u.username}</Text>
                </View>
                {active ? <Text style={styles.current}>Current</Text> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {error ? <Text style={styles.banner}>Couldn't refresh: {error}</Text> : null}
      <Text style={styles.sectionTitle}>{isMe ? 'My posts' : `Posts by ${profile.displayName}`}</Text>
    </View>
  );

  return (
    <View style={styles.screen}>
      <Header title={title} />
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <FlatList
          data={posts}
          keyExtractor={(p) => String(p.id)}
          renderItem={({ item }) => <PostCard post={item} />}
          ListHeaderComponent={profileHeader}
          ListEmptyComponent={
            <EmptyView
              title="No posts yet"
              subtitle={isMe ? 'Use the New Post tab to write your first one.' : undefined}
            />
          }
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
        />
      </KeyboardAvoidingView>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  list: { paddingTop: spacing.lg, paddingBottom: spacing.xl },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginHorizontal: spacing.lg,
    ...shadow,
  },
  identity: { flexDirection: 'row', alignItems: 'center' },
  identityText: { marginLeft: spacing.md, flex: 1 },
  name: { fontSize: 20, fontWeight: '800', color: colors.text },
  username: { fontSize: 14, color: colors.textMuted, marginTop: 2 },
  joined: { fontSize: 12, color: colors.textFaint, marginTop: 2 },
  bio: { marginTop: spacing.md, fontSize: 15, lineHeight: 21, color: colors.text },
  bioEmpty: { marginTop: spacing.md, fontSize: 14, color: colors.textFaint, fontStyle: 'italic' },
  buttonRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  stats: {
    flexDirection: 'row',
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  stat: { flex: 1, alignItems: 'center' },
  statValue: { fontSize: 18, fontWeight: '800', color: colors.text },
  statLabel: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  editBox: { marginTop: spacing.lg },
  label: { fontSize: 13, fontWeight: '700', color: colors.textMuted, marginBottom: spacing.xs },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
  },
  bioInput: { minHeight: 90 },
  inputError: { borderColor: colors.danger },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.xs, marginBottom: spacing.sm },
  error: { color: colors.danger, fontSize: 12, flex: 1 },
  counter: { color: colors.textFaint, fontSize: 12 },
  switcher: { marginTop: spacing.md },
  sectionLabel: { fontSize: 13, fontWeight: '700', color: colors.textMuted, marginBottom: spacing.sm },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm,
    borderRadius: radius.md,
  },
  userRowActive: { backgroundColor: colors.primarySoft },
  pressed: { opacity: 0.7 },
  userRowText: { marginLeft: spacing.md, flex: 1 },
  userRowName: { fontSize: 15, fontWeight: '600', color: colors.text },
  userRowHandle: { fontSize: 12, color: colors.textMuted },
  current: { fontSize: 12, fontWeight: '700', color: colors.primary },
  sectionTitle: {
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
    marginHorizontal: spacing.lg,
    fontSize: 15,
    fontWeight: '700',
    color: colors.textMuted,
  },
  banner: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.dislikeSoft,
    color: colors.danger,
  },
});
