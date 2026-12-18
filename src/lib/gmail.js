// Thin Gmail REST client that runs entirely in the browser using the user's
// OAuth access token. No mail content ever leaves the user's machine.

const BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailAuthError extends Error {
  constructor(message = 'Your Gmail session expired. Please reconnect.') {
    super(message);
    this.name = 'GmailAuthError';
  }
}

export class GmailScopeError extends Error {
  constructor() {
    super(
      'Gmail access was not granted. Sign out, sign in again and tick the box that allows the app to manage your email.',
    );
    this.name = 'GmailScopeError';
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createGmail(getToken) {
  async function request(path, { method = 'GET', query, body } = {}, attempt = 0) {
    const token = getToken();
    if (!token) throw new GmailAuthError();

    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(query || {})) {
      if (v === undefined || v === null || v === '') continue;
      if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, x));
      else url.searchParams.set(k, String(v));
    }

    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (res.status === 401) throw new GmailAuthError();

    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }

    if (!res.ok) {
      const reason = data?.error?.errors?.[0]?.reason || '';
      const message = data?.error?.message || res.statusText;
      const rateLimited =
        res.status === 429 || (res.status === 403 && /rateLimit/i.test(reason));
      if ((rateLimited || res.status >= 500) && attempt < 5) {
        await sleep(2 ** attempt * 600 + Math.random() * 400);
        return request(path, { method, query, body }, attempt + 1);
      }
      if (res.status === 403 && /insufficient/i.test(`${reason} ${message}`)) {
        throw new GmailScopeError();
      }
      const err = new Error(`Gmail API error (${res.status}): ${message}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  return {
    getProfile: () => request('/profile'),

    getLabel: (id) => request(`/labels/${encodeURIComponent(id)}`),

    async listLabels() {
      const r = await request('/labels');
      return r?.labels || [];
    },

    /** Creates a label that shows in Gmail's sidebar, like a folder. */
    async createLabel(name, color) {
      const body = { name, labelListVisibility: 'labelShow', messageListVisibility: 'show' };
      try {
        return await request('/labels', {
          method: 'POST',
          body: color ? { ...body, color: { backgroundColor: color, textColor: '#ffffff' } } : body,
        });
      } catch (e) {
        if (color && e.status === 400) return request('/labels', { method: 'POST', body }); // colour rejected
        throw e;
      }
    },

    // Filters need the gmail.settings.basic permission.
    async listFilters() {
      const r = await request('/settings/filters');
      return r?.filter || [];
    },
    createFilter: (criteria, action) =>
      request('/settings/filters', { method: 'POST', body: { criteria, action } }),
    deleteFilter: (id) => request(`/settings/filters/${id}`, { method: 'DELETE' }),

    /**
     * Exact number of messages (or, with `threads`, conversations) matching a search. It pages
     * through ids only, 500 at a time, and stops at `cap`: then `capped` is true and the real
     * figure is higher. resultSizeEstimate is not used because it can be far off.
     */
    async count(q, { threads = false, cap = 5000, includeSpamTrash = false } = {}) {
      const key = threads ? 'threads' : 'messages';
      let n = 0;
      let pageToken;
      do {
        const r = await request(`/${key}`, {
          query: {
            q,
            maxResults: 500,
            pageToken,
            includeSpamTrash: includeSpamTrash || undefined,
            fields: `${key}/id,nextPageToken`,
          },
        });
        n += r?.[key]?.length || 0;
        pageToken = r?.nextPageToken;
      } while (pageToken && n < cap);
      return { count: Math.min(n, cap), capped: Boolean(pageToken) || n > cap };
    },

    /** Lists message ids for a Gmail search query, following pages up to `max`. */
    async listIds(q, { max = 500, includeSpamTrash = false, onPage } = {}) {
      const ids = [];
      let pageToken;
      do {
        const r = await request('/messages', {
          query: {
            q,
            maxResults: Math.min(500, max - ids.length),
            pageToken,
            includeSpamTrash: includeSpamTrash || undefined,
            fields: 'messages/id,nextPageToken',
          },
        });
        for (const m of r?.messages || []) ids.push(m.id);
        pageToken = r?.nextPageToken;
        onPage?.(ids.length);
      } while (pageToken && ids.length < max);
      return ids;
    },

    getMetadata: (id, headers) =>
      request(`/messages/${id}`, {
        query: {
          format: 'metadata',
          metadataHeaders: headers,
          fields: 'id,labelIds,internalDate,payload/headers',
        },
      }),

    /** Adds/removes labels on up to any number of messages (1000 per API call). */
    async batchModify(ids, addLabelIds = [], removeLabelIds = [], onChunk) {
      for (let i = 0; i < ids.length; i += 1000) {
        await request('/messages/batchModify', {
          method: 'POST',
          body: { ids: ids.slice(i, i + 1000), addLabelIds, removeLabelIds },
        });
        onChunk?.(Math.min(i + 1000, ids.length));
      }
    },

    /** Permanently deletes messages. Needs the full https://mail.google.com/ scope. */
    async batchDelete(ids, onChunk) {
      for (let i = 0; i < ids.length; i += 1000) {
        await request('/messages/batchDelete', { method: 'POST', body: { ids: ids.slice(i, i + 1000) } });
        onChunk?.(Math.min(i + 1000, ids.length));
      }
    },

    getFull: (id) => request(`/messages/${id}`, { query: { format: 'full' } }),

    sendRaw: (raw) => request('/messages/send', { method: 'POST', body: { raw } }),
  };
}

/** Runs `fn` over `items` with at most `limit` in flight. */
export async function mapLimit(items, limit, fn, { onProgress, signal } = {}) {
  const results = new Array(items.length);
  let next = 0;
  let done = 0;
  let failure = null;

  async function worker() {
    while (next < items.length && !failure) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const i = next++;
      try {
        results[i] = await fn(items[i], i);
      } catch (e) {
        failure = e;
        throw e;
      }
      done++;
      onProgress?.(done, items.length);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
