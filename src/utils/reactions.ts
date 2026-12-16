import type { Post, Reaction } from '../api/types';

/** Next value when tapping a button: tapping the active one clears it (0). */
export function nextReaction(current: Reaction, tapped: 1 | -1): Reaction {
  return current === tapped ? 0 : tapped;
}

/** Optimistically apply a reaction change to like/dislike counts. */
export function applyReaction(
  post: Pick<Post, 'likes' | 'dislikes' | 'myReaction'>,
  value: Reaction,
): Pick<Post, 'likes' | 'dislikes' | 'myReaction'> {
  let { likes, dislikes } = post;
  if (post.myReaction === 1) likes -= 1;
  if (post.myReaction === -1) dislikes -= 1;
  if (value === 1) likes += 1;
  if (value === -1) dislikes += 1;
  return { likes: Math.max(0, likes), dislikes: Math.max(0, dislikes), myReaction: value };
}
