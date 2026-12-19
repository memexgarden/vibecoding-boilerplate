# Hosting

The default host is a long-lived Node process. Hono routes, `compose-app.ts`,
`http-app.ts`, handlers, Logic and Storage are portable. Each host needs its own
entry point and composition root. Operator scripts always use Node.

## What a root must do

1. Pass the host environment to `readLiveConfig` once. Keep host and engine
   settings such as `DATABASE_URL` separate. Build one App per process or
   isolate, then call `initializeLogic`. Building one per request would
   reconstruct the router, Logic, Storage and auth SDK. Hosts without startup
   build on the first request and must omit Logic startup work.
2. Cache only disposable state in Logic. Instances have separate timers and
   caches. Store shared facts in the database.
3. Use host hooks such as `ctx.waitUntil` for work after responses.
   `emitDetached` cannot prevent cancellation. Never rely on `close()`. An
   isolate can end without a shutdown signal.
4. Keep sockets out of isolate module scope. A connection can belong to one
   request. Socket-free clients such as D1 bindings can span requests.

## What is tied to Node

Use host-specific alternatives to `core/server/start.ts` (signals and
`@hono/node-server`) and `core/live/index.ts` (`pg` and `DATABASE_URL`). Keep
the Node root out of the Worker bundle to exclude `pg`. In `core/`, check these
dependencies.

- `live/config.ts` defaults to `process.env`.
- `services/json-logger-service.ts` writes to stdout. Use `console` on Workers
  to avoid a prefix that breaks JSON.
- `handlers/client-address.ts` reads the socket unless you set
  `APP_CLIENT_ADDRESS_HEADER`.
- `database/migration-hashes.ts` needs `node:crypto`.
- `tests/api.ts` uses Node in `startTestBackendServer`. Keep Node tests or
  [add a host](testing.md#a-second-test-host).

Replace `scripts/check-live-start.ts`, which starts `server/start.js`, for other
hosts. The template leaves that script editable. Keep the CI script name
`test:live-start`.

## Settings for Cloudflare Workers

Set `compatibility_flags: ["nodejs_compat"]` for crypto and auth's
`AsyncLocalStorage`. Set `APP_CLIENT_ADDRESS_HEADER=cf-connecting-ip` because a
Worker has no socket address to read. A November 2026 local experiment used
these settings with Wrangler 4.152.0 and `workerd`. No project used the template
with these settings at that time.

Set `advanced.database.validateSchema` to `false`. Better Auth 1.7.14 shares a
schema promise across requests that can end independently. Source review
identified this risk without reproducing it.

Measure sign-in CPU before release. A laptop hash took 68 ms against a 10 ms
Free plan budget in the experiment. Avoid monitoring `/health/ready` on metered
databases. Queries incur charges and prevent sleep.
