import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ANALYTICS_TRAINER_TYPES, SCORE_TRAINERS, SRS_TRAINERS, TRAINERS } from '@sprachfunke/shared';
import { TrainerCatalog } from '../components/routing/HubPages';
import { parseTab, tabHref } from '../hooks/useHashRoute';
import { APP_TABS, TAB_IDS } from './tabs';

describe('trainer registry', () => {
  const trainers = APP_TABS.filter((tab) => tab.surface === 'trainer');

  it('keeps existing links and renders one card per trainer in catalog order', () => {
    const markup = renderToStaticMarkup(<TrainerCatalog />);
    const links = Array.from(markup.matchAll(/href="([^"]+)"/g), (match) => match[1]);
    expect(links).toEqual([
      '#/words', '#/articles', '#/verbs', '#/pronouns', '#/numbers', '#/time', '#/pictures', '#/listening',
    ]);
    expect(new Set(TAB_IDS).size).toBe(TAB_IDS.length);
    expect(links.toSorted()).toEqual(trainers.map(({ id }) => tabHref(id)).toSorted());
    for (const { id } of TRAINERS) {
      expect(parseTab(`#/${id}`)).toBe(id);
      expect(parseTab(`#${id}`)).toBe(id);
      expect(parseTab(`#/${id}?from=bookmark`)).toBe(id);
    }
    expect(parseTab('#/unknown')).toBeNull();
  });

  it('matches the server lists for scores, SRS and analytics', () => {
    expect(trainers.filter((tab) => tab.scored).map((tab) => tab.id)).toEqual(SCORE_TRAINERS);
    expect(trainers.filter((tab) => tab.srs).map((tab) => tab.id).toSorted()).toEqual(SRS_TRAINERS.toSorted());
    expect(APP_TABS.filter((tab) => tab.analytics).map((tab) => tab.id).toSorted())
      .toEqual(ANALYTICS_TRAINER_TYPES.toSorted());
    expect(trainers.filter((tab) => !tab.hasToolbar).map((tab) => tab.id)).toEqual(['pictures']);
    for (const tab of trainers) expect(tab.description.trim()).not.toBe('');
  });
});
