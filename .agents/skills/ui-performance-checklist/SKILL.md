---
name: ui-performance-checklist
description: Performance rules and audit for React web frontends - what loads when, lazy loading and preloading, startup ordering, render isolation, layout measurement, media, CSS and client data shape. Use when the user says "ui-performance-checklist" or asks to audit, review or speed up UI performance, and as a self-check before finishing UI work that adds a surface, a list, a lazy part or a startup request.
---

# UI performance checklist

Two modes:

- **Build mode** (adding or changing UI): apply the rules while you write, then
  walk the checklist over your diff before you finish.
- **Audit mode** (the user asks to run it against a UI, a route or the app):
  read-only. Measure, walk the checklist, report findings. Change code only
  when the user asks.

The project's own rules (AGENTS.md, CLAUDE.md, lint) win over this file. Before
you build anything below, look for the project's existing helper (lazy loader,
idle scheduler, resize observer, state hook, image cache) and use it. Ask
before adding a dependency.

## The goal

The first useful content paints as early as possible, nothing that is not
needed for it competes with it, and every later update touches only what
changed. Judge every item by that.

## Checklist

### 1. What loads before the first paint

- [ ] The entry module is small and starts the work in parallel: data
      requests, platform setup, and the first surface's code. Nothing reaches
      the first screen through a chain of imports.
- [ ] Heavy features are not in the static import graph of the first screen:
      editors, math/markdown renderers, charts, date parsers, animation
      libraries, schema validators, error/analytics/support SDKs, realtime
      clients. Check the built chunk graph, not the source imports alone.
- [ ] Routes, overlays, dialogs, drawers, settings tabs and import flows are
      separate chunks.
- [ ] Variants split by device or runtime (desktop popup vs phone sheet, web
      vs extension) so each device downloads only its own.
- [ ] Boot chunks are few and acyclic; no hundreds of tiny files on the
      critical path, no circular chunk edges.
- [ ] Read-only rich text renders with a static renderer; the editor mounts
      only for editing.

### 2. How lazy parts load

- [ ] No `React.lazy` + Suspense on first-paint or tap-opened surfaces: React
      throttles the fallback reveal (about 300 ms) even when the chunk is
      cached. Use a non-suspending loader: one shared promise, a synchronous
      `getLoaded()` so an already-loaded part renders on its first render,
      `.preload()`, the promise reset on failure.
- [ ] Each lazy part has an error boundary or load-error state that reports
      to the error system and offers retry. One failed shared load is
      reported once, not once per waiting component.

### 3. Preloading

- [ ] The first surface's code starts loading during boot, alongside its data
      request (modulepreload links in the HTML shell where possible).
- [ ] Intent preload: hover, focus, hotkey, or opening the parent starts the
      code (and data where cheap) for what the user is about to open.
- [ ] Idle preload after the first paint: wait for a painted frame, then
      download all remaining lazy chunks in parallel at low priority
      (`fetchPriority=low`), then evaluate one module per idle slot. Pause
      while the critical request is streaming and briefly after scrolling.
      Cancel on unmount. Downloads in parallel, evaluation spread out: the
      network costs no main-thread time, evaluation does.
- [ ] Preloads come from the build's chunk graph (a manifest), not hand-kept
      file lists.

### 4. Startup ordering

- [ ] The critical request starts before the app code has finished
      downloading (inline boot script or service worker), and the app adopts
      the in-flight request instead of sending it again.
- [ ] One boot data request instead of many small ones; data only an
      unopened surface needs loads when that surface opens.
- [ ] Everything that is not the first content waits until it has painted:
      session revalidation, secondary lists, tags, counts, pings, SDK init.
- [ ] Optimistic session: a stored session renders the app at once and is
      confirmed in the background. No full-page boot spinner.
- [ ] The first React commit is complete: synchronous local reads, skeleton
      present from the first frame and kept across state changes (no
      remount), first paint already in the right theme.
- [ ] Focus, keyboard shortcuts and other non-visual setup run after the first
      content paints.
- [ ] Repeat visits: app shell and hashed assets served cache-first (service
      worker or long immutable cache headers).

### 5. Render isolation

- [ ] Components subscribe to the fields they read, not to a whole store or
      cache object. An unrelated state change re-renders nothing.
- [ ] Per-item data (tags, counts, selection, readiness) reaches each item
      through its own subscription; one item's update re-renders only that
      item. No parent-level state that all items read.
- [ ] Cache writes keep object identity where data is unchanged (deep merge,
      list entries matched by id); an identical refetch causes zero renders.
- [ ] State lives in the narrowest owner; a toggle in a small part does not
      sit in the big screen's state.
