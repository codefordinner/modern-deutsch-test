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

const PORT = process.env.PORT || 3001;

// Backend behind nginx and Cloudflare Tunnel: trust both proxy hops. Override
// TRUST_PROXY when the deployment has a different topology.
const trustProxy = Number(process.env.TRUST_PROXY ?? 2);

const app = createApp();
if (trustProxy > 0) app.set('trust proxy', trustProxy);

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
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
