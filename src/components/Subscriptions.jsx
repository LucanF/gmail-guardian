import { useEffect, useMemo, useRef, useState } from 'react';
import { scanSenders } from '../lib/scanner.js';
import {
  METHOD_LABELS,
  buildUnsubscribeEmail,
  extractBodies,
  findBodyUnsubscribeLinks,
  oneClickUnsubscribe,
  unsubscribeMethod,
} from '../lib/unsubscribe.js';
import { GmailAuthError, GmailScopeError } from '../lib/gmail.js';
import { fmtDate, fmtNumber, plural } from '../lib/format.js';

const SCOPES = [
  { id: 'year', label: 'All mail, last 12 months', q: 'newer_than:1y -in:sent -in:drafts -in:chats' },
  { id: 'promos', label: 'Promotions tab', q: 'category:promotions' },
  { id: 'inbox', label: 'Inbox only', q: 'in:inbox' },
  { id: 'all', label: 'All mail, any date', q: '-in:sent -in:drafts -in:chats' },
];
const SIZES = [250, 500, 1000, 2000, 5000];

// Senders are allowed up to 2 days to process an unsubscribe (Gmail/Yahoo bulk-sender rules).
const GRACE_MS = 2 * 86400000;

export default function Subscriptions({ ctx }) {
  const { gmail, run, toast, confirm, unsubs, markUnsubscribed, modifyByQuery } = ctx;

  const [scopeId, setScopeId] = useState('year');
  const [size, setSize] = useState(1000);
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null); // { scanned, senders }
  const [filter, setFilter] = useState('');
  const [onlyLists, setOnlyLists] = useState(true);
  const [hideHandled, setHideHandled] = useState(false);
  const [sort, setSort] = useState('count');
  const [selected, setSelected] = useState(() => new Set());
  const [busy, setBusy] = useState({});
  const [manual, setManual] = useState([]);
  const [verify, setVerify] = useState({}); // email -> { still, checkedAt, blocked }
  const [picker, setPicker] = useState(null); // { sender, loading, links }
  const abortRef = useRef(null);

  const scope = SCOPES.find((s) => s.id === scopeId);

  // Arriving from the Overview (e.g. the Inbox figure): pick that scope and focus the scan button.
  const startRef = useRef(null);
  const focus = ctx.focus?.tab === 'subscriptions' ? ctx.focus : null;
  useEffect(() => {
    if (!focus) return;
    if (focus.scope && !progress) setScopeId(focus.scope);
    window.scrollTo({ top: 0 });
    startRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.key]);

  async function startScan() {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setSelected(new Set());
    setManual([]);
    setProgress({ phase: 'listing', done: 0, total: 0 });
    await ctx.withJob(
      'Scanning your mailbox',
      async (job) => {
        const res = await scanSenders(gmail, {
          query: scope.q,
          max: size,
          signal: ctrl.signal,
          onProgress: (p) => {
            setProgress(p);
            if (p.phase === 'listing') job.update('Finding emails…');
            else job.update(`Reading email ${fmtNumber(p.done)} of ${fmtNumber(p.total)}…`, p.done, p.total);
          },
        });
        setResult(res);
        const lists = res.senders.filter((s) => s.unsub).length;
        return `Scanned ${plural(res.scanned, 'email')} from ${plural(res.senders.length, 'sender')}. ${fmtNumber(lists)} of them are mailing lists you can unsubscribe from.`;
      },
      { onCancel: () => ctrl.abort() },
    );
    setProgress(null);
    abortRef.current = null;
  }

  const patchSender = (email, patch) =>
    setResult((r) => r && { ...r, senders: r.senders.map((s) => (s.email === email ? { ...s, ...patch } : s)) });

  const setBusyFor = (email, label) =>
    setBusy((b) => {
      const next = { ...b };
      if (label) next[email] = label;
      else delete next[email];
      return next;
    });

  /** Marks the row busy and shows the progress window while `fn(job)` runs. */
  async function withBusy(s, label, title, fn) {
    setBusyFor(s.email, label);
    await ctx.withJob(title, fn);
    setBusyFor(s.email, null);
  }

  /**
   * Automatic unsubscribe. The browser can't read the sender's reply to a one-click
   * request, so when the sender also offers an email address we use BOTH channels
   * to make it as reliable as possible. Throws if no channel worked.
   */
  async function performUnsubscribe(s) {
    const u = s.unsub;
    const used = [];
    const errors = [];
    if (u?.oneClick) {
      try {
        // The demo client simulates the POST instead of contacting the sender.
        await (gmail.oneClickUnsubscribe ?? oneClickUnsubscribe)(u.http);
        used.push('one-click');
      } catch (e) {
        errors.push(`couldn’t reach ${new URL(u.http).hostname} (${e.message})`);
      }
    }
    if (u?.mailto) {
      try {
        await gmail.sendRaw(buildUnsubscribeEmail(u.mailto));
        used.push('email');
      } catch (e) {
        if (e instanceof GmailAuthError) throw e;
        errors.push(`couldn’t send the unsubscribe email (${e.message})`);
      }
    }
    if (!used.length) {
      throw new Error(errors.length ? `Unsubscribe failed: ${errors.join('; ')}.` : 'This sender has no automatic unsubscribe option.');
    }
    markUnsubscribed(s.email, used.join('+'));
    return used;
  }

  /** null | 'waiting' | 'stopped' | 'still' for a sender we've unsubscribed from. */
  function unsubStatus(email, latestSeen) {
    const done = unsubs[email];
    if (!done) return null;
    const v = verify[email];
    if (v) return v.still ? 'still' : Date.now() - done.at < GRACE_MS ? 'waiting' : 'stopped';
    if (latestSeen && latestSeen > done.at + GRACE_MS) return 'still';
    return Date.now() - done.at < GRACE_MS ? 'waiting' : null;
  }

  /** Checks Gmail for emails each unsubscribed sender sent after the 2-day grace period. */
  async function checkUnsubscribes() {
    const entries = Object.entries(unsubs);
    if (!entries.length) {
      ctx.toast.info('You haven’t unsubscribed from anyone with this app yet.');
      return;
    }
    await ctx.withJob('Checking who is still emailing you', async (job) => {
      const results = {};
      let still = 0;
      let waiting = 0;
      for (const [i, [email, done]] of entries.entries()) {
        job.update(`Checking ${email}…`, i, entries.length);
        const after = Math.floor((done.at + GRACE_MS) / 1000);
        if (Date.now() - done.at < GRACE_MS) {
          waiting++;
          results[email] = { still: 0, checkedAt: Date.now() };
          continue;
        }
        const ids = await gmail.listIds(`from:(${email}) after:${after}`, { max: 50 });
        results[email] = { still: ids.length, checkedAt: Date.now() };
        if (ids.length) still++;
      }
      setVerify((v) => ({ ...v, ...results }));
      const stopped = entries.length - still - waiting;
      const parts = [`${plural(stopped, 'sender')} stopped emailing you.`];
      if (waiting) parts.push(`${waiting} were unsubscribed less than 2 days ago, so it’s too early to tell.`);
      if (still) parts.push(`${plural(still, 'sender')} ignored the unsubscribe. They’re listed at the top of the page with a “Block” button.`);
      return { message: parts.join(' '), warning: still > 0 };
    });
  }

  /**
   * Guaranteed fallback: a Gmail filter that sends all their future emails straight to Trash,
   * plus moving the existing ones there. Works even if the sender ignores unsubscribes.
   */
  async function onBlock(s) {
    if (!ctx.hasExtra('filters')) {
      const ok = await ctx.requestExtra('filters');
      if (!ok) return;
    }
    const ok = await confirm({
      title: `Block ${s.name}?`,
      body: (
        <p>
          A Gmail filter will send every future email from <strong>{s.email}</strong> straight to Trash, and
          their current emails move to Trash too. You can remove the filter later on the Organize tab.
        </p>
      ),
      confirmLabel: 'Block sender',
      danger: true,
    });
    if (!ok) return;
    withBusy(s, 'Blocking…', `Blocking ${s.name}`, async (job) => {
      job.update('Creating the Gmail filter…');
      let filterId = null;
      try {
        const f = await gmail.createFilter({ from: s.email }, { addLabelIds: ['TRASH'], removeLabelIds: ['INBOX'] });
        filterId = f?.id || null;
      } catch (e) {
        if (e instanceof GmailScopeError) {
          ctx.dropExtra('filters');
          throw new Error('Google didn’t grant the filter permission. Try again and tick every box.');
        }
        if (!(e.status === 400 && /exist/i.test(e.message))) throw e;
      }
      const n = await trashSender(s, job);
      const rules = ctx.store.getRules();
      ctx.store.setRules([
        { id: crypto.randomUUID(), from: s.email, labelId: 'TRASH', labelName: 'Trash (blocked)', skipInbox: true, markRead: false, filterId, at: Date.now() },
        ...rules.filter((r) => r.from !== s.email),
      ]);
      setVerify((v) => ({ ...v, [s.email]: { ...(v[s.email] || {}), blocked: true } }));
      patchSender(s.email, { cleared: 'blocked' });
      return `Blocked ${s.name}. Their future emails go straight to Trash, and ${plural(n, 'existing email')} moved there too.`;
    });
  }

  async function trashSender(s, job) {
    const n = await modifyByQuery({
      query: `from:${s.email}`,
      add: ['TRASH'],
      description: `Moved emails from ${s.name} to Trash`,
      onProgress: job?.update,
    });
    patchSender(s.email, { cleared: 'trash' });
    return n;
  }

  /** Opens the latest email from this sender and looks for unsubscribe links in it. */
  async function findLinks(s) {
    setPicker({ sender: s, loading: true, links: [] });
    const ok = await run(async () => {
      const id = s.latestId || (await gmail.listIds(`from:${s.email}`, { max: 1 }))[0];
      if (!id) throw new Error(`No emails from ${s.email} found.`);
      const links = findBodyUnsubscribeLinks(extractBodies(await gmail.getFull(id)));
      // The header link (if any) goes last as a fallback.
      if (s.unsub?.http && !links.some((l) => l.url === s.unsub.http)) {
        links.push({ url: s.unsub.http, label: 'Link from the email header', host: new URL(s.unsub.http).hostname });
      }
      setPicker({ sender: s, loading: false, links });
    });
    if (!ok) setPicker(null);
  }

  function onUnsubscribe(s, alsoTrash = false) {
    const method = unsubscribeMethod(s.unsub);
    if (method === 'none') {
      findLinks(s);
      return;
    }
    if (method === 'link') {
      // Must open synchronously inside the click handler or popup blockers kick in.
      window.open(s.unsub.http, '_blank', 'noopener,noreferrer');
      markUnsubscribed(s.email, 'link');
      toast.info(`Opened ${s.name}’s unsubscribe page in a new tab — confirm there if asked.`);
      if (alsoTrash) {
        withBusy(s, 'Trashing…', `Moving ${s.name}’s emails to Trash`, async (job) => {
          const n = await trashSender(s, job);
          return `Moved ${plural(n, 'email')} to Trash. Finish unsubscribing on the page that opened in a new tab.`;
        });
      }
      return;
    }
    withBusy(s, 'Unsubscribing…', `Unsubscribing from ${s.name}`, async (job) => {
      job.update(s.unsub?.oneClick ? 'Sending the unsubscribe request…' : 'Sending the unsubscribe email…');
      const used = await performUnsubscribe(s);
      let msg =
        used.length === 2
          ? `Sent ${s.name} both a one-click unsubscribe request and an unsubscribe email.`
          : used[0] === 'email'
            ? `Sent an unsubscribe email to ${s.name}.`
            : `Sent ${s.name} a one-click unsubscribe request.`;
      if (alsoTrash) {
        const n = await trashSender(s, job);
        msg += ` Moved ${plural(n, 'email')} to Trash.`;
      }
      return `${msg} Senders have up to 2 days to stop. After that, use “Check if they stopped” to make sure. If they keep emailing you, you can block them.`;
    });
  }

  async function onTrashAll(s) {
    const ok = await confirm({
      title: `Trash all email from ${s.name}?`,
      body: (
        <p>
          Every message from <strong>{s.email}</strong> will move to Gmail’s Trash. You can undo this
          from the Activity tab, or recover from Trash for 30 days.
        </p>
      ),
      confirmLabel: 'Move to Trash',
      danger: true,
    });
    if (!ok) return;
    withBusy(s, 'Trashing…', `Moving ${s.name}’s emails to Trash`, async (job) => {
      const n = await trashSender(s, job);
      return n ? `Moved ${plural(n, 'email')} from ${s.name} to Trash.` : `No emails from ${s.name} were found.`;
    });
  }

  function onArchiveAll(s) {
    withBusy(s, 'Archiving…', `Archiving ${s.name}’s emails`, async (job) => {
      const n = await modifyByQuery({
        query: `from:${s.email} in:inbox`,
        remove: ['INBOX'],
        description: `Archived emails from ${s.name}`,
        onProgress: job.update,
      });
      patchSender(s.email, { cleared: 'archive' });
      return n ? `Archived ${plural(n, 'email')} from ${s.name}.` : 'Nothing left in the inbox from this sender.';
    });
  }

  async function onSpam(s) {
    const ok = await confirm({
      title: `Report ${s.name} as spam?`,
      body: (
        <p>
          All messages from <strong>{s.email}</strong> move to Spam, and Gmail learns to filter this
          sender in future.
        </p>
      ),
      confirmLabel: 'Report spam',
      danger: true,
    });
    if (!ok) return;
    withBusy(s, 'Reporting…', `Reporting ${s.name} as spam`, async (job) => {
      const n = await modifyByQuery({
        query: `from:${s.email}`,
        add: ['SPAM'],
        remove: ['INBOX'],
        description: `Reported ${s.name} as spam`,
        onProgress: job.update,
      });
      patchSender(s.email, { cleared: 'spam' });
      return `Moved ${plural(n, 'email')} from ${s.name} to Spam.`;
    });
  }

  const visible = useMemo(() => {
    if (!result) return [];
    const f = filter.trim().toLowerCase();
    const list = result.senders.filter(
      (s) =>
        (!onlyLists || s.unsub) &&
        (!hideHandled || ((!unsubs[s.email] || unsubStatus(s.email, s.latest) === 'still') && !s.cleared)) &&
        (!f || s.email.includes(f) || s.name.toLowerCase().includes(f)),
    );
    const sorters = {
      count: (a, b) => b.count - a.count,
      unread: (a, b) => b.unread / b.count - a.unread / a.count || b.count - a.count,
      latest: (a, b) => b.latest - a.latest,
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return list.sort(sorters[sort]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, filter, onlyLists, hideHandled, sort, unsubs, verify]);

  const selectedList = visible.filter((s) => selected.has(s.email));
  const allSelected = visible.length > 0 && selectedList.length === visible.length;

  function toggle(email) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(email)) next.delete(email);
      else next.add(email);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(visible.map((s) => s.email)));
  }

  async function bulk(kind) {
    const list = selectedList;
    if (!list.length) return;
    const verb = { unsub: 'Unsubscribe from', both: 'Unsubscribe from and trash', trash: 'Trash all email from' }[kind];
    const ok = await confirm({
      title: `${verb} ${plural(list.length, 'sender')}?`,
      body: (
        <>
          <p>
            {kind !== 'trash' &&
              'Senders with 1-click or email unsubscribe are handled automatically. Senders that need a web page are listed afterwards for you to open. '}
            {kind !== 'unsub' && 'All their emails move to Trash (undoable from Activity).'}
          </p>
          <ul className="modal-list">
            {list.slice(0, 8).map((s) => (
              <li key={s.email}>{s.name}</li>
            ))}
            {list.length > 8 && <li>…and {list.length - 8} more</li>}
          </ul>
        </>
      ),
      confirmLabel: verb.split(' ')[0],
      danger: kind !== 'unsub',
    });
    if (!ok) return;

    const needsManual = [];
    let unsubscribed = 0;
    let trashed = 0;
    let failed = 0;
    await ctx.withJob(`${verb} ${plural(list.length, 'sender')}`, async (job) => {
      for (const [i, s] of list.entries()) {
        setBusyFor(s.email, 'Working…');
        const sub = { update: (step) => job.update(`${i + 1} of ${list.length} · ${s.name}: ${step}`, i, list.length) };
        sub.update('starting…');
        try {
          if (kind !== 'trash') {
            const m = unsubscribeMethod(s.unsub);
            if (m === 'link' || m === 'none') needsManual.push(s);
            else {
              sub.update('unsubscribing…');
              await performUnsubscribe(s);
              unsubscribed++;
            }
          }
          if (kind !== 'unsub') trashed += await trashSender(s, sub);
        } catch (e) {
          if (e instanceof GmailAuthError) throw e;
          console.warn(s.email, e);
          failed++;
        } finally {
          setBusyFor(s.email, null);
        }
      }
      const parts = [];
      if (unsubscribed) parts.push(`Unsubscribed from ${plural(unsubscribed, 'sender')}.`);
      if (trashed) parts.push(`Moved ${plural(trashed, 'email')} to Trash.`);
      if (needsManual.length) {
        parts.push(`${plural(needsManual.length, 'sender')} need one more click on their website (listed above the table).`);
      }
      if (failed) parts.push(`${plural(failed, 'sender')} failed; try them one by one.`);
      return {
        message: parts.join(' ') || 'Nothing needed doing.',
        warning: Boolean(failed || needsManual.length),
      };
    });

    setSelected(new Set());
    setManual(needsManual);
  }

  const pct = progress?.total ? Math.round((progress.done / progress.total) * 100) : null;

  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <h1>Subscriptions</h1>
          <p className="muted">
            Scans the headers of your recent mail to find who sends you the most and how to
            unsubscribe. An email’s content is only opened when you ask the app to find an unsubscribe
            link in it.
          </p>
        </div>
      </section>

      <section className="panel scan-bar">
        <label className="field">
          <span>Look in</span>
          <select value={scopeId} onChange={(e) => setScopeId(e.target.value)} disabled={!!progress}>
            {SCOPES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Emails to scan</span>
          <select value={size} onChange={(e) => setSize(Number(e.target.value))} disabled={!!progress}>
            {SIZES.map((n) => (
              <option key={n} value={n}>
                Latest {fmtNumber(n)}
              </option>
            ))}
          </select>
        </label>
        {progress ? (
          <button className="btn btn-ghost" onClick={() => abortRef.current?.abort()}>
            Cancel
          </button>
        ) : (
          <button className="btn btn-primary" onClick={startScan} ref={startRef}>
            {result ? 'Scan again' : 'Start scan'}
          </button>
        )}
        {Object.keys(unsubs).length > 0 && !progress && (
          <button className="btn btn-ghost" onClick={checkUnsubscribes} title="Look for emails they sent after you unsubscribed">
            Check if they stopped ({Object.keys(unsubs).length})
          </button>
        )}
        {progress && (
          <div className="progress-wrap">
            <div className="progress">
              <div className={`progress-fill ${pct === null ? 'indeterminate' : ''}`} style={{ width: pct === null ? undefined : `${pct}%` }} />
            </div>
            <span className="muted small">
              {progress.phase === 'listing'
                ? 'Finding messages…'
                : `Reading ${fmtNumber(progress.done)} / ${fmtNumber(progress.total)}`}
            </span>
          </div>
        )}
      </section>

      {(() => {
        const ignoring = Object.entries(verify).filter(([, v]) => v.still && !v.blocked);
        if (!ignoring.length) return null;
        return (
          <section className="panel notice notice-danger">
            <h3>{plural(ignoring.length, 'sender')} kept emailing you after you unsubscribed</h3>
            <p className="muted small">
              Some senders ignore unsubscribe requests. Blocking them creates a Gmail filter that sends their
              emails straight to Trash. That always works, whatever the sender does.
            </p>
            <ul className="manual-list">
              {ignoring.map(([email, v]) => {
                const s = result?.senders.find((x) => x.email === email) || { email, name: email, unsub: null };
                return (
                  <li key={email}>
                    <span>
                      <strong>{s.name}</strong> <span className="muted small">{plural(v.still, 'email')} since</span>
                    </span>
                    <span className="row-actions">
                      <button className="btn btn-ghost btn-sm" onClick={() => findLinks(s)}>
                        Find link in email
                      </button>
                      <button className="btn btn-danger btn-sm" onClick={() => onBlock(s)}>
                        Block
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })()}

      {manual.length > 0 && (
        <section className="panel notice">
          <div className="notice-head">
            <h3>{plural(manual.length, 'sender')} need you to finish on their website</h3>
            <button className="btn btn-ghost btn-sm" onClick={() => setManual([])}>
              Dismiss
            </button>
          </div>
          <ul className="manual-list">
            {manual.map((s) => (
              <li key={s.email}>
                <span>{s.name}</span>
                <span className="row-actions">
                  {s.unsub?.http && (
                    <a
                      className="btn btn-secondary btn-sm"
                      href={s.unsub.http}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => markUnsubscribed(s.email, 'link')}
                    >
                      Open unsubscribe page
                    </a>
                  )}
                  <button className="btn btn-ghost btn-sm" onClick={() => findLinks(s)}>
                    Find link in email
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!result && !progress && (
        <div className="empty panel">
          <h2>No scan yet</h2>
          <p className="muted">Pick where to look and press Start scan. 1,000 emails take about 30 seconds.</p>
        </div>
      )}

      {result && (
        <section className="panel table-card">
          <div className="table-toolbar">
            <input
              className="search"
              type="search"
              placeholder="Search senders"
              aria-label="Search senders"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <label className="check">
              <input type="checkbox" checked={onlyLists} onChange={(e) => setOnlyLists(e.target.checked)} />
              Only senders with an unsubscribe header
            </label>
            <label className="check">
              <input type="checkbox" checked={hideHandled} onChange={(e) => setHideHandled(e.target.checked)} />
              Hide handled
            </label>
            <label className="field inline">
              <span>Sort</span>
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="count">Most emails</option>
                <option value="unread">Least read</option>
                <option value="latest">Most recent</option>
                <option value="name">Name</option>
              </select>
            </label>
            <span className="muted small grow-right">{plural(visible.length, 'sender')}</span>
          </div>

          {selectedList.length > 0 && (
            <div className="bulk-bar">
              <strong>{selectedList.length} selected</strong>
              <button className="btn btn-primary btn-sm" onClick={() => bulk('unsub')}>
                Unsubscribe
              </button>
              <button className="btn btn-danger btn-sm" onClick={() => bulk('both')}>
                Unsubscribe + trash
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => bulk('trash')}>
                Trash all
              </button>
            </div>
          )}

          <div className="table-scroll">
            <table className="senders">
              <thead>
                <tr>
                  <th className="col-check">
                    <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all" />
                  </th>
                  <th>Sender</th>
                  <th className="num">Emails</th>
                  <th className="num">Unread</th>
                  <th>Last</th>
                  <th>Unsubscribe</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((s) => {
                  const method = unsubscribeMethod(s.unsub);
                  const done = unsubs[s.email];
                  const status = unsubStatus(s.email, s.latest);
                  const isBusy = busy[s.email];
                  const unreadPct = Math.round((s.unread / s.count) * 100);
                  return (
                    <tr key={s.email} className={s.cleared ? 'row-cleared' : ''}>
                      <td className="col-check">
                        <input
                          type="checkbox"
                          checked={selected.has(s.email)}
                          onChange={() => toggle(s.email)}
                          aria-label={`Select ${s.name}`}
                        />
                      </td>
                      <td className="col-sender">
                        <div className="sender-name">{s.name}</div>
                        <div className="sender-email">{s.email}</div>
                        {s.subjects[0] && <div className="sender-subject" title={s.subjects.join('\n')}>“{s.subjects[0]}”</div>}
                      </td>
                      <td className="num strong" data-label="Emails">{fmtNumber(s.count)}</td>
                      <td className="num" data-label="Unread">
                        <span className={`pill ${unreadPct >= 80 ? 'pill-warn' : ''}`}>{unreadPct}%</span>
                      </td>
                      <td className="nowrap" data-label="Last">{fmtDate(s.latest)}</td>
                      <td className="col-status">
                        {status === 'still' ? (
                          <span className="pill pill-warn" title={`You unsubscribed on ${new Date(done.at).toLocaleString()}, but they kept emailing you.`}>
                            Still emailing you
                          </span>
                        ) : status === 'stopped' ? (
                          <span className="pill pill-done" title="No emails from them since the 2-day grace period">
                            Stopped
                          </span>
                        ) : done ? (
                          <span className="pill pill-waiting" title={`Requested ${new Date(done.at).toLocaleString()}. Senders have up to 2 days to stop.`}>
                            {done.method === 'link' ? 'Page opened' : 'Requested'} {fmtDate(done.at)}
                          </span>
                        ) : (
                          <span className={`pill pill-${method}`}>{METHOD_LABELS[method]}</span>
                        )}
                        {s.cleared && <span className="pill pill-muted">{{ trash: 'Trashed', archive: 'Archived', spam: 'Spam', blocked: 'Blocked' }[s.cleared]}</span>}
                      </td>
                      <td className="col-actions">
                        {isBusy ? (
                          <span className="busy-label">
                            <span className="spinner spinner-sm" /> {isBusy}
                          </span>
                        ) : (
                          <div className="row-actions">
                            {status === 'still' && s.cleared !== 'blocked' && (
                              <button className="btn btn-danger btn-sm" onClick={() => onBlock(s)} title="Send all their future emails straight to Trash">
                                Block
                              </button>
                            )}
                            {method === 'none' && (
                              <button className="btn btn-secondary btn-sm" onClick={() => findLinks(s)} title="Look for an unsubscribe link inside their latest email">
                                Find link
                              </button>
                            )}
                            {method !== 'none' && (
                              <>
                                <button className="btn btn-primary btn-sm" onClick={() => onUnsubscribe(s)}>
                                  Unsubscribe
                                </button>
                                <button className="btn btn-secondary btn-sm" onClick={() => onUnsubscribe(s, true)} title="Unsubscribe and move all their emails to Trash">
                                  + Trash
                                </button>
                              </>
                            )}
                            <details className="menu">
                              <summary className="btn btn-ghost btn-sm" aria-label={`More actions for ${s.name}`}>
                                More
                              </summary>
                              <div className="menu-pop" onClick={(e) => e.currentTarget.parentElement.removeAttribute('open')}>
                                <button onClick={() => onBlock(s)}>Block: auto-trash future emails</button>
                                <button onClick={() => ctx.organizeSender(s)}>Move to its own folder…</button>
                                <button onClick={() => findLinks(s)}>Find unsubscribe link in email</button>
                                <button onClick={() => onTrashAll(s)}>Trash all emails</button>
                                <button onClick={() => onArchiveAll(s)}>Archive from inbox</button>
                                <button onClick={() => onSpam(s)}>Report as spam</button>
                                <a href={`https://mail.google.com/mail/u/0/#search/${encodeURIComponent(`from:${s.email}`)}`} target="_blank" rel="noreferrer">
                                  View in Gmail
                                </a>
                              </div>
                            </details>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={7} className="empty-row">
                      No senders match these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="muted small table-foot">
            Counts are from the {fmtNumber(result.scanned)} scanned emails. “Trash” and “Archive” act on
            <em> all </em>mail from that sender, not just the scanned sample.
          </p>
        </section>
      )}
      {picker && (
        <div className="modal-backdrop" onClick={() => setPicker(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="picker-title" onClick={(e) => e.stopPropagation()}>
            <h3 id="picker-title">Unsubscribe from {picker.sender.name}</h3>
            {picker.loading ? (
              <p className="muted">
                <span className="spinner spinner-sm" /> Looking inside their latest email…
              </p>
            ) : picker.links.length ? (
              <>
                <p className="muted small">
                  These links were found in their latest email. Open the most likely one and confirm on
                  their page. Most senders stop within a couple of days.
                </p>
                <ul className="link-list">
                  {picker.links.map((l, i) => (
                    <li key={l.url} className={i === 0 ? 'best' : ''}>
                      <a
                        href={l.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          markUnsubscribed(picker.sender.email, 'link');
                          toast.info('Opened in a new tab. Confirm there if the page asks.');
                        }}
                      >
                        <span className="link-label">
                          {l.label}
                          {i === 0 && <span className="pill pill-one-click">Most likely</span>}
                        </span>
                        <span className="link-host">{l.host}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="muted">
                No unsubscribe link was found in their latest email. Use <strong>Report as spam</strong> so
                Gmail filters them, or <strong>Trash all emails</strong>.
              </p>
            )}
            <div className="modal-actions">
              {!picker.loading && !picker.links.length && (
                <button
                  className="btn btn-danger"
                  onClick={() => {
                    const s = picker.sender;
                    setPicker(null);
                    onSpam(s);
                  }}
                >
                  Report as spam
                </button>
              )}
              <button className="btn btn-ghost" onClick={() => setPicker(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
