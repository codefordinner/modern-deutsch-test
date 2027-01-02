import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { QueryStoreContext } from '../../api/queryCache';
import { QueryStore } from '../../api/queryStore';
import type { AppTab } from '../../config/tabs';
import { TrainerContent } from './TrainerContent';
import { trainerScreens } from './trainerScreens';
import { lazyScreen } from './lazyScreen';

const loaded = vi.hoisted(() => [] as string[]);
vi.mock('../WordsTrainer', () => {
  loaded.push('words');
  return { WordsTrainer: () => <div>Карточки слов</div> };
});
vi.mock('../PictureDescriptionTrainer', () => {
  loaded.push('pictures');
  return { PictureDescriptionTrainer: () => null };
});
vi.mock('../AdminPanel', () => {
  loaded.push('admin');
  return { AdminPanel: () => null };
});

function route(activeTab: AppTab) {
  return (
    <QueryStoreContext value={new QueryStore()}>
      <TrainerContent
        activeTab={activeTab}
        learnerId="learner"
        onAnswer={vi.fn()}
        profileProps={{ isAdmin: false, hideLogout: false, onLogout: vi.fn() }}
      />
    </QueryStoreContext>
  );
}

it('renders the catalog immediately and loads only the requested trainer on a direct link', async () => {
  expect(renderToStaticMarkup(route('trainers'))).toContain('href="#/words"');
  expect(loaded).toEqual([]);

  const pending = renderToStaticMarkup(route('words'));
  expect(pending).toContain('href="#/trainers"');
  expect(pending).toContain('<progress');

  await trainerScreens.words.preload();
  expect(renderToStaticMarkup(route('words'))).toContain('Карточки слов');
  expect(loaded).toEqual(['words']);
});

it('shares a pending import and forwards its failure to the screen error boundary', async () => {
  const load = vi.fn(async () => { throw new Error('module unavailable'); });
  const Screen = lazyScreen(load);
  await Promise.all([Screen.preload(), Screen.preload()]);
  expect(load).toHaveBeenCalledOnce();
  expect(() => renderToStaticMarkup(<Screen />)).toThrow('module unavailable');
});
