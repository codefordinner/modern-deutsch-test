import { execFileSync } from 'node:child_process';
import { config } from '../config';

// Validate the full server environment before allowing Prisma to modify the database.
execFileSync(process.execPath, [require.resolve('prisma'), 'db', 'push', '--accept-data-loss', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: config.databaseUrl },
});
