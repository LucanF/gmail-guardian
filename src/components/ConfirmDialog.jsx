import { useCallback, useRef, useState } from 'react';

/** Promise-based confirm dialog: `if (await confirm({...})) { ... }` */
export function useConfirm() {
  const [state, setState] = useState(null);
  const [typed, setTyped] = useState('');
  const resolver = useRef(null);

  const confirm = useCallback(
    (opts) =>
      new Promise((resolve) => {
        resolver.current = resolve;
        setTyped('');
        setState(opts);
      }),
    [],
  );

  const close = (result) => {
    resolver.current?.(result);
    resolver.current = null;
    setState(null);
  };

  const dialog = state ? (
    <div className="modal-backdrop" onClick={() => close(false)}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="confirm-title">{state.title}</h3>
        {state.body && <div className="modal-body">{state.body}</div>}
        {state.requireText && (
          <label className="field">
            <span>
              Type <strong>{state.requireText}</strong> to confirm
            </span>
            <input
              className="search"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoFocus
              autoComplete="off"
            />
          </label>
        )}
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={() => close(false)}>
            Cancel
          </button>
          <button
            className={`btn ${state.danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => close(true)}
            disabled={Boolean(state.requireText) && typed.trim() !== state.requireText}
            autoFocus={!state.requireText}
          >
            {state.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return [confirm, dialog];
}
