import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_UI_SETTINGS, getUISettings, subscribeUISettings } from './uiSettings';

describe('subscribeUISettings', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('updates from matching localStorage events in other tabs', () => {
    const listeners = new Map<string, EventListener>();
    const addEventListener = vi.fn((type: string, listener: EventListener) => listeners.set(type, listener));
    const removeEventListener = vi.fn();
    vi.stubGlobal('window', { addEventListener, removeEventListener });
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => JSON.stringify({ ...DEFAULT_UI_SETTINGS, showUmlautBar: true })),
    });
    const onChange = vi.fn();
    const unsubscribe = subscribeUISettings(onChange);

    listeners.get('storage')?.({ key: 'app_ui_settings' } as StorageEvent);

    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_UI_SETTINGS, showUmlautBar: true });
    unsubscribe();
    expect(removeEventListener).toHaveBeenCalledTimes(2);
  });

  it('ignores changes to unrelated storage keys', () => {
    const listeners = new Map<string, EventListener>();
    vi.stubGlobal('window', {
      addEventListener: (type: string, listener: EventListener) => listeners.set(type, listener),
      removeEventListener: vi.fn(),
    });
    const onChange = vi.fn();
    subscribeUISettings(onChange);

    listeners.get('storage')?.({ key: 'theme' } as StorageEvent);

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('getUISettings', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ignores the removed SRS promotion preference in saved settings', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => JSON.stringify({
        ...DEFAULT_UI_SETTINGS,
        useAdminSrsPromotionThreshold: true,
      })),
    });

    expect(getUISettings()).toEqual(DEFAULT_UI_SETTINGS);
  });
});
