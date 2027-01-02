import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { QueryStoreContext } from '../api/queryCache';
import { QueryStore } from '../api/queryStore';
import { ConfirmContext } from '../hooks/confirmContext';
import { AdminPanel } from './AdminPanel';

const loaded = vi.hoisted(() => [] as string[]);
vi.mock('./admin/useAIQueueMonitor', () => ({ useAIQueueMonitor: () => ({ activeCount: 0 }) }));
vi.mock('./admin/WordsTab', () => {
  loaded.push('words');
  return { WordsTab: () => null };
});
vi.mock('./admin/UsersTab', () => {
  loaded.push('users');
  return { UsersTab: () => <div>Список пользователей</div> };
});

afterEach(() => vi.unstubAllGlobals());

it('keeps admin navigation available before loading the linked section', () => {
  vi.stubGlobal('window', { location: { hash: '#/admin?tab=users' } });
  const panel = (
    <QueryStoreContext value={new QueryStore()}>
      <ConfirmContext value={async () => false}>
        <AdminPanel />
      </ConfirmContext>
    </QueryStoreContext>
  );
  const pending = renderToStaticMarkup(panel);
  expect(pending).toContain('href="#/admin?tab=users" aria-current="page"');
  expect(pending).toContain('<progress');

  expect(loaded).toEqual([]);
});
