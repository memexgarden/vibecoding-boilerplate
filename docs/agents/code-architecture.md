# Code architecture

## Class roles

Use classes for these roles. Match filenames to classes (`FooLogic` in
`foo-logic.ts`, `FooPlugin` in `foo-plugin.ts`). Components and utilities need
no classes. Use `foo-storage.ts` for `FooStorage` and `<name>-service.ts` for
each Service implementation. Expose interfaces for replaceable implementations.

- A Service wraps a stateful or I/O capability. Depend on its capability
  interface (`AuthServiceInterface`). Keep vendor details and types in named
  implementations such as `BetterAuthService` or `FakeAuthService`. Pure
  packages need no wrapper.
- One Storage class per feature handles queries and mapping for all its data
  stores, including database RPCs, objects, browser storage, caches, cookies,
  secure storage and local data files.
- Logic owns business rules and application state. UI Logic owns all
  non-presentational behavior, even when stateless. Backend Logic handles server
  rules.
- A LogicPlugin extends Logic for reusable state and behavior in either layer.
  Each Logic's `plugins` factory creates private instances. Plugins cannot own
  or depend on plugins or Logic. Only
  [global plugins](ui-logic.md#global-ui-state) share instances through
  `GlobalLogic`.

Services and Storage may keep injected clients and technical handles for their
boundary. Keep product state and rules in Logic or its plugins.

### Core Services

Reserve Core Services for capabilities that multiple layers need and whose
implementations cannot affect product decisions, such as logging and frontend
capture. Logic, Services and Storage can use their interfaces. Handlers and
middleware can use only the Core Services in `core`, which depend on no classes,
even each other.

Put Core Services in `core` (in `common` if shared) and list them in each
workspace's `CoreServices` in `core/types.ts`. Composition roots construct and
combine them first. Inject them through `deps.services` in Logic and directly in `deps` in
Services and Storage.

A project can also keep a Core Service in a feature of its own, such as object
storage. List the feature under
[`coreServiceFeatures`](sync.md#lint-rules-of-a-project). This Service can use
the Core Services in `core`, but no Core Service of another feature.

## File organization

### Main subdirectories inside a feature directory

Group code by product or infrastructure feature under `src/features/<feature>/`.

- Use `services/`, `storage/`, `handlers/` and `scripts/` for Services, Storage,
  backend transport and command entry points.
- Keep backend Logic in `logic/`, UI components and UI Logic in `ui/`, and
  plugins with their consumers. Only frontend `core/logic/` and `common`
  `core/logic/` hold shared hooks and helpers. Reserve frontend `screens/`
  for `*.screens.ts`.
- Put separate threads in `workers/`. A Service starts the worker and exchanges
  messages. Tests fake that Service. Keep the worker module separate from the
  Service class.
- Use `utils/` for shared pure functions, including behavior shared across
  layers. Use `core/utils/` across features and `common` across workspaces.

### Layout of `src/`

Only frontend `src/main.tsx` lives outside features. Use this layout in
`features/core/`.

- `types.ts` defines App and its collections. Only `live/`, `tests/` and backend
  `compose-app.ts` construct instances across features.
- `logic/` holds shared props and helpers. `services/` holds Core Services.
- Backend infrastructure includes `server/` (HTTP app, startup and contract),
  `database/`, `storage/`, `errors/` and `handlers/`.
- Frontend `ui/` holds routes, App provider, error boundary and global styles.
  The typed client and events live in `features/api/`.

Register reusable product code as a
[shared feature](setup.md#lint-rules-of-a-project). Any feature can import it.
It imports only `core` and `api`.

Put [tests](testing.md) beside code as `<file>.test.ts` when useful. No paired
test is required for each file. Keep cross-feature tests and shared fixtures in
`features/core/tests/`.

Name a file that only tests use `test-<name>.ts`, or put it in a `test-fixtures/`
folder. The architecture rules treat it as test code, so it can construct
Services or import another feature. Product code must not import it
(`architecture/feature-boundaries`). The other lint rules, the size limit and
coverage still treat it as product code.

### `common` workspace

Use the same layout. Declare each shared import path in `common/package.json`.
Follow [workspace and export rules](../../AGENTS.md). Another workspace imports
`common` only by the package name and a path listed in `exports`, never by a
wildcard, a relative path or an alias into its `src/`. No workspace imports the
implementation of another runtime. A feature has one owner in every workspace,
so a feature may import its own exported code from `common`. Other features
still import only its `types.ts`.

## Logic and event infrastructure

Under `@app/common/features/core/`, use public paths `logic/logic`,
`logic/logic-plugin`, `logic/use-logic-state`, `events/event-emitter` and
`services/types` (logger). `useLogicState` needs only React, so every React
runtime shares it. Keep hooks that need the DOM or a native platform in that
runtime's workspace.

Logic and plugins expose separate stable `state` snapshots. Call methods to
change them. Protected `setState()` merges and compares top-level fields, then
notifies `subscribe()` listeners. Never mutate snapshots. Nest only collections
and values replaced as a whole.

Use [executeTask](optimistic-ui.md#task-state) for UI actions,
[keyed saves](keyed-saves.md) for individual items and `CachedLoad` for shared
reads. Supply Effect factories. Keep runners out of components, backend Logic,
Storage and Services.

`emit` awaits all listeners and rejects with `AggregateError` on any failure.
Await it for results. `emitDetached` returns immediately and discards failures.

Never await the same instance's `cleanup()` in `onInitialize()`. Each would wait
for the other. External cleanup waits for initialization to stop. `initialize()`
then rejects with `InitializationCancelledError`. Cleanup aborts `signal` and
disables `setState()` until restart supplies a new signal. Capture it before
awaiting and pass it to cancellable work. Add no closed flags. Submitted keyed
saves survive page cleanup and omit this signal.

## Effect for async work

Use [Effect](effect.md) for new application-owned async work in all layers and
background jobs. Convert an existing Promise operation when changing its
requests, results, storage, errors, retries or cancellation. Wrap Promise
dependencies lazily at the call site. Leave unrelated methods, synchronous work,
contracts, injection, ownership, tests and tooling intact.

Formatting, comments, type-only changes and mechanical renames do not require
conversion. Only for existing work, if conversion requires a separate risky
change, explain the blocker and link a follow-up issue in the pull request. Run
`pnpm run check:effect`.

## Dependency flow

### Main application dependency paths

Components call UI Logic. Never call Storage directly from components. Backend
handlers call backend Logic. Logic and its plugins use the Services and Storage
allowed in their layer and pure utilities from the same feature or shared
infrastructure. UI Logic also calls the typed API. Services and Storage can use
pure utilities but depend on no other application classes except
[Core Services](#core-services). Combine capabilities in one Service only for a
single integration. Otherwise coordinate them in Logic.

A feature uses its own Storage and never takes a whole Storage collection or
another feature's Storage class. A project can also allow
[Storage contracts](sync.md#lint-rules-of-a-project).

Across features import only public interfaces and types from `types.ts`. Runtime
imports are allowed for `core`, frontend `api`, registered shared features and
composition roots that assemble features.

Avoid direct Logic dependencies except owned plugins, typed events and global
readers. Inject readers through `deps` and import only their public types. Use
typed notifications or request/response events for coordination. For several
features, give a coordinating feature their public event interfaces through
setup or the composition root.

A concrete Logic class may extend an abstract Logic class of its own feature.
Import only that class from the base file. Never extend a concrete Logic class.

The component that creates UI Logic injects listen-only channels via `deps`.

- The root exposes app channels such as `apiChangeEvents`.
- Global readers expose events via `useGlobalReader("auth").events`.
- For another component's Logic, read its provider and pass its `events`.

Publish event types in the sender's `types.ts`. Subscribe in `onInitialize()`
with `listen()`. Use `registerCleanup()` for other subscriptions.

## Where code belongs

Components render. Even hover and open state belong in `useLogic`. Only
`KeepAliveOutlet` stores rendered routes. Outside tests,
`stack/no-component-state` bans state hooks and default, namespace, dynamic and
`require` React imports that can hide them.

Derive request and response types for App's `api` from the backend route
contract. Keep this client outside the Service collection. Keep vendor SDKs
behind backend Services and application routes, even for locally hosted
endpoints. Use frontend Services for browser-only capabilities. UI Logic owns
sessions and forms and can observe access loss through transport events.

Services handle third-party HTTP, sockets, notifications and platform
capabilities. Storage handles direct data access, including persisted files. Use
a Service for file access that exposes a platform capability. Only an embedded
framework's own tables may use its native adapter. Configure it during setup
behind the Service. Local integration tests may run that framework with an
isolated database.

## Application setup

Live and test roots expose the same typed `storage`, `services` and backend
`logic` or frontend `api`. Create these once per app. Inject dependencies and
explicit initial state. Tests must avoid loading live integration modules except
the embedded framework above. Fake Services only when necessary. Reuse each
Storage implementation with an injected database client or browser handle from
`main.tsx` (in memory in tests). Never access browser globals in Storage.

Only the live root reads the environment, once through typed parsers in
`live/config.ts` before Services exist. Features may export schemas. Pass plain
values to constructors. Tests pass values directly without reading the
environment.

Backend Logic constructors accept shared props. Extend them as needed. Select
Storage and Services by key. Pass props to the base as `deps`, read only
`this.deps` and avoid duplicate fields. Shared instances hold only process-wide
state. Pass request data and verified identity as method arguments. Inject
Services and Storage only through constructors.

Separate startup from routes. Initialize server Logic before serving requests.
Release Logic before dependencies and continue cleanup after failures. See
[hosting](hosting.md) and
[frontend ownership and error boundaries](ui-logic.md#error-boundaries).

When repeated requests update the same state, keep one `LatestRequest` per
request kind. Pass the signal from `start()`, which cancels its predecessor.
Ignore aborted results. Call `cancel()` when results become obsolete. Use
`encodeApiParam` for path values because the client substitutes them verbatim.
Check responses with `requireApiSuccess`.

## Backend handlers

Register handlers on the main HTTP app. Chain router calls to preserve endpoint
types. Validate and normalize input with `validator()`, authenticate as
required, call Logic selected with `Pick`, then map the result. The validator
supplies the shared error body. Never inject Storage. Besides Core Services in
`core`, only `requireSession` and `requireTrustedOrigin` may call the auth
Service for session and origin checks. Logic decides admission. See
`.oxlintrc.json`.

Add field messages for new rule kinds in `userMessage` in
`core/handlers/validation-messages.ts`. Otherwise users see "This value is not
valid". Override in a schema only for clarity, e.g.
`z.string().min(1, "Enter a title")`.

Use `runHandlerEffect(work, context.req.raw)` in handlers and middleware.
Disconnects interrupt GET, HEAD and OPTIONS. Submitted writes continue.
`stack/no-effect-runner` prohibits direct execution in handlers and backend
Logic. Tests can route the same client through in-memory Request and Response
objects. Keep validation, delegation and error mapping.

## Errors

Throw `AppError` or return `Effect.fail(appError)` for expected failures. Only
HTTP maps codes to statuses and JSON. Extend `AppErrorCode` and
`appErrorStatuses` in project code. `ApiErrorResponses` updates automatically.

- Use `CONFLICT` for incompatible record state and `INVALID_REQUEST` with
  `issues` for correctable fields.
- Use `NOT_FOUND` for missing records and `ROUTE_NOT_FOUND` for unknown paths.
- Set `retryAfterSeconds` for timed refusals to send `Retry-After`.

HTTP logs other errors as defects with the request ID. Return `INTERNAL` without
details. Include `X-Request-Id` in responses. Live logs retain only UUIDs.

## Access decisions

Return `UNAUTHENTICATED`, `FORBIDDEN` or `NOT_FOUND` only on conclusive data. If
a query, provider or limit prevents access checks, throw `UNAVAILABLE`. Never
substitute empty results, `null` or `false`. See `requireSession`.

End access only on explicit backend codes. Proxies can produce any status.
Otherwise retain sessions, pages, sockets and local data. See `AuthGlobalPlugin`
and `isSessionRejected`.

## Logging

Use the logger Core Service. Only the console logger and CLI scripts may call
`console`. Use constant messages with fields, e.g.
`logger.warn("Readiness check failed", { error })`.

Exclude credentials, secrets, bodies and query strings. Live logs also omit raw
errors and stacks. Keep expected failures that the caller receives as `AppError`
out of diagnostic logs. The request log already records their status.

Use `error` for defects or required intervention, `warn` for handled problems,
`info` for normal events and `debug` for development details.
