import { useCallback, useEffect, useState } from 'react';
import { fmtBytes, fmtNumber, fmtRelative, plural } from '../lib/format.js';
import { COUNT_CAP, estimateReclaimable, inboxCategoryCounts, kpiBaseline, kpiDelta, saveKpis } from '../lib/kpis.js';

// Gmail's sidebar and tabs count conversations, not single emails, so the cards do too.
// CATEGORY_PURCHASES is not in Google's documented label list; it is asked for and the card only
// appears when this account's Gmail returns it.
const LABELS = ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_UPDATES', 'CATEGORY_PURCHASES', 'SPAM', 'TRASH'];
const OPTIONAL = new Set(['CATEGORY_PURCHASES']);
const CATEGORIES = ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_UPDATES'];

const unreadText = (unread, total) => (!total ? 'Empty' : unread ? `${fmtNumber(unread)} unread` : 'All read');
const countText = ({ count, capped }) => `${fmtNumber(count)}${capped ? '+' : ''}`;

/** A category card: the Inbox tab's conversations, with the all-mail figure beside it. */
function categoryFigure(l, inbox) {
  if (!inbox) {
    // The Inbox searches failed: fall back to the label's own figure, and say what it counts.
    return { value: l.threadsTotal, sub: `${unreadText(l.threadsUnread, l.threadsTotal)} · all mail, archived included` };
  }
  const { total, unread } = inbox;
  const unreadPart = !total.count ? 'None in Inbox' : unread.count ? `${countText(unread)} unread` : 'All read';
  return { value: total.count, display: countText(total), sub: `${unreadPart} · ${fmtNumber(l.threadsTotal)} in all mail` };
}

// Each figure opens the place where you can act on it. `scoped` cards wait for Inbox searches.
const KPIS = [
  {
    id: 'inbox', label: 'Inbox', labelId: 'INBOX', action: 'See who fills it', go: ['subscriptions', { scope: 'inbox' }],
    figure: (l) => ({ value: l.threadsTotal, sub: unreadText(l.threadsUnread, l.threadsTotal) }),
  },
  {
    id: 'unread', label: 'Unread', labelId: 'UNREAD', action: 'Mark promotions read', go: ['clean', { preset: 'promos-read' }],
    figure: (l) => ({ value: l.threadsTotal, sub: 'All mail, archived included' }),
  },
  { id: 'promotions', label: 'Promotions', labelId: 'CATEGORY_PROMOTIONS', scoped: true, action: 'Clear old promotions', go: ['clean', { preset: 'promos-old' }] },
  { id: 'social', label: 'Social', labelId: 'CATEGORY_SOCIAL', scoped: true, action: 'Clear old social', go: ['clean', { preset: 'social-old' }] },
  { id: 'updates', label: 'Updates', labelId: 'CATEGORY_UPDATES', scoped: true, action: 'Archive stale updates', go: ['clean', { preset: 'updates-archive' }] },
  {
    id: 'purchases', label: 'Purchases', labelId: 'CATEGORY_PURCHASES', action: 'See who sends them', go: ['subscriptions'],
    figure: (l) => ({ value: l.threadsTotal, sub: `${unreadText(l.threadsUnread, l.threadsTotal)} · all mail` }),
  },
  {
    id: 'spam', label: 'Spam', labelId: 'SPAM', action: 'Empty Spam', go: ['clean', { preset: 'spam' }],
    figure: (l) => ({ value: l.threadsTotal, sub: l.threadsTotal ? plural(l.messagesTotal, 'email') : 'Empty' }),
  },
  {
    id: 'trash', label: 'Trash', labelId: 'TRASH', action: 'Empty Trash', go: ['clean', { preset: 'empty-trash' }],
    figure: (l) => ({ value: l.threadsTotal, sub: `${plural(l.messagesTotal, 'email')} · deleted after 30 days` }),
  },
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

function Kpi({ label, value, display, sub, action, delta, onClick, loading }) {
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
        {display ?? (value == null ? '–' : fmtNumber(value))}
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
                {fmtNumber(data.count)}
                {data.capped ? '+' : ''}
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
                      {fmtNumber(p.count)}
                      {p.capped ? '+' : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {data.capped && (
              <p className="reclaim-note">
                Counting stops at {fmtNumber(COUNT_CAP)} per line; a figure with + is higher. Preview in Quick clean gives the full number.
              </p>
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
  // Inbox-only category counts: { data, done }. data stays null if the searches fail.
  const [inbox, setInbox] = useState({ data: null, done: false });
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
        const values = {};
        for (const k of KPIS) if (!k.scoped && ls[k.labelId]) values[k.id] = k.figure(ls[k.labelId]).value;
        saveKpis(store, uid, values);
      });
      if (!alive) return;
      if (!ok) {
        setLabelsError(true);
        return;
      }
      // Both need a series of small searches, so they fill in after the folder counts.
      setReclaim((r) => ({ data: r.data, error: false }));
      const inboxJob = inboxCategoryCounts(gmail, CATEGORIES.filter((id) => ls[id])).then(
        (data) => {
          if (!alive) return;
          setInbox({ data, done: true });
          const values = {};
          for (const k of KPIS) if (k.scoped && data[k.labelId]) values[k.id] = data[k.labelId].total.count;
          saveKpis(store, uid, values);
        },
        (e) => {
          if (!alive) return;
          console.error(e);
          setInbox({ data: null, done: true });
        },
      );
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
      await inboxJob;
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
              ? `${profile.emailAddress} holds ${plural(profile.threadsTotal ?? profile.messagesTotal, profile.threadsTotal != null ? 'conversation' : 'email')}${
                  profile.threadsTotal != null ? `, ${plural(profile.messagesTotal, 'email')} in all, counting Sent, Spam and Trash` : ''
                }. The cards count conversations, as Gmail does.`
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
          <section className="kpi-grid" aria-label="Folder counts" aria-busy={loading || !inbox.done}>
            {KPIS.map((k) => {
              const l = labels?.[k.labelId];
              if (!l && OPTIONAL.has(k.labelId)) return null;
              const label = k.scoped ? `${k.label} in Inbox` : k.label;
              const f = !l ? null : k.scoped ? categoryFigure(l, inbox.data?.[k.labelId]) : k.figure(l);
              return (
                <Kpi
                  key={k.id}
                  label={label}
                  loading={loading || (k.scoped && l && !inbox.done)}
                  value={f?.value}
                  display={f?.display}
                  sub={f ? f.sub : 'Not available'}
                  action={k.action}
                  delta={f && (!k.scoped || inbox.data) ? kpiDelta(baseline, k.id, f.value) : null}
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
