import { mapLimit, GmailAuthError, GmailScopeError } from './gmail.js';
import { parseListUnsubscribe } from './unsubscribe.js';

const HEADERS = ['From', 'Subject', 'List-Unsubscribe', 'List-Unsubscribe-Post'];

export function parseFrom(value = '') {
  const m = value.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) {
    const email = m[2].trim().toLowerCase();
    return { name: m[1].trim() || email, email };
  }
  const e = value.match(/[^\s<>"]+@[^\s<>"]+/);
  const email = (e ? e[0] : value).trim().toLowerCase();
  return { name: email, email };
}

function headerMap(msg) {
  const out = {};
  for (const h of msg?.payload?.headers || []) out[h.name.toLowerCase()] = h.value;
  return out;
}

/**
 * Reads header metadata for recent messages and groups them by sender.
 * Returns senders sorted by message count, each with its unsubscribe options.
 */
export async function scanSenders(gmail, { query, max, onProgress, signal }) {
  onProgress?.({ phase: 'listing', done: 0, total: 0 });
  const ids = await gmail.listIds(query, { max });
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');

  const total = ids.length;
  const metas = await mapLimit(
    ids,
    8,
    async (id) => {
      try {
        return await gmail.getMetadata(id, HEADERS);
      } catch (e) {
        if (e instanceof GmailAuthError || e instanceof GmailScopeError) throw e;
        return null; // e.g. message deleted mid-scan — skip it
      }
    },
    {
      signal,
      onProgress: (done) => {
        if (done % 10 === 0 || done === total) onProgress?.({ phase: 'reading', done, total });
      },
    },
  );

  const senders = new Map();
  for (const msg of metas) {
    if (!msg) continue;
    const h = headerMap(msg);
    if (!h.from) continue;
    const { name, email } = parseFrom(h.from);
    const date = Number(msg.internalDate) || 0;
    const unread = (msg.labelIds || []).includes('UNREAD');

    let s = senders.get(email);
    if (!s) {
      s = {
        email,
        name,
        domain: email.split('@')[1] || '',
        count: 0,
        unread: 0,
        latest: 0,
        subjects: [],
        unsub: null,
        unsubDate: 0,
        latestId: null,
      };
      senders.set(email, s);
    }
    s.count++;
    if (unread) s.unread++;
    if (date > s.latest) {
      s.latest = date;
      s.latestId = msg.id;
      s.name = name;
    }
    if (h.subject && s.subjects.length < 3 && !s.subjects.includes(h.subject)) {
      s.subjects.push(h.subject);
    }
    // Keep the unsubscribe info from the newest message that has it.
    const unsub = parseListUnsubscribe(h['list-unsubscribe'], h['list-unsubscribe-post']);
    if (unsub && date >= s.unsubDate) {
      s.unsub = unsub;
      s.unsubDate = date;
    }
  }

  return { scanned: total, senders: [...senders.values()].sort((a, b) => b.count - a.count) };
}
