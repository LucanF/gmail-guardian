import { useEffect, useState } from 'react';

const ICONS = {
  done: (
    <svg viewBox="0 0 48 48" width="52" height="52" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="var(--success)" />
      <path d="m14 25 7 7 13-15" fill="none" stroke="var(--on-accent)" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  warning: (
    <svg viewBox="0 0 48 48" width="52" height="52" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="var(--warning)" />
      <path d="M24 13v14" stroke="var(--on-accent)" strokeWidth="4.5" strokeLinecap="round" />
      <circle cx="24" cy="34" r="2.8" fill="var(--on-accent)" />
    </svg>
  ),
  error: (
    <svg viewBox="0 0 48 48" width="52" height="52" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="var(--danger)" />
      <path d="m16 16 16 16M32 16 16 32" stroke="var(--on-accent)" strokeWidth="4.5" strokeLinecap="round" />
    </svg>
  ),
};

const HEADINGS = { done: 'Done', warning: 'Done, with a note', error: 'Something went wrong' };

function Elapsed({ since }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const s = Math.floor((Date.now() - since) / 1000);
  return <span>{s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`}</span>;
}

/** Progress window for long actions: running → done / warning / error. */
export default function JobModal({ job, onClose }) {
  const running = job?.status === 'running';

  useEffect(() => {
    if (!job || running) return undefined;
    const onKey = (e) => e.key === 'Escape' || e.key === 'Enter' ? onClose() : null;
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [job, running, onClose]);

  // Warn before closing the tab while Gmail is still being changed.
  useEffect(() => {
    if (!running) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [running]);

  if (!job) return null;
  const pct = job.progress ? Math.round((job.progress.done / job.progress.total) * 100) : null;

  return (
    <div className="modal-backdrop job-backdrop" onClick={running ? undefined : onClose}>
      <div
        className={`modal job-modal job-${job.status}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="job-title"
        aria-live="polite"
        aria-busy={running}
        onClick={(e) => e.stopPropagation()}
      >
        {running ? (
          <>
            <div className="job-spinner" aria-hidden="true" />
            <h3 id="job-title">{job.title}</h3>
            <p className="job-step">{job.step}</p>
            <div className="progress job-progress">
              <div
                className={`progress-fill ${pct === null ? 'indeterminate' : ''}`}
                style={{ width: pct === null ? undefined : `${pct}%` }}
              />
            </div>
            <p className="muted small job-meta">
              {pct !== null && <span className="tabular">{pct}%</span>}
              <Elapsed since={job.startedAt} />
              <span>Keep this tab open</span>
            </p>
            {job.onCancel && (
              <button className="btn btn-ghost btn-sm" onClick={job.onCancel}>
                Cancel
              </button>
            )}
          </>
        ) : (
          <>
            <div className="job-icon">{ICONS[job.status]}</div>
            <h3 id="job-title">{HEADINGS[job.status]}</h3>
            <p className="job-title muted small">{job.title}</p>
            <p className="job-summary">{job.summary}</p>
            <button className="btn btn-primary job-close" onClick={onClose} autoFocus>
              {job.status === 'error' ? 'Close' : 'OK'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
