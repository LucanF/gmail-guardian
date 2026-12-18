import { useCallback, useMemo, useRef, useState } from 'react';

export function useToasts() {
  const [toasts, setToasts] = useState([]);
  const seq = useRef(0);

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const push = useCallback(
    (kind, message, ms = 5000) => {
      const id = ++seq.current;
      setToasts((t) => [...t.slice(-4), { id, kind, message }]);
      if (ms) setTimeout(() => dismiss(id), ms);
    },
    [dismiss],
  );

  const api = useMemo(
    () => ({
      success: (m) => push('success', m),
      info: (m) => push('info', m),
      error: (m) => push('error', m, 9000),
    }),
    [push],
  );

  return { toasts, dismiss, toast: api };
}

const MARKS = {
  success: <path d="m5 10.5 3.2 3.2L15 7" />,
  error: <path d="M10 5.5v5.5M10 14.2v.3" />,
  info: <path d="M10 9v5.5M10 5.8v.3" />,
};
const KIND_NAMES = { success: 'Done', error: 'Problem', info: 'Note' };

export function ToastHost({ toasts, dismiss }) {
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <svg className="toast-mark" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
            <circle cx="10" cy="10" r="9" />
            {MARKS[t.kind]}
          </svg>
          <span>
            <span className="sr-only">{KIND_NAMES[t.kind]}: </span>
            {t.message}
          </span>
          <button className="toast-close" onClick={() => dismiss(t.id)} aria-label="Dismiss">
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <path d="m5 5 10 10M15 5 5 15" />
            </svg>
          </button>
        </div>
      ))}
    </div>
  );
}
