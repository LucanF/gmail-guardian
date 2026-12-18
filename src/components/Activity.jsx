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
        <div className="empty card">
          <h3>Nothing yet</h3>
          <p className="muted">Actions you take will show up here.</p>
        </div>
      ) : (
        <ul className="card activity-list">
          {activity.map((e) => (
            <li key={e.id} className={e.undone ? 'undone' : ''}>
              <div>
                <div className="activity-desc">{e.description}</div>
                <div className="muted small">{fmtRelative(e.at)}</div>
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
