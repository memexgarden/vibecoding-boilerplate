import { readFileSync } from "node:fs";

/** The text lines below a level two heading, without comments and fenced code. */
export function sectionLines(body: string | null, heading: string): string[] {
  const lines = (body ?? "")
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .split(/\r?\n/);
  const section: string[] = [];
  let inSection = false;
  let fence = "";
  for (const line of lines) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && marker === line.trim()) {
        fence = "";
      }
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    if (inSection) {
      if (/^ {0,3}#{1,6}(?:\s|$)/.test(line)) {
        break;
      }
      if (line.trim()) {
        section.push(line.trim());
      }
    } else if (
      /^ {0,3}##[ \t]+(.*?)\s*$/.exec(line)?.[1]?.toLowerCase() ===
      heading.toLowerCase()
    ) {
      inSection = true;
    }
  }
  return section;
}

export const pullRequestIntent = (body: string | null): string =>
  sectionLines(body, "Intent").join(" ");

if (import.meta.main) {
  const file = process.env.GITHUB_EVENT_PATH;
  if (!file) {
    throw new Error("GitHub did not supply the event file.");
  }
  const event = JSON.parse(readFileSync(file, "utf8"));
  if (!pullRequestIntent(event.pull_request.body)) {
    console.error(
      'Add a "## Intent" heading to the pull request description. Below it, describe the requested outcome in plain text.',
    );
    process.exitCode = 1;
  }
}
