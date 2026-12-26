---
name: BlitzDeutsch database
description: Safely inspect and update the hosted BlitzDeutsch SQLite database at blitzdeutsch.de through the configured SSH server
---

# BlitzDeutsch production database access

Use this skill when the user asks to inspect, add, edit, import, or remove BlitzDeutsch production data.

## Confirmed environment

- Public app: `https://blitzdeutsch.de/` (Cloudflare-proxied).
- Authorized SSH alias: `my-local-server` (configured key; do not print or copy key material).
- The SSH host was reachable and had the Podman container `app-backend` using image `ghcr.io/codefordinner/my-trainer-app-backend:latest`.
- Backend working directory in the container: `/app/backend`; mounted Prisma data directory: `/app/prisma/data`.
- The existing app API already has admin CRUD, but it requires a Telegram admin cookie. The internal word-import endpoint requires an environment token and is not the route for this skill.

These facts can go stale. Before every production operation, make a read-only check that the SSH alias still works and that `app-backend` exists. Confirm the public host still responds. Never assume that DNS alone proves which machine hosts the app.

## Access and confidentiality

- Use SSH alias `my-local-server` only. Do not ask the user for or create an API token, password, cookie, or `.env` edit.
- Never print environment variables, secret files, container inspect environment, database credentials, or session tokens.
- Do not connect directly to the public domain to attempt writes or bypass Telegram authentication.
- Do not expose learner data, Telegram IDs, analytics IP/User-Agent, or personal progress in output unless the user specifically asks for that data and it is necessary.
- Do not inspect or modify `TelegramUser`, `UserSession`, `TelegramChallenge`, learner progress, AI secrets, or other personal/security data for ordinary dictionary requests.

## Workflow

1. Read the current project `AGENTS.md`, `ARCHITECTURE.md`, relevant Prisma schema, and the relevant route/service before each new kind of mutation. Treat the repository as the source of validation and invariants.
2. Verify access read-only:

   ```sh
   ssh -o BatchMode=yes -o ConnectTimeout=10 my-local-server 'podman ps --filter name=app-backend --format "{{.Names}} {{.Image}}"'
   ```

   If the expected container is missing, stop and report the blocker. Do not guess another host, unit, container, or database path.
3. Use Prisma from inside the existing `app-backend` container. Never read or echo `DATABASE_URL`; never copy the SQLite file out of the server. Prefer a narrowly scoped script passed to `node` in the container over shelling out to SQL. Use explicit `select` fields and bounded result counts.
4. For reads, report a concise summary and identifiers needed to act. Check duplicates and relationships before writes.
5. For writes, use only the entities and fields the user requested. Follow project rules:
   - Do not guess German forms; missing/uncertain forms remain unset.
   - Normalize `hilfsverb` to `haben` or `sein`.
   - Use `duplicateKey()` semantics when checking duplicate words.
   - Preserve category relations and built-in-category rules from the current routes/services.
   - Prefer the existing import/normalization services where applicable; direct Prisma writes must reproduce their required validation and normalization.
6. Wrap related multi-row changes in a Prisma transaction where possible. Afterward, re-read only the affected rows and report what changed.
7. Ask for explicit confirmation before deleting data, bulk-changing many rows, changing user/account/security records, changing schema, or doing anything that could be difficult to reverse. Before destructive or broad changes, identify and verify a usable database backup; do not assume one exists.
8. Never run `prisma db push`, migrations, container restarts, image updates, or deployment commands as part of routine data edits.
9. Keep production commands minimal and auditable. Avoid shell tracing, generated dumps, broad `find`, unbounded selects, and writing temporary files on the server. Do not include secrets or personal data in command output.

## Output to the user

State whether the operation was read-only or changed data. For writes, summarize counts and affected names/IDs, mention any skipped invalid/duplicate rows, and confirm the post-write check. Never claim success if the SSH command or verification failed.
