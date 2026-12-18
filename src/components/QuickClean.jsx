import { useEffect, useRef, useState } from 'react';
import { fmtNumber, plural } from '../lib/format.js';
import { GmailScopeError } from '../lib/gmail.js';

const ACTIONS = {
  trash: { label: 'Move to Trash', add: ['TRASH'], remove: [], danger: true, verb: 'Moved to Trash', done: (n) => `Moved ${n} to Trash.` },
  archive: { label: 'Archive', add: [], remove: ['INBOX'], verb: 'Archived', done: (n) => `Archived ${n}.` },
  read: { label: 'Mark as read', add: [], remove: ['UNREAD'], verb: 'Marked as read', done: (n) => `Marked ${n} as read.` },
};

const PRESETS = [
  {
    id: 'spam',
    title: 'Empty Spam',
    text: 'Move everything in your Spam folder to Trash.',
    query: 'in:spam',
    includeSpamTrash: true,
    action: 'trash',
    remove: ['SPAM'],
  },
  {
    id: 'promos-old',
    title: 'Old promotions',
    text: 'Promotions older than 30 days. Starred mail is kept.',
    query: 'category:promotions older_than:30d -is:starred',
    action: 'trash',
  },
  {
    id: 'social-old',
    title: 'Old social notifications',
    text: 'Social tab mail older than 30 days. Starred mail is kept.',
    query: 'category:social older_than:30d -is:starred',
    action: 'trash',
  },
  {
    id: 'updates-archive',
    title: 'Archive stale updates',
    text: 'Receipts, statements and notifications older than 90 days leave the inbox but stay searchable.',
    query: 'category:updates older_than:90d in:inbox -is:starred',
    action: 'archive',
  },
  {
    id: 'promos-read',
    title: 'Clear unread promotions',
    text: 'Mark every unread promotional email as read, so your unread count means something again.',
    query: 'category:promotions is:unread',
    action: 'read',
  },
  {
    id: 'big-old',
    title: 'Large old attachments',
    text: 'Emails over 10 MB and older than 1 year: the fastest way to free up storage. Starred mail is kept.',
    query: 'larger:10M older_than:1y -is:starred',
    action: 'trash',
  },
];

const MAX_PER_RUN = 10000;

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * When the Overview sends you to a preset: scroll to it, mark it, move keyboard focus to it
 * and run its Preview so the count is already there.
 */
function useArrival(focusKey, rowRef, onArrive) {
  const [arrived, setArrived] = useState(false);
  const arrive = useRef(onArrive);
  arrive.current = onArrive;
  useEffect(() => {
    if (!focusKey) return undefined;
    const el = rowRef.current;
    el?.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    el?.focus({ preventScroll: true });
    setArrived(true);
    arrive.current?.();
    const t = setTimeout(() => setArrived(false), 2400);
    return () => clearTimeout(t);
  }, [focusKey, rowRef]);
  return arrived;
}

