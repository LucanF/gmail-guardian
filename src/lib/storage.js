// Per-user local persistence (unsubscribe history + activity log).
// Kept in the browser only; nothing is written to Firebase.

const MAX_ACTIVITY = 60;
const KEEP_IDS_FOR = 15; // only the most recent entries keep message ids for undo

export function createStore(uid) {
  const key = (name) => `gg.${uid}.${name}`;
  const read = (name, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key(name))) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const write = (name, value) => {
    try {
      localStorage.setItem(key(name), JSON.stringify(value));
    } catch {
      /* quota exceeded or storage disabled */
    }
  };

  return {
    getActivity: () => read('activity', []),
    setActivity: (list) =>
      write(
        'activity',
        list.slice(0, MAX_ACTIVITY).map((e, i) => (i < KEEP_IDS_FOR ? e : { ...e, ids: null })),
      ),
    getUnsubs: () => read('unsubs', {}),
    setUnsubs: (map) => write('unsubs', map),
    getRules: () => read('rules', []),
    setRules: (list) => write('rules', list),
  };
}
