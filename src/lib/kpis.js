// Overview figures: "since your last visit" changes and the reclaimable estimate.

import { mapLimit } from './gmail.js';

const MB = 1024 * 1024;

/**
 * What a clean-up could clear. Each part matches one Quick clean preset, and the parts do not
 * overlap: Gmail gives a message one category, and searches without includeSpamTrash skip Spam
 * and Trash.
 */
export const RECLAIM_PARTS = [
  { id: 'spam', label: 'Spam', q: 'in:spam', includeSpamTrash: true, preset: 'spam' },
  { id: 'trash', label: 'Trash', q: 'in:trash', includeSpamTrash: true, preset: 'empty-trash' },
  { id: 'promos', label: 'Promotions over 30 days old', q: 'category:promotions older_than:30d -is:starred', preset: 'promos-old' },
  { id: 'social', label: 'Social over 30 days old', q: 'category:social older_than:30d -is:starred', preset: 'social-old' },
];

/** Counts are exact up to this many; past it a figure is shown as "5,000+". */
export const COUNT_CAP = 5000;

// Parallel searches at once: enough to be quick, few enough to stay clear of Gmail's rate limit.
const CONCURRENCY = 4;

/**
 * Counts each part exactly (up to COUNT_CAP), and a floor for the space they take. Gmail has no
 * size total for a search, so the floor only counts emails over 1 MB (10 MB for those over 10 MB):
 * the real figure is higher. `known` holds exact counts already read from labels ({ spam, trash }).
 */
export async function estimateReclaimable(gmail, known = {}) {
  const jobs = [];
  for (const p of RECLAIM_PARTS) {
    const opts = { includeSpamTrash: p.includeSpamTrash, cap: COUNT_CAP };
    if (known[p.id] == null) jobs.push([p.id, 'all', p.q, opts]);
    jobs.push([p.id, 'over10', `${p.q} larger:10M`, opts]);
    jobs.push([p.id, 'over1', `${p.q} larger:1M smaller:10M`, opts]);
  }
  const results = await mapLimit(jobs, CONCURRENCY, ([, , q, opts]) => gmail.count(q, opts));
  const got = (id, kind) => results[jobs.findIndex(([i, k]) => i === id && k === kind)];

  const parts = RECLAIM_PARTS.map((p) => {
    const all = known[p.id] != null ? { count: known[p.id], capped: false } : got(p.id, 'all');
    const over10 = got(p.id, 'over10');
    const over1 = got(p.id, 'over1');
    return { ...p, count: all.count, capped: all.capped, minBytes: over10.count * 10 * MB + over1.count * MB };
  });
  return {
    parts,
    count: parts.reduce((n, p) => n + p.count, 0),
    minBytes: parts.reduce((n, p) => n + p.minBytes, 0),
    capped: parts.some((p) => p.capped),
  };
}

/**
 * Category figures as Gmail's inbox tabs show them: conversations in the Inbox, and how many of
 * those are unread. Gmail's category labels count all mail, archived included, so they can be far
 * larger than the tab. Returns { [labelId]: { total, unread } }, each { count, capped }.
 */
export async function inboxCategoryCounts(gmail, labelIds) {
  const jobs = labelIds.flatMap((id) => {
    const q = `in:inbox category:${id.replace('CATEGORY_', '').toLowerCase()}`;
    return [
      [id, 'total', q],
      [id, 'unread', `${q} is:unread`],
    ];
  });
  const results = await mapLimit(jobs, CONCURRENCY, ([, , q]) => gmail.count(q, { threads: true, cap: COUNT_CAP }));
  const out = {};
  jobs.forEach(([id, kind], i) => {
    out[id] = { ...out[id], [kind]: results[i] };
  });
  return out;
}

// The baseline is read once per page load, so it keeps meaning "your last visit" while this
// visit's counts are saved over it for next time.
const baselines = new Map();
const current = new Map();

export function kpiBaseline(store, uid) {
  if (!baselines.has(uid)) baselines.set(uid, store.getKpiSnapshot());
  return baselines.get(uid);
}

/** Saves this visit's figures (merged with any saved earlier in this visit) for the next one. */
export function saveKpis(store, uid, values) {
  const merged = { ...(current.get(uid) || {}), ...values };
  current.set(uid, merged);
  store.setKpiSnapshot({ at: Date.now(), values: merged });
}

/** Change since the last visit, or null when there is no earlier figure or nothing changed. */
export function kpiDelta(baseline, id, value) {
  const before = baseline?.values?.[id];
  if (before == null || value == null) return null;
  const d = value - before;
  return d === 0 ? null : d;
}
