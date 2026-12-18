import { useCallback, useEffect, useState } from 'react';
import { fmtBytes, fmtNumber, fmtRelative, plural } from '../lib/format.js';
import { estimateReclaimable, kpiBaseline, kpiDelta, saveKpis } from '../lib/kpis.js';

const LABELS = ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_UPDATES', 'SPAM', 'TRASH'];

const unreadOf = (l) => (l.messagesUnread ? `${fmtNumber(l.messagesUnread)} unread` : 'All read');

// Each figure opens the place where you can act on it.
const KPIS = [
  { id: 'INBOX', label: 'Inbox', sub: unreadOf, action: 'See who fills it', go: ['subscriptions', { scope: 'inbox' }] },
  { id: 'UNREAD', label: 'Unread', sub: () => 'Across all mail', action: 'Mark promotions read', go: ['clean', { preset: 'promos-read' }] },
  { id: 'CATEGORY_PROMOTIONS', label: 'Promotions', sub: unreadOf, action: 'Clear old promotions', go: ['clean', { preset: 'promos-old' }] },
  { id: 'CATEGORY_SOCIAL', label: 'Social', sub: unreadOf, action: 'Clear old social', go: ['clean', { preset: 'social-old' }] },
  { id: 'CATEGORY_UPDATES', label: 'Updates', sub: unreadOf, action: 'Archive stale updates', go: ['clean', { preset: 'updates-archive' }] },
  { id: 'SPAM', label: 'Spam', sub: unreadOf, action: 'Empty Spam', go: ['clean', { preset: 'spam' }] },
  { id: 'TRASH', label: 'Trash', sub: () => 'Deleted after 30 days', action: 'Empty Trash', go: ['clean', { preset: 'empty-trash' }] },
];

function Delta({ value }) {
  if (!value) return null;
  const up = value > 0;
  return (
    <span className={`kpi-delta ${up ? 'is-up' : 'is-down'}`}>
      <span aria-hidden="true">{up ? '▲' : '▼'}</span>
      <span className="sr-only">{up ? 'Up' : 'Down'}</span> {fmtNumber(Math.abs(value))}
      <span className="sr-only"> since your last visit</span>
    </span>
  );
}

function Kpi({ label, value, sub, action, delta, onClick, loading }) {
  if (loading) {
    return (
      <div className="kpi" aria-hidden="true">
        <span className="kpi-label">{label}</span>
        <span className="sk sk-num" />
        <span className="sk sk-line" />
      </div>
    );
  }
  return (
    <button type="button" className="kpi" onClick={onClick}>
      <span className="kpi-label">{label}</span>
      <span className="kpi-value">
        {value == null ? '–' : fmtNumber(value)}
        <Delta value={delta} />
      </span>
      <span className="kpi-sub">{sub}</span>
      <span className="kpi-action">{action}</span>
    </button>
  );
}

