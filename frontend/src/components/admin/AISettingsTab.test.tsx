import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConfirmContext } from '../../hooks/confirmContext';
import { AISettingsTab } from './AISettingsTab';
import { AI_PROFILES } from './aiProfiles';
import type { useAIQueueMonitor } from './useAIQueueMonitor';

const monitor = {
  visible: true, queue: null, bulkJobs: [], activeEntries: { requests: [], jobs: [] }, activeCount: 0,
  failedEntries: { requests: [], jobs: [] }, refreshAfterClear: () => undefined,
} as unknown as ReturnType<typeof useAIQueueMonitor>;

const render = (view: 'settings' | 'logs') => renderToStaticMarkup(
  <ConfirmContext.Provider value={async () => true}>
    <AISettingsTab view={view} monitor={monitor} />
  </ConfirmContext.Provider>,
);

describe('AI administrator screens', () => {
  it('only displays secret settings and profile editors on the settings screen', () => {
    const settings = render('settings');
    const logs = render('logs');
    expect(settings).toContain('id="ai-api-key"');
    expect(settings).toContain('id="ai-rate-limit"');
    expect(settings).not.toContain('ai-log-subtabs');
    expect(logs).not.toContain('id="ai-api-key"');
    expect(logs).not.toContain('id="ai-rate-limit"');
    expect(logs).toContain('ai-log-subtabs');
    for (const profile of AI_PROFILES) {
      expect(settings).toContain(profile.title);
      expect(logs).not.toContain(profile.title);
    }
  });
});