function PresetCard({ preset, ctx, focusKey }) {
  const { gmail, run, confirm, modifyByQuery } = ctx;
  const action = ACTIONS[preset.action];
  const [count, setCount] = useState(null);
  const [state, setState] = useState('idle'); // idle | counting | running
  const rowRef = useRef(null);
  const arrived = useArrival(focusKey, rowRef, () => onCount());

  async function onCount() {
    setState('counting');
    await run(async () => {
      const ids = await gmail.listIds(preset.query, { max: MAX_PER_RUN, includeSpamTrash: preset.includeSpamTrash });
      setCount(ids.length);
    });
    setState('idle');
  }

  async function onRun() {
    const ok = await confirm({
      title: `${preset.title}?`,
      body: (
        <p>
          {action.label} {count != null ? <strong>{plural(count, 'email')}</strong> : 'all matching emails'}
          {count >= MAX_PER_RUN ? ` (the first ${fmtNumber(MAX_PER_RUN)} — run it again for the rest)` : ''}. You can undo
          this from the Activity tab.
          <br />
          <code className="query">{preset.query}</code>
        </p>
      ),
      confirmLabel: action.label,
      danger: action.danger,
    });
    if (!ok) return;
    setState('running');
    await ctx.withJob(preset.title, async (job) => {
      const n = await modifyByQuery({
        query: preset.query,
        includeSpamTrash: preset.includeSpamTrash,
        add: action.add,
        remove: [...action.remove, ...(preset.remove || [])],
        description: `${preset.title}: ${action.verb.toLowerCase()}`,
        max: MAX_PER_RUN,
        onProgress: job.update,
      });
      setCount(n >= MAX_PER_RUN ? null : 0);
      if (!n) return 'Nothing to clean here. Nice!';
      return (
        action.done(plural(n, 'email')) +
        (n >= MAX_PER_RUN ? ' There may be more: run it again to continue.' : '') +
        (action.add.includes('TRASH') ? ' You can undo this from the Activity tab.' : '')
      );
    });
    setState('idle');
  }

  const titleId = `preset-${preset.id}`;
  return (
    <div
      className={`preset ${arrived ? 'is-arrived' : ''}`}
      ref={rowRef}
      tabIndex={-1}
      role="group"
      aria-labelledby={titleId}
    >
      <div className="preset-main">
        <div className="preset-head">
          <h3 id={titleId}>{preset.title}</h3>
          <span className={`pill pill-action-${preset.action}`}>{action.label}</span>
        </div>
        <p className="muted">{preset.text}</p>
      </div>
      <div className="preset-foot">
        <span className="preset-count" aria-live="polite">
          {state === 'counting'
            ? 'Counting…'
            : count == null
              ? ' '
              : count === 0
                ? 'Nothing to clean'
                : `${fmtNumber(count)}${count >= MAX_PER_RUN ? '+' : ''} emails`}
        </span>
        <div className="row-actions">
          <button className="btn btn-ghost btn-sm" onClick={onCount} disabled={state !== 'idle'}>
            Preview
          </button>
          <button
            className={`btn btn-sm ${action.danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={onRun}
            disabled={state !== 'idle' || count === 0}
          >
            {state === 'running' ? 'Working…' : action.label}
          </button>
        </div>
      </div>
    </div>
  );
}

function EmptyTrashCard({ ctx, focusKey }) {
  const { gmail, run, confirm, logActivity, hasFullAccess, requestFullAccess, dropFullAccess } = ctx;
  const [count, setCount] = useState(null);
  const [state, setState] = useState('idle'); // idle | counting | deleting | granting
  const rowRef = useRef(null);
  const arrived = useArrival(focusKey, rowRef, () => onCount());

  async function onCount() {
    setState('counting');
    await run(async () => {
      const ids = await gmail.listIds('in:trash', { max: MAX_PER_RUN, includeSpamTrash: true });
      setCount(ids.length);
    });
    setState('idle');
  }

  async function onGrant() {
    setState('granting');
    await requestFullAccess();
    setState('idle');
  }

  async function onDelete() {
    const ok = await confirm({
      title: 'Permanently delete everything in Trash?',
      body: (
        <p>
          {count != null ? <strong>{plural(count, 'email')}</strong> : 'Every email in Trash'} will be deleted{' '}
          <strong>forever</strong>. This cannot be undone, by this app or by Gmail.
        </p>
      ),
      confirmLabel: 'Delete forever',
      requireText: 'DELETE',
      danger: true,
    });
    if (!ok) return;
    setState('deleting');
    await ctx.withJob('Emptying Trash', async (job) => {
      try {
        job.update('Finding emails in Trash…');
        const ids = await gmail.listIds('in:trash', {
          max: MAX_PER_RUN,
          includeSpamTrash: true,
          onPage: (n) => job.update(`Finding emails in Trash… ${fmtNumber(n)} found`),
        });
        if (!ids.length) {
          setCount(0);
          return 'Trash is already empty.';
        }
        job.update(`Deleting ${plural(ids.length, 'email')} forever…`, 0, ids.length);
        await gmail.batchDelete(ids, (d) => job.update(`Deleting ${plural(ids.length, 'email')} forever…`, d, ids.length));
        logActivity({
          kind: 'delete',
          description: `Permanently deleted ${plural(ids.length, 'email')} from Trash`,
          count: ids.length,
          ids: null, // cannot be undone
        });
        setCount(ids.length >= MAX_PER_RUN ? null : 0);
        return (
          `Permanently deleted ${plural(ids.length, 'email')}.` +
          (ids.length >= MAX_PER_RUN ? ' There may be more: run it again to continue.' : '')
        );
      } catch (e) {
        if (e instanceof GmailScopeError) {
          dropFullAccess();
          throw new Error('Google did not grant the delete permission. Press “Allow permanent delete” and tick every box.');
        }
        throw e;
      }
    });
    setState('idle');
  }

  return (
    <div
      className={`preset danger-zone ${arrived ? 'is-arrived' : ''}`}
      ref={rowRef}
      tabIndex={-1}
      role="group"
      aria-labelledby="preset-empty-trash"
    >
      <div className="preset-main">
        <div className="preset-head">
          <h3 id="preset-empty-trash">Empty Trash</h3>
          <span className="pill pill-danger">Delete forever</span>
        </div>
        <p className="muted">
          Permanently deletes everything in Gmail’s Trash and frees up storage. Unlike the other clean-ups,
          this <strong>cannot be undone</strong>.
          {!hasFullAccess &&
            ' Google requires an extra permission for this. You’ll be asked once per session.'}
        </p>
      </div>
      <div className="preset-foot">
        <span className="preset-count" aria-live="polite">
          {state === 'counting'
            ? 'Counting…'
            : count == null
              ? ' '
              : count === 0
                ? 'Trash is empty'
                : `${fmtNumber(count)}${count >= MAX_PER_RUN ? '+' : ''} emails`}
        </span>
        <div className="row-actions">
          <button className="btn btn-ghost btn-sm" onClick={onCount} disabled={state !== 'idle'}>
            Preview
          </button>
          {hasFullAccess ? (
            <button className="btn btn-danger btn-sm" onClick={onDelete} disabled={state !== 'idle' || count === 0}>
              {state === 'deleting' ? 'Deleting…' : 'Delete forever'}
            </button>
          ) : (
            <button className="btn btn-danger btn-sm" onClick={onGrant} disabled={state !== 'idle'}>
              {state === 'granting' ? 'Waiting for Google…' : 'Allow permanent delete'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function CustomClean({ ctx }) {
  const [query, setQuery] = useState('');
  const [actionId, setActionId] = useState('trash');
  const preset = {
    id: 'custom',
    title: 'Custom search',
    text: 'Any Gmail search, e.g. from:linkedin.com older_than:6m',
    query: query.trim(),
    action: actionId,
  };
  return (
    <div className="panel custom-clean">
      <h2>Custom clean-up</h2>
      <p className="muted">
        Use any Gmail search operator: <code>from:</code>, <code>subject:</code>, <code>older_than:</code>,{' '}
        <code>has:attachment</code>, <code>larger:</code>…
      </p>
      <div className="custom-row">
        <label className="field grow">
          <span>Gmail search</span>
          <input
            className="search"
            placeholder="from:noreply@medium.com older_than:3m"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="field">
          <span>Then</span>
          <select value={actionId} onChange={(e) => setActionId(e.target.value)}>
          {Object.entries(ACTIONS).map(([id, a]) => (
            <option key={id} value={id}>
              {a.label}
            </option>
          ))}
          </select>
        </label>
      </div>
      {preset.query && <PresetCard key={`${preset.query}|${actionId}`} preset={preset} ctx={ctx} />}
    </div>
  );
}

export default function QuickClean({ ctx }) {
  const f = ctx.focus?.tab === 'clean' ? ctx.focus : null;
  const keyFor = (id) => (f?.preset === id ? f.key : null);
  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <h1>Quick clean</h1>
          <p className="muted">
            One-tap sweeps for the usual clutter. Press Preview to see how many emails match first.
            Everything goes to Trash first, except “Empty Trash”, which deletes forever.
          </p>
        </div>
      </section>
      <section className="panel preset-list" aria-label="Clean-ups">
        {PRESETS.map((p) => (
          <PresetCard key={p.id} preset={p} ctx={ctx} focusKey={keyFor(p.id)} />
        ))}
        <EmptyTrashCard ctx={ctx} focusKey={keyFor('empty-trash')} />
      </section>
      <CustomClean ctx={ctx} />
    </div>
  );
}
