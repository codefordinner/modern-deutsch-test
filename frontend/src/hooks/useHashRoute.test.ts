import { describe, expect, it } from 'vitest';
import { isSettingsRoute, isTelegramMiniAppHash, settingsRouteHref } from './useHashRoute';

describe('settings hash route', () => {
  it('creates a deep link within the profile tab', () => {
    expect(settingsRouteHref()).toBe('#/profile/settings');
    expect(isSettingsRoute(settingsRouteHref())).toBe(true);
  });

  it('does not treat other profile routes as settings', () => {
    expect(isSettingsRoute('#/profile')).toBe(false);
    expect(isSettingsRoute('#/progress/settings')).toBe(false);
  });
});

describe('Telegram Mini App hash', () => {
  it('recognizes init data and leaves the hash available for the SDK', () => {
    expect(isTelegramMiniAppHash('#tgWebAppData=query_id%3Dabc&tgWebAppVersion=8.0')).toBe(true);
    expect(isTelegramMiniAppHash('#/trainers')).toBe(false);
  });
});
