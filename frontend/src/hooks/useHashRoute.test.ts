import { describe, expect, it } from 'vitest';
import { isSettingsRoute, settingsRouteHref } from './useHashRoute';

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
