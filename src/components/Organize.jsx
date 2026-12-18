import { useCallback, useEffect, useRef, useState } from 'react';
import { GmailScopeError, mapLimit } from '../lib/gmail.js';
import { scanSenders } from '../lib/scanner.js';
import { fmtNumber, plural } from '../lib/format.js';

// Gmail only accepts colours from its own palette.
const COLORS = ['#4a86e8', '#16a766', '#ffad47', '#a479e2', '#fb4c2f', '#f691b3', '#43d692', '#666666'];

const EMPTY_FORM = { from: '', label: '', color: COLORS[0], skipInbox: true, markRead: false, future: true };

/** Gmail's search name for a label: "Online Shops" -> label:online-shops */
const labelSearch = (name) => `label:${name.toLowerCase().replace(/[\s/]+/g, '-')}`;
const gmailLabelUrl = (name) =>
  `https://mail.google.com/mail/u/0/#label/${encodeURIComponent(name).replace(/%20/g, '+')}`;

export default function Organize({ ctx }) {
  const {
    gmail,
    run,
    confirm,
    store,
    modifyByQuery,
    hasExtra,
    requestExtra,
    dropExtra,
    organizePrefill,
    clearOrganizePrefill,
  } = ctx;

  const [form, setForm] = useState(EMPTY_FORM);
  const [working, setWorking] = useState(false);
  const [rules, setRules] = useState(() => store.getRules());
  const [folders, setFolders] = useState(null);
  const [suggestions, setSuggestions] = useState(null);
  const [suggesting, setSuggesting] = useState(false);
  const formRef = useRef(null);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  // "Move to its own folder" from the Subscriptions tab.
  useEffect(() => {
    if (!organizePrefill) return;
    setForm({ ...EMPTY_FORM, from: organizePrefill.from, label: organizePrefill.label });
    clearOrganizePrefill();
    formRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [organizePrefill, clearOrganizePrefill]);

  const saveRules = (next) => {
    setRules(next);
    store.setRules(next);
  };

  const loadFolders = useCallback(async () => {
    await run(async () => {
      const labels = (await gmail.listLabels()).filter((l) => l.type === 'user');
      const detailed = await mapLimit(labels.slice(0, 60), 5, (l) => gmail.getLabel(l.id).catch(() => l));
      setFolders(detailed.sort((a, b) => (b.messagesTotal || 0) - (a.messagesTotal || 0)));
    });
  }, [gmail, run]);

  useEffect(() => {
    loadFolders();
  }, [loadFolders]);

  async function onCreate(e) {
    e.preventDefault();
    const from = form.from.trim();
    const name = form.label.trim();
    if (!from || !name) return;

    // The Google popup must open straight from the click, before any other awaits.
    if (form.future && !hasExtra('filters')) {
      const ok = await requestExtra('filters');
      if (!ok) return;
    }

    setWorking(true);
    await ctx.withJob(`Creating the “${name}” folder`, async (job) => {
      job.update('Creating the label…');
      const existing = await gmail.listLabels();
      let label = existing.find((l) => l.name.toLowerCase() === name.toLowerCase());
      if (!label) label = await gmail.createLabel(name, form.color);

      const add = [label.id];
      const remove = [...(form.skipInbox ? ['INBOX'] : []), ...(form.markRead ? ['UNREAD'] : [])];

      const moved = await modifyByQuery({
        query: `from:(${from})`,
        add,
        remove,
        description: `Sorted emails from ${from} into “${label.name}”`,
        onProgress: job.update,
      });

      let filterId = null;
      let filterNote = '';
      if (form.future) {
        job.update('Creating the Gmail filter for future emails…');
        try {
          const f = await gmail.createFilter({ from }, { addLabelIds: add, removeLabelIds: remove });
          filterId = f?.id || null;
        } catch (err) {
          if (err instanceof GmailScopeError) {
            dropExtra('filters');
            filterNote = ' Future emails are NOT sorted yet: Google didn’t grant the filter permission.';
          } else if (err.status === 400 && /exist/i.test(err.message)) {
            filterNote = ' A Gmail filter for this sender already existed.';
          } else {
            throw err;
          }
        }
      }

      saveRules([
        {
          id: crypto.randomUUID(),
          from,
          labelId: label.id,
          labelName: label.name,
          skipInbox: form.skipInbox,
          markRead: form.markRead,
          filterId,
          at: Date.now(),
        },
        ...rules.filter((r) => !(r.from === from && r.labelId === label.id)),
      ]);

      setForm(EMPTY_FORM);
      setSuggestions((s) => s && s.filter((x) => x.email !== from));
      job.update('Refreshing your folders…');
      await loadFolders();
      return {
        message:
          `Moved ${plural(moved, 'email')} to “${label.name}”.` +
          (filterId ? ' New emails will go there automatically.' : '') +
          filterNote,
        warning: filterNote.includes('NOT'),
      };
    });
    setWorking(false);
  }

  async function onRemoveRule(rule) {
    if (rule.filterId && !hasExtra('filters')) {
      const ok = await requestExtra('filters');
      if (!ok) return;
    }
    const ok = await confirm({
      title: `Stop sorting ${rule.from}?`,
      body: (
        <p>
          New emails from <strong>{rule.from}</strong> will land in your inbox again. Emails already in “
          {rule.labelName}” stay there. You can undo the original move from the Activity tab.
        </p>
      ),
      confirmLabel: 'Stop sorting',
    });
    if (!ok) return;
    await ctx.withJob(`Stop sorting ${rule.from}`, async (job) => {
      if (rule.filterId) {
        job.update('Removing the Gmail filter…');
        try {
          await gmail.deleteFilter(rule.filterId);
        } catch (e) {
          if (e.status !== 404) throw e; // already deleted in Gmail
        }
      }
      saveRules(rules.filter((r) => r.id !== rule.id));
      return `New emails from ${rule.from} will arrive in your inbox again.`;
    });
  }

  async function onSuggest() {
    setSuggesting(true);
    await run(async () => {
      const { senders } = await scanSenders(gmail, { query: 'in:inbox', max: 500 });
      const sorted = new Set(rules.map((r) => r.from));
      setSuggestions(senders.filter((s) => s.count >= 3 && !sorted.has(s.email)).slice(0, 10));
    });
    setSuggesting(false);
  }

  function pickSuggestion(s) {
    setForm({ ...EMPTY_FORM, from: s.email, label: s.name });
    formRef.current?.scrollIntoView({ behavior: 'smooth' });
  }

  const needsFilterPermission = form.future && !hasExtra('filters');

  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <h1>Organize</h1>
          <p className="muted">
            Give a sender its own folder: create a label, move its emails out of the inbox, and sort new
            ones there automatically.
          </p>
        </div>
      </section>

      <form className="panel organize-form" onSubmit={onCreate} ref={formRef}>
        <h2>New folder rule</h2>
        <div className="form-grid">
          <label className="field">
            <span>Emails from</span>
            <input
              className="search"
              placeholder="news@shop.example  or  @shop.example"
              value={form.from}
              onChange={(e) => set({ from: e.target.value })}
              required
            />
          </label>
          <label className="field">
            <span>Folder (label) name</span>
            <input
              className="search"
              placeholder="Shopping"
              value={form.label}
              onChange={(e) => set({ label: e.target.value })}
              required
            />
          </label>
        </div>

        <div className="field" role="group" aria-labelledby="colour-label">
          <span id="colour-label">Colour</span>
          <div className="swatches">
            {COLORS.map((c) => (
              <button
                type="button"
                key={c}
                className={`swatch ${form.color === c ? 'active' : ''}`}
                style={{ background: c }}
                onClick={() => set({ color: c })}
                aria-label={`Colour ${c}`}
                aria-pressed={form.color === c}
              />
            ))}
          </div>
        </div>

        <div className="options">
          <label className="check">
            <input type="checkbox" checked={form.skipInbox} onChange={(e) => set({ skipInbox: e.target.checked })} />
            <span>
              <strong>Separate from the inbox</strong>: emails live only in their folder
            </span>
          </label>
          <label className="check">
            <input type="checkbox" checked={form.future} onChange={(e) => set({ future: e.target.checked })} />
            <span>
              <strong>Also sort future emails</strong> automatically (creates a Gmail filter)
            </span>
          </label>
          <label className="check">
            <input type="checkbox" checked={form.markRead} onChange={(e) => set({ markRead: e.target.checked })} />
            <span>Mark them as read</span>
          </label>
        </div>

        <div className="form-foot">
          {needsFilterPermission && (
            <span className="muted small">Google will ask once for permission to create filters.</span>
          )}
          <button className="btn btn-primary" type="submit" disabled={working || !form.from.trim() || !form.label.trim()}>
            {working ? 'Sorting…' : 'Create folder & sort emails'}
          </button>
        </div>
      </form>

      <section className="panel">
        <div className="notice-head">
          <div>
            <h2>Suggestions</h2>
            <p className="muted small">Senders that fill your inbox the most (from your latest 500 inbox emails).</p>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={onSuggest} disabled={suggesting}>
            {suggesting ? 'Scanning…' : suggestions ? 'Refresh' : 'Suggest folders'}
          </button>
        </div>
        {suggestions && (
          <ul className="suggest-list">
            {suggestions.length === 0 && <li className="muted">No obvious candidates. Your inbox looks tidy.</li>}
            {suggestions.map((s) => (
              <li key={s.email}>
                <div>
                  <div className="sender-name">{s.name}</div>
                  <div className="sender-email">{s.email}</div>
                </div>
                <span className="pill">{plural(s.count, 'email')}</span>
                <button className="btn btn-ghost btn-sm" onClick={() => pickSuggestion(s)}>
                  Give it a folder
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {rules.length > 0 && (
        <section className="panel">
          <h2>Sorting rules</h2>
          <ul className="rule-list">
            {rules.map((r) => (
              <li key={r.id}>
                <div>
                  <div>
                    <strong>{r.from}</strong> → “{r.labelName}”
                  </div>
                  <div className="muted small">
                    {[
                      r.skipInbox ? 'Skips the inbox' : 'Also stays in inbox',
                      r.markRead ? 'marked read' : null,
                      r.filterId ? 'new emails sorted automatically' : 'existing emails only',
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </div>
                </div>
                <button className="btn btn-ghost btn-sm" onClick={() => onRemoveRule(r)}>
                  Stop sorting
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        <div className="notice-head">
          <h2>Your folders</h2>
          <button className="btn btn-ghost btn-sm" onClick={loadFolders}>
            Refresh
          </button>
        </div>
        {!folders ? (
          <ul className="folder-list" aria-busy="true" aria-label="Loading folders">
            {[0, 1, 2].map((i) => (
              <li key={i} aria-hidden="true">
                <span className="sk sk-line" />
              </li>
            ))}
          </ul>
        ) : folders.length === 0 ? (
          <p className="muted">You don’t have any labels yet. Create one above.</p>
        ) : (
          <ul className="folder-list">
            {folders.map((l) => (
              <li key={l.id}>
                <span className="dot" style={{ background: l.color?.backgroundColor || '#c8cfcc' }} />
                <span className="folder-name">{l.name}</span>
                <span className="muted small">
                  {fmtNumber(l.messagesTotal)} emails
                  {l.messagesUnread ? `, ${fmtNumber(l.messagesUnread)} unread` : ''}
                </span>
                <a href={gmailLabelUrl(l.name)} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                  Open in Gmail
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel tip">
        <h2>Show a folder as its own inbox section</h2>
        <p className="muted">
          Folders appear in Gmail’s left sidebar. To also see one as a separate box on your Gmail home page,
          open Gmail → ⚙ Settings → <em>See all settings</em> → <em>Inbox</em> → Inbox type:{' '}
          <strong>Multiple Inboxes</strong>, and in Section 1 enter{' '}
          <code>{labelSearch(form.label.trim() || rules[0]?.labelName || 'Shopping')}</code>. Google doesn’t
          let apps change this setting, so it takes one manual step.
        </p>
      </section>
    </div>
  );
}
