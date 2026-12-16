import { act, renderHook } from '@testing-library/react-native';
import { useState } from 'react';
import type { Post } from '../src/api/types';
import { emit, subscribe, usePostListSync } from '../src/state/events';

const author = { id: 1, username: 'ana', displayName: 'Ana', avatarUrl: null };
const mkPost = (id: number, over: Partial<Post> = {}): Post => ({
  id,
  title: `Post ${id}`,
  body: 'body',
  author,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  likes: 0,
  dislikes: 0,
  commentCount: 0,
  myReaction: 0,
  ...over,
});

describe('emit/subscribe', () => {
  it('delivers payloads to subscribers until unsubscribed', () => {
    const fn = jest.fn();
    const off = subscribe('postDeleted', fn);
    emit('postDeleted', 5);
    off();
    emit('postDeleted', 6);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(5);
  });

  it('does not cross event types', () => {
    const fn = jest.fn();
    const off = subscribe('postCreated', fn);
    emit('postDeleted', 1);
    off();
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('usePostListSync', () => {
  function setup(initial: Post[]) {
    return renderHook(() => {
      const [posts, setPosts] = useState(initial);
      usePostListSync(setPosts);
      return posts;
    });
  }

  it('applies postPatched to the matching post only', async () => {
    const { result } = await setup([mkPost(1), mkPost(2)]);
    await act(() => emit('postPatched', { id: 2, patch: { likes: 9, myReaction: 1 } }));
    expect(result.current[0].likes).toBe(0);
    expect(result.current[1]).toMatchObject({ likes: 9, myReaction: 1 });
  });

  it('removes a post on postDeleted', async () => {
    const { result } = await setup([mkPost(1), mkPost(2)]);
    await act(() => emit('postDeleted', 1));
    expect(result.current.map((p) => p.id)).toEqual([2]);
  });

  it('updates author summaries on userUpdated', async () => {
    const other = { id: 2, username: 'bo', displayName: 'Bo', avatarUrl: null };
    const { result } = await setup([mkPost(1), mkPost(2, { author: other })]);
    await act(() =>
      emit('userUpdated', { ...author, displayName: 'Ana B', bio: 'x', createdAt: '2026-01-01T00:00:00.000Z' }),
    );
    expect(result.current[0].author).toEqual({ ...author, displayName: 'Ana B' });
    expect(result.current[1].author).toEqual(other);
  });

  it('stops listening after unmount', async () => {
    const { result, unmount } = await setup([mkPost(1)]);
    const before = result.current;
    await unmount();
    expect(() => emit('postDeleted', 1)).not.toThrow();
    expect(before).toHaveLength(1);
  });
});