function Reclaimable({ state, baseline, onRetry, goTo }) {
  const { data, error } = state;
  const delta = data ? kpiDelta(baseline, 'reclaimable', data.count) : null;
  return (
    <section className="reclaim" aria-labelledby="reclaim-title" aria-busy={!data && !error}>
      <h2 id="reclaim-title" className="reclaim-title">
        You could clear
      </h2>
      {error ? (
        <div className="reclaim-error" role="alert">
          <p>Gmail didn’t answer, so there is no estimate yet.</p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <div aria-hidden="true">
          <span className="sk sk-hero" />
          <span className="sk sk-line" />
          <span className="sk sk-line" />
          <span className="sk sk-line" />
        </div>
      ) : (
        <div className="reclaim-body">
          <div className="reclaim-lead">
            <p className="reclaim-value">
              <span className="reclaim-num">
                {data.exact ? '' : '≈ '}
                {fmtNumber(data.count)}
              </span>
              <span className="reclaim-unit">{data.count === 1 ? 'email' : 'emails'}</span>
              <Delta value={delta} />
            </p>
            <p className="reclaim-size">
              {data.minBytes > 0 ? (
                <>
                  At least <strong>{fmtBytes(data.minBytes)}</strong> of storage, counting only emails over 1 MB.
                </>
              ) : (
                'None of them is over 1 MB, so the space saved would be small.'
              )}
            </p>
          </div>
          <div className="reclaim-detail">
            <ul className="reclaim-parts">
              {data.parts.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => goTo('clean', { preset: p.preset })}>
                    <span>{p.label}</span>
                    <span className="reclaim-part-num">
                      {p.exact ? '' : '≈ '}
                      {fmtNumber(p.count)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {!data.exact && (
              <p className="reclaim-note">Gmail estimates counts marked ≈. Preview in Quick clean gives the exact number.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export default function Overview({ ctx }) {
  const { gmail, run, unsubs, statsVersion, goTo, store, uid } = ctx;
  const [baseline] = useState(() => kpiBaseline(store, uid));
  const [profile, setProfile] = useState(null);
  const [labels, setLabels] = useState(null);
  const [labelsError, setLabelsError] = useState(false);
  const [reclaim, setReclaim] = useState({ data: null, error: false });
  const [attempt, setAttempt] = useState(0);

  const unsubCount = Object.keys(unsubs).length;

  useEffect(() => {
    let alive = true;
    setLabelsError(false);
    (async () => {
      let ls = null;
      const ok = await run(async () => {
        const [p, ...rest] = await Promise.all([
          gmail.getProfile(),
          ...LABELS.map((id) => gmail.getLabel(id).catch(() => null)),
        ]);
        if (!alive) return;
        if (rest.every((l) => l === null)) throw new Error('Gmail didn’t return any folder counts.');
        ls = Object.fromEntries(LABELS.map((id, i) => [id, rest[i]]));
        setProfile(p);
        setLabels(ls);
        saveKpis(
          store,
          uid,
          Object.fromEntries(LABELS.filter((id) => ls[id]).map((id) => [id, ls[id].messagesTotal])),
        );
      });
      if (!alive) return;
      if (!ok) {
        setLabelsError(true);
        return;
      }
      // The estimate needs a dozen small searches, so it fills in after the counts.
      setReclaim((r) => ({ data: r.data, error: false }));
      try {
        const data = await estimateReclaimable(gmail, {
          spam: ls.SPAM?.messagesTotal,
          trash: ls.TRASH?.messagesTotal,
        });
        if (!alive) return;
        setReclaim({ data, error: false });
        saveKpis(store, uid, { reclaimable: data.count });
      } catch (e) {
        if (!alive) return;
        console.error(e);
        setReclaim({ data: null, error: true });
      }
    })();
    return () => {
      alive = false;
    };
  }, [gmail, run, store, uid, statsVersion, attempt]);

  useEffect(() => {
    saveKpis(store, uid, { unsubs: unsubCount });
  }, [store, uid, unsubCount]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  const loading = !labels && !labelsError;

  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <h1>Your mailbox</h1>
          <p className="muted">
            {profile
              ? `${profile.emailAddress} holds ${plural(profile.messagesTotal, 'email')}.`
              : labelsError
                ? 'Counts unavailable.'
                : 'Reading your folders…'}{' '}
            {baseline?.at
              ? `Arrows show changes since your last visit, ${fmtRelative(baseline.at)}.`
              : 'Next time, arrows will show what changed since today.'}
          </p>
        </div>
      </section>

      {labelsError ? (
        <section className="panel state-panel" role="alert">
          <h2>Couldn’t read your folders</h2>
          <p className="muted">Gmail didn’t answer. Check your connection, then try again.</p>
          <div>
            <button type="button" className="btn btn-primary" onClick={retry}>
              Try again
            </button>
          </div>
        </section>
      ) : (
        <div className="kpi-board">
          <Reclaimable state={reclaim} baseline={baseline} onRetry={retry} goTo={goTo} />
          <section className="kpi-grid" aria-label="Folder counts" aria-busy={loading}>
            {KPIS.map((k) => {
              const l = labels?.[k.id];
              return (
                <Kpi
                  key={k.id}
                  label={k.label}
                  loading={loading}
                  value={l?.messagesTotal}
                  sub={l ? k.sub(l) : 'Not available'}
                  action={k.action}
                  delta={l ? kpiDelta(baseline, k.id, l.messagesTotal) : null}
                  onClick={() => goTo(...k.go)}
                />
              );
            })}
            <Kpi
              label="Unsubscribed"
              loading={loading}
              value={unsubCount}
              sub={unsubCount === 1 ? 'sender so far' : 'senders so far'}
              action="Find more newsletters"
              delta={kpiDelta(baseline, 'unsubs', unsubCount)}
              onClick={() => goTo('subscriptions')}
            />
          </section>
        </div>
      )}
    </div>
  );
}
