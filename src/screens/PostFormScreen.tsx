import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { api, errorMessage } from '../api/client';
import { LIMITS } from '../api/types';
import { Button } from '../components/Button';
import { Header } from '../components/Header';
import { ErrorView, LoadingView } from '../components/StateViews';
import { useNav } from '../nav/Navigator';
import { useCurrentUser } from '../state/CurrentUser';
import { emit } from '../state/events';
import { colors, radius, shadow, spacing } from '../theme';

type Errors = { title?: string; body?: string };

function validate(title: string, body: string): Errors {
  const errors: Errors = {};
  const t = title.trim();
  const b = body.trim();
  if (t.length < LIMITS.postTitle.min) errors.title = 'Title is required';
  else if (t.length > LIMITS.postTitle.max)
    errors.title = `Title must be at most ${LIMITS.postTitle.max} characters`;
  if (b.length < LIMITS.postBody.min) errors.body = 'Body is required';
  else if (b.length > LIMITS.postBody.max)
    errors.body = `Body must be at most ${LIMITS.postBody.max} characters`;
  return errors;
}

/** Create a post (no postId) or edit an existing one. */
export function PostFormScreen({ postId }: { postId?: number }) {
  const nav = useNav();
  const { currentUser } = useCurrentUser();
  const isEdit = postId !== undefined;
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadPost = useCallback(async () => {
    if (postId === undefined) return;
    setLoading(true);
    try {
      const p = await api.getPost(postId);
      setTitle(p.title);
      setBody(p.body);
      setLoadError(p.author.id === currentUser.id ? null : 'Only the author can edit this post.');
    } catch (e) {
      setLoadError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [postId, currentUser.id]);

  useEffect(() => {
    loadPost();
  }, [loadPost]);

  const errors = validate(title, body);
  const valid = !errors.title && !errors.body;

  const submit = async () => {
    setTouched(true);
    if (!valid || saving) return;
    setSaving(true);
    const input = { title: title.trim(), body: body.trim() };
    try {
      if (isEdit && postId !== undefined) {
        const updated = await api.updatePost(postId, input);
        emit('postPatched', { id: updated.id, patch: updated });
        nav.pop();
      } else {
        const created = await api.createPost(input);
        emit('postCreated', created);
        setTitle('');
        setBody('');
        setTouched(false);
        nav.resetTo('feed', { name: 'post', postId: created.id });
      }
    } catch (e) {
      Alert.alert(isEdit ? 'Could not save post' : 'Could not publish post', errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const header = <Header title={isEdit ? 'Edit Post' : 'New Post'} />;

  if (loading) {
    return (
      <View style={styles.screen}>
        {header}
        <LoadingView />
      </View>
    );
  }
  if (loadError) {
    return (
      <View style={styles.screen}>
        {header}
        <ErrorView message={loadError} onRetry={loadPost} />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {header}
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            {!isEdit ? (
              <Text style={styles.postingAs}>Posting as {currentUser.displayName}</Text>
            ) : null}
            <Text style={styles.label}>Title</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="Give your post a title"
              placeholderTextColor={colors.textFaint}
              style={[styles.input, touched && errors.title && styles.inputError]}
              maxLength={LIMITS.postTitle.max + 50}
              returnKeyType="next"
            />
            <View style={styles.metaRow}>
              <Text style={styles.error}>{touched ? errors.title : ''}</Text>
              <Text style={[styles.counter, title.trim().length > LIMITS.postTitle.max && styles.over]}>
                {title.trim().length}/{LIMITS.postTitle.max}
              </Text>
            </View>

            <Text style={styles.label}>Body</Text>
            <TextInput
              value={body}
              onChangeText={setBody}
              placeholder="What's on your mind?"
              placeholderTextColor={colors.textFaint}
              style={[styles.input, styles.bodyInput, touched && errors.body && styles.inputError]}
              multiline
              textAlignVertical="top"
            />
            <View style={styles.metaRow}>
              <Text style={styles.error}>{touched ? errors.body : ''}</Text>
              <Text style={[styles.counter, body.trim().length > LIMITS.postBody.max && styles.over]}>
                {body.trim().length}/{LIMITS.postBody.max}
              </Text>
            </View>

            <Button
              title={isEdit ? 'Save changes' : 'Publish'}
              onPress={submit}
              loading={saving}
              disabled={touched && !valid}
              style={styles.submit}
            />
            {isEdit ? (
              <Button title="Cancel" variant="ghost" onPress={nav.pop} style={styles.cancel} />
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: spacing.lg },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, ...shadow },
  postingAs: { color: colors.textMuted, marginBottom: spacing.md, fontSize: 13 },
  label: { fontSize: 13, fontWeight: '700', color: colors.textMuted, marginBottom: spacing.xs },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.card,
  },
  bodyInput: { minHeight: 180 },
  inputError: { borderColor: colors.danger },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  error: { color: colors.danger, fontSize: 12, flex: 1 },
  counter: { color: colors.textFaint, fontSize: 12 },
  over: { color: colors.danger },
  submit: { marginTop: spacing.sm },
  cancel: { marginTop: spacing.xs },
});
