#!/bin/sh
set -e

echo "[entrypoint] Applying database schema (prisma db push)..."
node dist/scripts/applySchema.js --skip-generate

echo "[entrypoint] Starting server..."
exec node dist/index.js
