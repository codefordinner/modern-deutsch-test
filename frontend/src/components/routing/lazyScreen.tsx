import { useId, useSyncExternalStore, type ComponentType } from 'react';

// Suspense can keep a fallback visible for ~300 ms even for a cached module.
// Subscribe to the import directly so the screen appears as soon as it is ready.
export function lazyScreen<P extends object>(load: () => Promise<ComponentType<P>>) {
  let result: { Screen: ComponentType<P> } | { error: unknown } | undefined;
  let pending: Promise<void> | undefined;
  const snapshot = () => result;

  function preload() {
    return pending ??= load().then(
      (Screen) => { result = { Screen }; },
      (error: unknown) => { result = { error }; },
    );
  }

  function subscribe(notify: () => void) {
    let active = true;
    if (!result) void preload().then(() => { if (active) notify(); });
    return () => { active = false; };
  }

  function LazyScreen(props: P) {
    const id = useId();
    const state = useSyncExternalStore(subscribe, snapshot, snapshot);
    if (!state) {
      return (
        <div className="centered-message screen-loading">
          <label htmlFor={id}>Загрузка раздела…</label>
          <br />
          <progress id={id} />
        </div>
      );
    }
    if ('error' in state) throw state.error;
    return <state.Screen {...props} />;
  }

  return Object.assign(LazyScreen, { preload });
}
