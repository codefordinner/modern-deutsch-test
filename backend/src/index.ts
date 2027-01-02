import { serverOptions } from './config';
import { createApp } from './app';
import { tuneSqlite } from './db';
import { backfillPartOfSpeech } from './services/backfillPartOfSpeech';
import { backfillNormalizedKeys } from './services/backfillNormalizedKeys';
import { resumeAudioRegeneration } from './services/audio';
import { recoverAIBulkJobs } from './services/aiBulkJobs';
import { startTelegramAuthCleanup } from './services/telegramAuthCleanup';
import { backfillProgressCounters } from './services/learnerProgress';
import { readStored as readAIStoredSettings } from './services/aiSettings';
import { resumeListeningGenerations } from './services/listeningGeneration';

const { port, host, trustProxy } = serverOptions('backend');
const app = createApp(trustProxy);

app.listen({ port, host }, () => {
  console.log(`Server running on port ${port}`);
  // WAL + busy_timeout first, then the startup data fixes and the audio job.
  tuneSqlite()
    .catch((error) => console.error('[db] sqlite tuning failed:', error))
    .then(() => {
      readAIStoredSettings().catch((error) => console.error('[ai] settings initialization failed:', error));
      backfillPartOfSpeech().catch((error) => console.error('[partOfSpeech] backfill failed:', error));
      backfillNormalizedKeys().catch((error) => console.error('[normalizedKeys] backfill failed:', error));
      resumeAudioRegeneration().catch((error) => console.error('[audio] regeneration resume failed:', error));
      recoverAIBulkJobs().catch((error) => console.error('[ai] bulk job recovery failed:', error));
      resumeListeningGenerations();
      backfillProgressCounters().catch((error) => console.error('[progress] counter backfill failed:', error));
      startTelegramAuthCleanup();
    });
});
