/* global window, document, ResizeObserver, MutationObserver, requestAnimationFrame */
// Installed before React loads, only inside the probe's disposable browser.
// Playwright serializes this function without module scope. React requires the exact hook name.
/* eslint-disable unicorn/consistent-function-scoping, no-underscore-dangle */
export function installProbe({ row, target, scroll }) {
  let stats;
  let measured;
  let previousFrame;
  let frame = 0;
  let commitFrame = -1;
  let renderer = 0;
  const seenRows = new Set();
  const observedElements = new WeakSet();
  const reset = () => {
    stats = {
      commits: 0,
      renderFrames: 0,
      mounts: 0,
      updates: 0,
      unmounts: 0,
      rowMeasurements: 0,
      rowRemounts: 0,
      frames: 0,
      longFrames: 0,
      worstFrameMs: 0,
    };
    measured = new Set();
    previousFrame = undefined;
    commitFrame = -1;
  };
  reset();
  const tick = (time) => {
    frame++;
    stats.frames++;
    if (previousFrame != null) {
      const delta = time - previousFrame;
      stats.worstFrameMs = Math.max(stats.worstFrameMs, delta);
      if (delta > 50) {
        stats.longFrames++;
      }
    }
    previousFrame = time;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // Count performed work on composite fibers, excluding host DOM nodes
  // and subtrees React reused without rendering.
  const component = (fiber) => [0, 1, 11, 14, 15].includes(fiber.tag);
  function visit(fiber) {
    if (component(fiber) && fiber.flags & 1) {
      if (fiber.alternate) {
        stats.updates++;
      } else {
        stats.mounts++;
      }
    }
    if (fiber.child === fiber.alternate?.child) {
      return;
    }
    for (let child = fiber.child; child; child = child.sibling) {
      visit(child);
    }
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    inject: () => ++renderer,
    onCommitFiberRoot(_, root) {
      stats.commits++;
      if (frame !== commitFrame) {
        stats.renderFrames++;
      }
      commitFrame = frame;
      visit(root.current);
    },
    onCommitFiberUnmount(_, fiber) {
      if (component(fiber)) {
        stats.unmounts++;
      }
    },
    onPostCommitFiberRoot() {},
  };
  const NativeObserver = ResizeObserver;
  window.ResizeObserver = class extends NativeObserver {
    constructor(callback) {
      super((entries, observer) => {
        for (const { target: element } of entries) {
          if (element.matches(row)) {
            stats.rowMeasurements++;
            measured.add(element);
          }
        }
        callback(entries, observer);
      });
    }
  };
  const afterPaint = () =>
    new Promise((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(performance.now())),
      ),
    );
  // A row returning after virtualization is a remount. A second render
  // of the same DOM node is not.
  const mounts = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) {
          continue;
        }
        for (const element of node.matches(row)
          ? [node]
          : node.querySelectorAll(row)) {
          if (observedElements.has(element)) {
            continue;
          }
          observedElements.add(element);
          const index = element.getAttribute("aria-label");
          if (seenRows.has(index)) {
            stats.rowRemounts++;
          }
          seenRows.add(index);
        }
      }
    }
  });
  mounts.observe(document, { subtree: true, childList: true });
  const firstResults = new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector(target)) {
        return;
      }
      observer.disconnect();
      resolve(afterPaint());
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  const rows = () => [...document.querySelectorAll(row)];
  const scroller = () => document.querySelector(scroll);
  function layout() {
    const boxes = rows().map((element) => element.getBoundingClientRect());
    const index = rows().indexOf(document.querySelector(target));
    if (index < 0 || index + 1 >= boxes.length) {
      throw new Error("missing-following-row");
    }
    const gaps = boxes.slice(1).map((box, i) => box.top - boxes[i].bottom);
    if (gaps.some((gap) => gap < -1)) {
      throw new Error("overlapping-rows");
    }
    return { index, height: boxes[index].height, gaps };
  }
  window.renderProbe = {
    reset,
    firstResults,
    afterPaint,
    layout,
    scroller,
    read() {
      if (document.hidden) {
        throw new Error("hidden-page");
      }
      return {
        ...stats,
        measuredRows: measured.size,
        mountedRows: rows().length,
      };
    },
  };
}
