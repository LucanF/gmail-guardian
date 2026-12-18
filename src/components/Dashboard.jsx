import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { describeAuthError, useAuth } from '../auth.jsx';
import { createGmail, GmailAuthError } from '../lib/gmail.js';
import { createStore } from '../lib/storage.js';
import { fmtNumber, plural } from '../lib/format.js';
import { ToastHost, useToasts } from './Toasts.jsx';
import { useConfirm } from './ConfirmDialog.jsx';
import Logo from './Logo.jsx';
import Overview from './Overview.jsx';
import Subscriptions from './Subscriptions.jsx';
import QuickClean from './QuickClean.jsx';
import Activity from './Activity.jsx';
import Organize from './Organize.jsx';
import JobModal from './JobModal.jsx';
import ThemeSwitch from './ThemeSwitch.jsx';

const TABS = [
  ['overview', 'Overview'],
  ['subscriptions', 'Subscriptions'],
  ['clean', 'Quick clean'],
  ['organize', 'Organize'],
  ['activity', 'Activity'],
];

export default function Dashboard() {
  const { user, logout, getAccessToken, expireToken, connectGmail, grantedExtras, dropExtra, demo, gmail: demoGmail } =
    useAuth();
  const gmail = useMemo(() => demoGmail || createGmail(getAccessToken), [demoGmail, getAccessToken]);
  const store = useMemo(() => createStore(user.uid), [user.uid]);
  const { toasts, dismiss, toast } = useToasts();
  const [confirm, confirmDialog] = useConfirm();

  const [tab, setTab] = useState('overview');
  // Where to land inside a tab when another view sends you there (e.g. a preset in Quick clean).
  const [focus, setFocus] = useState(null);
  const goTo = useCallback((next, target) => {
    setTab(next);
    setFocus(target ? { ...target, tab: next, key: Date.now() } : null);
  }, []);
  const tabsRef = useRef(null);
  useEffect(() => {
    // On phones the tab row scrolls sideways: keep the active tab in view.
    tabsRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab]);
  const [activity, setActivity] = useState(() => store.getActivity());
  const [unsubs, setUnsubs] = useState(() => store.getUnsubs());
  const [statsVersion, setStatsVersion] = useState(0);

  const handleError = useCallback(
    (err) => {
      if (err?.name === 'AbortError') return;
      if (err instanceof GmailAuthError) {
        expireToken(); // shows the reconnect screen
        return;
      }
      console.error(err);
      toast.error(err?.message || String(err));
    },
    [expireToken, toast],
  );

  /** Runs an async action, routing errors to toasts / reconnect. Returns true on success. */
  const run = useCallback(
    async (fn) => {
      try {
        await fn();
        return true;
      } catch (e) {
        handleError(e);
        return false;
      }
    },
    [handleError],
  );

  const logActivity = useCallback(
    (entry) => {
      setActivity((prev) => {
        const next = [{ id: crypto.randomUUID(), at: Date.now(), ...entry }, ...prev];
        store.setActivity(next);
        return next;
      });
      setStatsVersion((v) => v + 1);
    },
    [store],
  );

  const markUnsubscribed = useCallback(
    (email, method) => {
      setUnsubs((prev) => {
        const next = { ...prev, [email]: { method, at: Date.now() } };
        store.setUnsubs(next);
        return next;
      });
    },
    [store],
  );

  /**
   * Shows the progress window while `fn` runs, then a Done / Failed summary.
   * `fn(job)` can call `job.update(step, done, total)` and returns the summary text
   * (or `{ message, warning: true }`). Returns true on success.
   */
  const [job, setJob] = useState(null);
  const withJob = useCallback(
    async (title, fn, { onCancel } = {}) => {
      const id = crypto.randomUUID();
      const patch = (p) => setJob((j) => (j && j.id === id ? { ...j, ...p } : j));
      setJob({ id, title, status: 'running', step: 'Starting…', progress: null, startedAt: Date.now(), onCancel });
      const handle = {
        update: (step, done, total) =>
          patch({ step, progress: total ? { done: Math.min(done, total), total } : null }),
      };
      try {
        const result = await fn(handle);
        const r = typeof result === 'object' && result ? result : { message: result };
        patch({ status: r.warning ? 'warning' : 'done', summary: r.message || 'All done.', progress: null });
        setStatsVersion((v) => v + 1);
        return true;
      } catch (e) {
        if (e?.name === 'AbortError') {
          setJob(null);
          return false;
        }
        if (e instanceof GmailAuthError) {
          setJob(null);
          expireToken();
          return false;
        }
        console.error(e);
        patch({ status: 'error', summary: e?.message || String(e), progress: null });
        return false;
      }
    },
    [expireToken],
  );

  /** Finds every message matching `query` and applies a label change to all of them. */
  const modifyByQuery = useCallback(
    async ({ query, includeSpamTrash = false, add = [], remove = [], description, max = 10000, onProgress }) => {
      onProgress?.('Finding emails…');
      const ids = await gmail.listIds(query, {
        max,
        includeSpamTrash,
        onPage: (n) => onProgress?.(`Finding emails… ${fmtNumber(n)} found`),
      });
      if (!ids.length) return 0;
      onProgress?.(`Updating ${plural(ids.length, 'email')}…`, 0, ids.length);
      await gmail.batchModify(ids, add, remove, (done) =>
        onProgress?.(`Updating ${plural(ids.length, 'email')}…`, done, ids.length),
      );
      logActivity({
        kind: 'modify',
        description: `${description} (${plural(ids.length, 'email')})`,
        count: ids.length,
        add,
        remove,
        ids,
      });
      return ids.length;
    },
    [gmail, logActivity],
  );

  const undo = useCallback(
    async (entry) => {
      const ok = await withJob('Undoing', async (job) => {
        job.update(`Restoring ${plural(entry.ids.length, 'email')}…`, 0, entry.ids.length);
        await gmail.batchModify(entry.ids, entry.remove, entry.add, (d) =>
          job.update(`Restoring ${plural(entry.ids.length, 'email')}…`, d, entry.ids.length),
        );
        return `Restored ${plural(entry.ids.length, 'email')} to where they were.`;
      });
      if (!ok) return;
      setActivity((prev) => {
        const next = prev.map((e) => (e.id === entry.id ? { ...e, undone: true } : e));
        store.setActivity(next);
        return next;
      });
    },
    [gmail, store, withJob],
  );

  const clearHistory = useCallback(() => {
    setActivity([]);
    store.setActivity([]);
  }, [store]);

  /** Asks Google for an extra permission ('delete' | 'filters'). Must run straight from a click. */
  const requestExtra = useCallback(
    async (name, successMessage) => {
      try {
        await connectGmail({ extra: name });
        if (successMessage) toast.success(successMessage);
        return true;
      } catch (e) {
        const msg = describeAuthError(e);
        if (msg) toast.error(msg);
        return false;
      }
    },
    [connectGmail, toast],
  );

  const [organizePrefill, setOrganizePrefill] = useState(null);

  const ctx = {
    withJob,
    hasExtra: (name) => grantedExtras.includes(name),
    requestExtra,
    dropExtra,
    hasFullAccess: grantedExtras.includes('delete'),
    requestFullAccess: () => requestExtra('delete', 'Permission granted. You can now empty Trash.'),
    dropFullAccess: () => dropExtra('delete'),
    organizePrefill,
    clearOrganizePrefill: () => setOrganizePrefill(null),
    organizeSender: (s) => {
      setOrganizePrefill({ from: s.email, label: s.name, key: Date.now() });
      goTo('organize');
    },
    store,
    uid: user.uid,
    gmail,
    run,
    toast,
    confirm,
    unsubs,
    markUnsubscribed,
    modifyByQuery,
    logActivity,
    statsVersion,
    goTo,
    focus,
  };

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      {demo && (
        <div className="demo-banner">
          <span>
            <strong>Demo mode.</strong> A made-up mailbox; nothing is sent to Gmail.
          </span>
          <button className="btn-inline" onClick={logout}>
            Exit demo
          </button>
        </div>
      )}
      <header className="topbar">
        <div className="brand-row">
          <Logo />
          <span className="brand-name">Gmail Guardian</span>
        </div>
        <nav className="tabs" role="tablist" aria-label="Sections" ref={tabsRef}>
          {TABS.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              className={`tab ${tab === id ? 'active' : ''}`}
              onClick={() => goTo(id)}
            >
              {label}
              {id === 'activity' && activity.length > 0 && (
                <span className="tab-badge">
                  {activity.length}
                  <span className="sr-only"> changes</span>
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="user-box">
          <ThemeSwitch />
          {user.photoURL ? (
            <img src={user.photoURL} alt="" className="avatar" referrerPolicy="no-referrer" />
          ) : (
            <div className="avatar avatar-fallback" aria-hidden="true">
              {(user.email || '?')[0].toUpperCase()}
            </div>
          )}
          <span className="user-email">{user.email}</span>
          <button className="btn btn-ghost btn-sm" onClick={logout}>
            {demo ? 'Exit demo' : 'Sign out'}
          </button>
        </div>
      </header>

      <main className="content" id="main" tabIndex={-1}>
        {tab === 'overview' && <Overview ctx={ctx} />}
        {/* Subscriptions stays mounted so scan results survive tab switches */}
        <div hidden={tab !== 'subscriptions'}>
          <Subscriptions ctx={ctx} />
        </div>
        {tab === 'clean' && <QuickClean ctx={ctx} />}
        {tab === 'organize' && <Organize ctx={ctx} />}
        {tab === 'activity' && <Activity activity={activity} onUndo={undo} onClear={clearHistory} />}
      </main>

      <footer className="footer">
        <p>
          Runs entirely in your browser. Cleaned mail waits in Gmail’s Trash for 30 days.{' '}
          <a href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">
            Revoke access
          </a>
        </p>
      </footer>

      {confirmDialog}
      <JobModal job={job} onClose={() => setJob(null)} />
      <ToastHost toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
