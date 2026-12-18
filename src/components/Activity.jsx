import { useState } from 'react';
import { fmtRelative } from '../lib/format.js';

export default function Activity({ activity, onUndo, onClear }) {
  const [undoing, setUndoing] = useState(null);

  async function undo(entry) {
    setUndoing(entry.id);
    await onUndo(entry);
    setUndoing(null);
  }

  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <h1>Activity</h1>
          <p className="muted">Everything Gmail Guardian changed in this browser. Recent actions can be undone.</p>
        </div>
        {activity.length > 0 && (
          <button className="btn btn-ghost btn-sm" onClick={onClear}>
            Clear history
          </button>
        )}
      </section>

      {activity.length === 0 ? (
        <div className="empty panel">
          <h2>Nothing changed yet</h2>
          <p className="muted">Each clean-up, unsubscribe and folder rule is listed here, and the recent ones can be undone.</p>
        </div>
      ) : (
        <ul className="panel activity-list">
          {activity.map((e) => (
            <li key={e.id} className={e.undone ? 'undone' : ''}>
              <div>
                <div className="activity-desc">{e.description}</div>
                <div className="muted small">
                  <time dateTime={new Date(e.at).toISOString()}>{fmtRelative(e.at)}</time>
                </div>
              </div>
              {e.undone ? (
                <span className="pill pill-muted">Undone</span>
              ) : e.ids?.length ? (
                <button className="btn btn-ghost btn-sm" onClick={() => undo(e)} disabled={undoing === e.id}>
                  {undoing === e.id ? 'Undoing…' : 'Undo'}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
