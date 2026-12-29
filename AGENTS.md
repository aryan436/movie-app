# Instructions for the coding agent

## Stack
- Client: React, TypeScript (strict), Vite, plain CSS modules
- Server: Node.js (current LTS), TypeScript, Express, Socket.IO
- Validation: Zod on every message the server receives
- Tests: Vitest (unit), Playwright (two-browser end to end)
- npm workspaces: `client/`, `server/`, `shared/`

## Rules
- Event names and payload types live in `shared/` only.
- The server owns the playback state. Clients send requests and apply what the server returns.
- Never upload, proxy or store video data.
- No database and no accounts. Rooms live in memory.
- Keep sync math in pure functions with unit tests.
- Do not add dependencies without saying why.

## Commands to provide
- `npm run dev` starts client and server
- `npm run build`
- `npm test`
- `npm run test:e2e`
- `npm run lint`

## Before calling a phase done
Run lint, type check and tests. Report failures honestly.
