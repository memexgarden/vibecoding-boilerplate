import { phases, session } from "./session.mjs";

export const widths = [1280, 390];
export const repeats = 5;

// Starts the browser that a run would use, because only it knows its version.
export async function browserVersion(project) {
  const chromium = await project.chromium();
  const browser = await chromium.launch({ headless: true });
  try {
    return browser.version();
  } finally {
    await browser.close();
  }
}

export async function measure(project, emit) {
  const app = await project.start();
  let browser;
  try {
    const chromium = await project.chromium();
    browser = await chromium.launch({ headless: true });
    for (let repeat = 1; repeat <= repeats; repeat++) {
      for (const width of widths) {
        const { target, samples } = await session({
          browser,
          origin: app.origin,
          width,
          project,
        });
        for (const phase of phases) {
          emit({ width, repeat, target, phase, metrics: samples[phase] });
        }
      }
    }
    return browser.version();
  } finally {
    try {
      await browser?.close();
    } finally {
      await app.stop();
    }
  }
}
