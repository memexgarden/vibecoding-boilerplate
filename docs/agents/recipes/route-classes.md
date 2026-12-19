# Route classes

Routes under `/api` use session, public or capability access. Use this recipe
when a project needs its first route without a session.

`/api` defaults to a session. Missing sessions get `UNAUTHENTICATED`. Hono
middleware mounted at `/` applies to later routes. In `createApiHttpApp`, mount
exceptions before `createBusinessHttpApp`. List each method and path in
`PUBLIC_ROUTES`. `backend-http.test.ts` checks every route without a session and
rejects missing or stale entries.

## Add a public route

Any caller can reach it. The route decides when to refuse access. Verify senders
in the handler or Logic. Check webhook signatures before parsing JSON.
Rate-limit slow or paid work.

## Add a capability route

Use a separate sub-app gate with `.use("*", …)` or the shared gate below. Even
short-lived links must meet these rules.

- Generate at least 128 random bits. Store only the hash.
- Send tokens in `Authorization`. Transfer share-link fragments (`#`) to that
  header. Keep tokens out of query strings because logs and proxies can store
  them.
- Ignore cookies when the header exists. Never fall back to a session.
- Read the record every request for immediate revocation. Return `NOT_FOUND` for
  invalid, expired or revoked tokens. Never return 401 for these refusals. The
  API client ends the session on `UNAUTHENTICATED`. Return `UNAVAILABLE` on
  [read failure](../code-architecture.md#access-decisions).
- Set `Cache-Control: no-store` on every response.

## One route for a session and a token

One gate sets an actor for Logic to authorize. Omit it on session-only routes.

```ts
type Actor =
  | { kind: "user"; user: AuthUser }
  | { kind: "capability"; scope: string; role: "viewer" | "editor" };
```

A project with many such routes can put class middleware first, such as
`sessionRoute({ maxBodyBytes })`. Check access before applying body limits to
avoid reading unauthorized bodies. List each route with its class in the route
test.

## A public page in the frontend

`AuthGlobalPlugin` checks sessions even on public pages. To skip that request,
compose public pages outside `GlobalLogicProvider` and `ErrorTrackingProvider`.
Keep both above session routes in `main.tsx`.