- [ ] React Compiler is on. A project without it is a finding: add it. No
      `useMemo`/`useCallback`/`memo`; verify hot components actually compile
      (a skipped compile is silent, so check coverage in CI), no
      `ref={obj.member}`, no values that are new every render in dependency or
      identity-compared positions.
- [ ] Effects only sync with something outside React; async continuations
      check an abort signal so unmounted work does not loop writes.
- [ ] Large new result sets mount through `useDeferredValue` or a transition
      so urgent UI and CSS transitions keep running.
- [ ] Tooltips, hover controls and menus mount on first hover/focus/open.
- [ ] Long lists are virtualized, and the virtualizer's scroll element is the
      real scroll container (an unbounded wrapper mounts every row).

### 6. Layout and measurement

- [ ] No layout reads in render or measurement paths: no
      `getBoundingClientRect`, `getComputedStyle`, `offsetHeight`,
      `scrollTop`/`clientHeight` reads after a DOM write in the same task.
- [ ] Sizes come from a ResizeObserver entry (`borderBoxSize`, which also
      ignores transforms); one shared observer, not one per component.
- [ ] Item heights for virtual lists are computed from data where possible
      (text-measurement model per item type); measure only items whose height
      is an estimate, once. No offscreen mounting to measure.
- [ ] Space for late-arriving content is reserved (a row for tags, image
      aspect ratio) so it causes no layout shift.

### 7. Media

- [ ] List and card images use a thumbnail size; the full image only in
      fullscreen.
- [ ] `<img decoding="async" loading="lazy">` with width/height or aspect
      ratio for anything below the first rows.
- [ ] Remote images go through the project's image cache/proxy if it has one.

### 8. CSS and fonts

- [ ] CSS ships per chunk (a small foundation sheet plus each chunk's own
      utilities), not one global sheet with every class in the codebase.
      Class names are complete literals so the scanner sees them.
- [ ] Fonts are static `@font-face` CSS, few files, and only fonts the first
      screen renders are preloaded.
- [ ] Animated placeholders pause offscreen and animate transform/opacity
      only.

### 9. Data shape for the client

- [ ] List responses carry only the fields the list renders; full entities
      load on open or copy.
- [ ] Rows stream before their details (tags, references, counts), and the
      details update per row.
- [ ] Large secondary collections (tags, options) are paged or searched on
      demand, not in the boot payload.
- [ ] JSON responses are compressed (zstd/gzip/brotli) at the gateway.

## Measuring

Numbers decide, not impressions. Measure before and after each change.

- Use a production build. A dev server is not representative.
- Critical path: list the files and gzip bytes that must download before the
  first frame (from the build's chunk graph or the network panel).
- Timeline: navigation → critical request start → response → first content
  painted. Record a Chrome trace or a CPU profile of the window between the
  response and the paint, and name what runs there besides the content.
- Request waterfall: list every request before the first content paints;
  each one needs a reason.
- Render counts: wrap `__REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot`,
  count changed fibers per interaction (and `actualDuration`). Compare within
  one page load, under load or cache writes, not idle.
- Long tasks: buffered `long-animation-frame` / `longtask` entries.
- A hidden or background tab throttles animation frames; never time in one.
- Local network conditions distort everything (trains, VPNs). For production
  numbers prefer the project's telemetry or a fixed-location probe, and repeat
  runs: single samples swing by tens of milliseconds.
- Present timing tables with one column per round, newest first.

## Audit procedure

1. Scope: the route, surface or flow the user names; otherwise the main
   entry route. State it.
2. Measure the baseline (section "Measuring"): critical-path bytes, request
   waterfall, first-content timeline, render counts for one or two common
   interactions.
3. Walk the checklist over the code for that scope. Useful searches:
   `React.lazy`, `Suspense`, `useMemo`, `useCallback`, `memo(`,
   `getBoundingClientRect`, `getComputedStyle`, `offsetHeight`,
   `new ResizeObserver`, `useEffect` with fetches, top-level `import` of heavy
   libraries in entry/route files, `<img` without `loading`/`decoding`,
   requests fired at mount on the first screen.
4. Report findings ranked by cost on the first content paint, then on
   interaction:

   | # | Rule | Where (file:line) | Cost (measured, or estimated and marked so) | Fix |
   |---|------|-------------------|---------------------------------------------|-----|

   Separate confirmed findings (measured or read in code) from suspected ones.
   Also list items checked and passing, so the next audit can compare.
5. Do not fix during an audit unless asked. When asked, fix one finding at a
   time and re-measure after each.
