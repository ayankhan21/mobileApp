// Mirrors API_CONTRACT.md (v1) exactly. Keep in sync with the contract.

export type UserSummary = {
  id: number;
  username: string;
  displayName: string;
  avatarUrl: string | null;
};

export type User = UserSummary & { bio: string; createdAt: string };

export type UserProfile = User & {
  stats: { posts: number; likesReceived: number; comments: number };
};

export type Reaction = 1 | -1 | 0; // 1 = like, -1 = dislike, 0 = none

export type Post = {
  id: number;
  title: string;
  body: string;
  author: UserSummary;
  createdAt: string;
  updatedAt: string;
  likes: number;
  dislikes: number;
  commentCount: number;
  myReaction: Reaction;
};

export type Comment = {
  id: number;
  postId: number;
  body: string;
  author: UserSummary;
  createdAt: string;
};

export type ReactionSummary = {
  postId: number;
  likes: number;
  dislikes: number;
  myReaction: Reaction;
};

export type Page<T> = { items: T[]; total: number; limit: number; offset: number };

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INTERNAL';

export type ApiErrorBody = { error: { code: ApiErrorCode | string; message: string } };

// Validation limits from the contract.
export const LIMITS = {
  postTitle: { min: 1, max: 200 },
  postBody: { min: 1, max: 10000 },
  commentBody: { min: 1, max: 2000 },
  displayName: { min: 1, max: 50 },
  bio: { min: 0, max: 280 },
  pageSizeMax: 50,
} as const;
