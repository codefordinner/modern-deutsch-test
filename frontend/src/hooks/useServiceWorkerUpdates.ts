import { useEffect, useEffectEvent } from 'react';
import { CATEGORIES_KEY, WORDS_KEY } from './useDictionary';
import type { QueryStore } from '../api/queryStore';

/**
 * Talks to public/sw.js (production only):
 *  - a new worker waiting to take over  -> activate it and reload the page;
 *  - DICTIONARY_UPDATED from the worker -> the cached dictionary is refetched, so a slow-network
 *    session that was shown the cached copy catches up without a page reload.
 */
export function useServiceWorkerUpdates(queries?: QueryStore) {
  const invalidateQueries = useEffectEvent((prefix: string) => queries?.invalidate(prefix));
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
    const container = navigator.serviceWorker;
    let cancelled = false;
    let waitingWorker: ServiceWorker | null = null;
    const activateUpdate = (worker: ServiceWorker) => {
      if (waitingWorker === worker) return;
      waitingWorker = worker;
      worker.postMessage({ type: 'SKIP_WAITING' });
    };

    const watch = (registration: ServiceWorkerRegistration) => {
      // A waiting worker plus a controller means this is an update, not the first install.
      if (registration.waiting && container.controller) activateUpdate(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && container.controller) activateUpdate(installing);
        });
      });
    };

    container.getRegistration().then((registration) => {
      if (registration && !cancelled) watch(registration);
    });

    const onMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'DICTIONARY_UPDATED') return;
      invalidateQueries(event.data.url === '/api/categories' ? CATEGORIES_KEY : WORDS_KEY);
    };
    container.addEventListener('message', onMessage);

    // Reload once the newly activated worker controls the page.
    const hadController = !!container.controller;
    let reloading = false;
    const onControllerChange = () => {
      if (!hadController || reloading) return;
      reloading = true;
      window.location.reload();
    };
    container.addEventListener('controllerchange', onControllerChange);

    return () => {
      cancelled = true;
      container.removeEventListener('message', onMessage);
      container.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);
}
