// Overview figures: "since your last visit" changes and the reclaimable estimate.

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

/**
 * Counts each part, and a floor for the space they take. Gmail has no size total for a search,
 * so the floor only counts emails over 1 MB (10 MB for those over 10 MB): the real figure is higher.
 * `known` holds exact counts already read from labels ({ spam, trash }).
 */
export async function estimateReclaimable(gmail, known = {}) {
  const parts = await Promise.all(
    RECLAIM_PARTS.map(async (p) => {
      const opts = { includeSpamTrash: p.includeSpamTrash };
      const [count, over10, over1] = await Promise.all([
        known[p.id] ?? gmail.estimate(p.q, opts),
        gmail.estimate(`${p.q} larger:10M`, opts),
        gmail.estimate(`${p.q} larger:1M smaller:10M`, opts),
      ]);
      return { ...p, count, exact: known[p.id] != null, minBytes: over10 * 10 * MB + over1 * MB };
    }),
  );
  return {
    parts,
    count: parts.reduce((n, p) => n + p.count, 0),
    minBytes: parts.reduce((n, p) => n + p.minBytes, 0),
    exact: parts.every((p) => p.exact),
  };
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
