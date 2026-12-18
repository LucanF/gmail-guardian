import { useEffect, useState } from 'react';
import { fmtNumber } from '../lib/format.js';

const LABELS = [
  ['INBOX', 'Inbox', 'inbox'],
  ['CATEGORY_PROMOTIONS', 'Promotions', 'promo'],
  ['CATEGORY_SOCIAL', 'Social', 'social'],
  ['CATEGORY_UPDATES', 'Updates', 'updates'],
  ['SPAM', 'Spam', 'spam'],
  ['TRASH', 'Trash', 'trash'],
];

export default function Overview({ ctx }) {
  const { gmail, run, unsubs, statsVersion, goTo } = ctx;
  const [profile, setProfile] = useState(null);
  const [labels, setLabels] = useState(null);

  useEffect(() => {
    let alive = true;
    run(async () => {
      const [p, ...ls] = await Promise.all([
        gmail.getProfile(),
        ...LABELS.map(([id]) => gmail.getLabel(id).catch(() => null)),
      ]);
      if (!alive) return;
      setProfile(p);
      setLabels(Object.fromEntries(LABELS.map(([id], i) => [id, ls[i]])));
    });
    return () => {
      alive = false;
    };
  }, [gmail, run, statsVersion]);

  const unsubCount = Object.keys(unsubs).length;
  const spam = labels?.SPAM?.messagesTotal ?? 0;
  const promos = labels?.CATEGORY_PROMOTIONS?.messagesTotal ?? 0;

  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <h1>Your mailbox at a glance</h1>
          <p className="muted">
            {profile
              ? `${profile.emailAddress} · ${fmtNumber(profile.messagesTotal)} emails in total`
              : 'Loading your mailbox…'}
          </p>
        </div>
      </section>

      <section className="stat-grid">
        {LABELS.map(([id, label, tone]) => {
          const l = labels?.[id];
          return (
            <div key={id} className={`stat-card tone-${tone}`}>
              <span className="stat-label">{label}</span>
              <span className="stat-value">{labels ? fmtNumber(l?.messagesTotal) : '…'}</span>
              <span className="stat-sub">
                {l ? `${fmtNumber(l.messagesUnread)} unread` : labels ? 'not available' : ' '}
              </span>
            </div>
          );
        })}
        <div className="stat-card tone-done">
          <span className="stat-label">Unsubscribed</span>
          <span className="stat-value">{fmtNumber(unsubCount)}</span>
          <span className="stat-sub">senders so far</span>
        </div>
      </section>

      <section className="suggest-grid">
        <div className="card suggest">
          <h3>Find your newsletters</h3>
          <p className="muted">
            Scan recent mail, see which senders flood your inbox, and unsubscribe from the ones you
            don’t read.
          </p>
          <button className="btn btn-primary" onClick={() => goTo('subscriptions')}>
            Scan subscriptions
          </button>
        </div>
        <div className="card suggest">
          <h3>Sweep the clutter</h3>
          <p className="muted">
            {labels
              ? `${fmtNumber(spam)} spam and ${fmtNumber(promos)} promotional emails are waiting.`
              : 'Empty Spam and clear old Promotions and Social mail in bulk.'}
          </p>
          <button className="btn btn-secondary" onClick={() => goTo('clean')}>
            Open quick clean
          </button>
        </div>
      </section>
    </div>
  );
}
