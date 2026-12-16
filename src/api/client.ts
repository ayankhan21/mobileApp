import type {
  ApiErrorBody,
  Comment,
  Page,
  Post,
  Reaction,
  ReactionSummary,
  User,
  UserProfile,
} from './types';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

const REQUEST_TIMEOUT_MS = 10000;

export type ClientErrorCode = 'NETWORK_ERROR' | 'TIMEOUT' | 'CONFIG_ERROR' | 'BAD_RESPONSE';

export class ApiError extends Error {
  readonly status: number; // 0 for client-side / network failures
  readonly code: string; // contract code (VALIDATION_ERROR, ...) or a ClientErrorCode

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}

// "Current user" is held here so every request can attach X-User-Id.
// It is set by CurrentUserProvider before any screen renders.
let currentUserId: number | null = null;

export function setApiUserId(id: number | null): void {
  currentUserId = id;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

function isErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null) return false;
  const err = (value as { error?: unknown }).error;
  return (
    typeof err === 'object' &&
    err !== null &&
    typeof (err as { message?: unknown }).message === 'string'
  );
}

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  if (!API_URL) {
    throw new ApiError(
      0,
      'CONFIG_ERROR',
      'EXPO_PUBLIC_API_URL is not set. Add it to .env and restart Expo.',
    );
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (currentUserId !== null) headers['X-User-Id'] = String(currentUserId);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (e) {
    const aborted = e instanceof Error && e.name === 'AbortError';
    throw new ApiError(
      0,
      aborted ? 'TIMEOUT' : 'NETWORK_ERROR',
      aborted
        ? `Server at ${API_URL} did not respond in time`
        : `Can't reach server at ${API_URL}. Is it running and is your phone on the same Wi-Fi?`,
    );
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      if (!res.ok) throw new ApiError(res.status, 'BAD_RESPONSE', `Request failed (${res.status})`);
      throw new ApiError(res.status, 'BAD_RESPONSE', 'Server returned invalid JSON');
    }
  }

  if (!res.ok) {
    if (isErrorBody(data)) throw new ApiError(res.status, data.error.code, data.error.message);
    throw new ApiError(res.status, 'BAD_RESPONSE', `Request failed (${res.status})`);
  }

  return data as T;
}

export const api = {
  health: () => request<{ ok: true }>('GET', '/health'),

  listUsers: () => request<User[]>('GET', '/users'),
  getUser: (id: number) => request<UserProfile>('GET', `/users/${id}`),
  updateUser: (id: number, patch: { displayName?: string; bio?: string }) =>
    request<User>('PATCH', `/users/${id}`, patch),
  getUserPosts: (id: number) => request<Post[]>('GET', `/users/${id}/posts`),

  listPosts: (limit = 20, offset = 0) =>
    request<Page<Post>>('GET', `/posts?limit=${limit}&offset=${offset}`),
  getPost: (id: number) => request<Post>('GET', `/posts/${id}`),
  createPost: (input: { title: string; body: string }) => request<Post>('POST', '/posts', input),
  updatePost: (id: number, patch: { title?: string; body?: string }) =>
    request<Post>('PATCH', `/posts/${id}`, patch),
  deletePost: (id: number) => request<void>('DELETE', `/posts/${id}`),

  listComments: (postId: number) => request<Comment[]>('GET', `/posts/${postId}/comments`),
  addComment: (postId: number, body: string) =>
    request<Comment>('POST', `/posts/${postId}/comments`, { body }),
  deleteComment: (id: number) => request<void>('DELETE', `/comments/${id}`),

  setReaction: (postId: number, value: Reaction) =>
    request<ReactionSummary>('PUT', `/posts/${postId}/reaction`, { value }),
};
