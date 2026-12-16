/**
 * API client tests. `API_URL` is read from process.env at module load, so each
 * test loads a fresh copy of the module with the env it needs.
 */
type ClientModule = typeof import('../src/api/client');

const BASE = 'http://10.0.0.5:4000/api';

function loadClient(url: string | null = BASE): ClientModule {
  const prev = process.env.EXPO_PUBLIC_API_URL;
  if (url === null) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = url;
  let mod!: ClientModule;
  jest.isolateModules(() => {
    mod = require('../src/api/client');
  });
  if (prev === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = prev;
  return mod;
}

function jsonResponse(status: number, data?: unknown): Response {
  const text = data === undefined ? '' : JSON.stringify(data);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(text),
    json: () => Promise.resolve(data),
  } as unknown as Response;
}

function rawResponse(status: number, text: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(text),
  } as unknown as Response;
}

let fetchMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn().mockResolvedValue(jsonResponse(200, {}));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

function lastCall(): { url: string; init: RequestInit & { headers: Record<string, string> } } {
  const [url, init] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
  return { url, init };
}

describe('base URL', () => {
  it('uses EXPO_PUBLIC_API_URL as the prefix', async () => {
    const { api } = loadClient();
    await api.health();
    expect(lastCall().url).toBe(`${BASE}/health`);
  });

  it('strips trailing slashes from the base URL', async () => {
    const { api, API_URL } = loadClient(`${BASE}//`);
    expect(API_URL).toBe(BASE);
    await api.listUsers();
    expect(lastCall().url).toBe(`${BASE}/users`);
  });

  it('throws a CONFIG_ERROR without calling fetch when the env var is missing', async () => {
    const { api, ApiError } = loadClient(null);
    const err = await api.health().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('CONFIG_ERROR');
    expect(err.status).toBe(0);
    expect(err.message).toMatch(/EXPO_PUBLIC_API_URL/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('X-User-Id header', () => {
  it('is omitted before a user is set', async () => {
    const { api } = loadClient();
    await api.listUsers();
    expect(lastCall().init.headers['X-User-Id']).toBeUndefined();
  });

  it('is sent once set, and updated on switch', async () => {
    const { api, setApiUserId } = loadClient();
    setApiUserId(3);
    await api.listPosts();
    expect(lastCall().init.headers['X-User-Id']).toBe('3');
    setApiUserId(7);
    await api.createPost({ title: 't', body: 'b' });
    expect(lastCall().init.headers['X-User-Id']).toBe('7');
  });

  it('is removed again when cleared with null', async () => {
    const { api, setApiUserId } = loadClient();
    setApiUserId(3);
    setApiUserId(null);
    await api.listPosts();
    expect(lastCall().init.headers['X-User-Id']).toBeUndefined();
  });

  it('sets Content-Type only when there is a body', async () => {
    const { api } = loadClient();
    await api.getPost(1);
    expect(lastCall().init.headers['Content-Type']).toBeUndefined();
    expect(lastCall().init.body).toBeUndefined();
    await api.addComment(1, 'hi');
    expect(lastCall().init.headers['Content-Type']).toBe('application/json');
  });
});

describe('endpoints match the contract', () => {
  type Case = [string, (api: ClientModule['api']) => Promise<unknown>, string, string, unknown];
  const cases: Case[] = [
    ['health', (a) => a.health(), 'GET', '/health', undefined],
    ['listUsers', (a) => a.listUsers(), 'GET', '/users', undefined],
    ['getUser', (a) => a.getUser(4), 'GET', '/users/4', undefined],
    ['updateUser', (a) => a.updateUser(4, { displayName: 'D', bio: 'B' }), 'PATCH', '/users/4', { displayName: 'D', bio: 'B' }],
    ['getUserPosts', (a) => a.getUserPosts(4), 'GET', '/users/4/posts', undefined],
    ['listPosts default', (a) => a.listPosts(), 'GET', '/posts?limit=20&offset=0', undefined],
    ['listPosts paged', (a) => a.listPosts(10, 40), 'GET', '/posts?limit=10&offset=40', undefined],
    ['getPost', (a) => a.getPost(9), 'GET', '/posts/9', undefined],
    ['createPost', (a) => a.createPost({ title: 'T', body: 'B' }), 'POST', '/posts', { title: 'T', body: 'B' }],
    ['updatePost', (a) => a.updatePost(9, { title: 'T2' }), 'PATCH', '/posts/9', { title: 'T2' }],
    ['deletePost', (a) => a.deletePost(9), 'DELETE', '/posts/9', undefined],
    ['listComments', (a) => a.listComments(9), 'GET', '/posts/9/comments', undefined],
    ['addComment', (a) => a.addComment(9, 'nice'), 'POST', '/posts/9/comments', { body: 'nice' }],
    ['deleteComment', (a) => a.deleteComment(12), 'DELETE', '/comments/12', undefined],
    ['setReaction like', (a) => a.setReaction(9, 1), 'PUT', '/posts/9/reaction', { value: 1 }],
    ['setReaction clear', (a) => a.setReaction(9, 0), 'PUT', '/posts/9/reaction', { value: 0 }],
  ];

  it.each(cases)('%s -> %s %s', async (_name, call, method, path, body) => {
    const { api } = loadClient();
    await call(api);
    const { url, init } = lastCall();
    expect(init.method).toBe(method);
    expect(url).toBe(`${BASE}${path}`);
    if (body === undefined) expect(init.body).toBeUndefined();
    else expect(JSON.parse(init.body as string)).toEqual(body);
  });
});

describe('responses', () => {
  it('returns parsed JSON on success', async () => {
    const { api } = loadClient();
    const page = { items: [], total: 0, limit: 20, offset: 0 };
    fetchMock.mockResolvedValueOnce(jsonResponse(200, page));
    await expect(api.listPosts()).resolves.toEqual(page);
  });

  it('resolves undefined on 204 without reading the body', async () => {
    const { api } = loadClient();
    const res = { ok: true, status: 204, text: jest.fn() } as unknown as Response;
    fetchMock.mockResolvedValueOnce(res);
    await expect(api.deletePost(1)).resolves.toBeUndefined();
    expect((res as unknown as { text: jest.Mock }).text).not.toHaveBeenCalled();
  });

  it('throws a typed ApiError from the contract error body', async () => {
    const { api, ApiError } = loadClient();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(400, { error: { code: 'VALIDATION_ERROR', message: 'title is required' } }),
    );
    const err = await api.createPost({ title: '', body: 'x' }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('ApiError');
    expect(err.status).toBe(400);
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.message).toBe('title is required');
  });

  it.each([
    [401, 'UNAUTHORIZED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [500, 'INTERNAL'],
  ])('maps %i %s', async (status, code) => {
    const { api } = loadClient();
    fetchMock.mockResolvedValueOnce(jsonResponse(status, { error: { code, message: 'm' } }));
    await expect(api.getPost(1)).rejects.toMatchObject({ status, code, message: 'm' });
  });

  it('falls back to BAD_RESPONSE for a non-JSON error body', async () => {
    const { api } = loadClient();
    fetchMock.mockResolvedValueOnce(rawResponse(502, '<html>Bad Gateway</html>'));
    await expect(api.getPost(1)).rejects.toMatchObject({
      status: 502,
      code: 'BAD_RESPONSE',
      message: 'Request failed (502)',
    });
  });

  it('falls back to BAD_RESPONSE for a JSON error body not in contract shape', async () => {
    const { api } = loadClient();
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { message: 'oops' }));
    await expect(api.getPost(1)).rejects.toMatchObject({ status: 500, code: 'BAD_RESPONSE' });
  });

  it('rejects invalid JSON on a 2xx', async () => {
    const { api } = loadClient();
    fetchMock.mockResolvedValueOnce(rawResponse(200, 'not json'));
    await expect(api.getPost(1)).rejects.toMatchObject({ code: 'BAD_RESPONSE', message: 'Server returned invalid JSON' });
  });
});

describe('network failures', () => {
  it('wraps a fetch rejection in NETWORK_ERROR mentioning the URL', async () => {
    const { api, ApiError } = loadClient();
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    const err = await api.listPosts().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(0);
    expect(err.code).toBe('NETWORK_ERROR');
    expect(err.message).toContain(BASE);
  });

  it('reports TIMEOUT (mentioning the URL) when the request is aborted after 10s', async () => {
    jest.useFakeTimers();
    try {
      const { api } = loadClient();
      fetchMock.mockImplementationOnce(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => {
              const e = new Error('Aborted');
              e.name = 'AbortError';
              reject(e);
            });
          }),
      );
      const p = api.listPosts().catch((e) => e);
      jest.advanceTimersByTime(10000);
      const err = await p;
      expect(err.code).toBe('TIMEOUT');
      expect(err.message).toContain(BASE);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('errorMessage', () => {
  it('handles ApiError, Error and unknown values', () => {
    const { errorMessage, ApiError } = loadClient();
    expect(errorMessage(new ApiError(404, 'NOT_FOUND', 'Post not found'))).toBe('Post not found');
    expect(errorMessage(new Error('boom'))).toBe('boom');
    expect(errorMessage('weird')).toBe('Something went wrong');
  });
});
