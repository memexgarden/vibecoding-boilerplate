// @reads .
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

/** The text of a document without code, which can show a link as an example. */
const withoutCode = (text: string) =>
  text.replace(/^```[\s\S]*?^```$/gm, "").replace(/`[^`\n]*`/g, "");

/** The anchors of a document, in the way that GitHub makes them. */
const anchorsOf = (text: string) =>
  [...text.replace(/^```[\s\S]*?^```$/gm, "").matchAll(/^#+ +(.+)$/gm)].map(
    ([, heading = ""]) =>
      heading
        .toLowerCase()
        .replace(/[^\p{L}\p{N} _-]/gu, "")
        .replaceAll(" ", "-"),
  );

const documents = execFileSync("git", ["ls-files", "*.md"], {
  cwd: repoRoot,
  encoding: "utf8",
})
  .split("\n")
  .filter(Boolean);

// Scripts that a document shows as an example of a script that a project
// adds. The template does not have them.
const EXAMPLE_SCRIPTS: Record<string, string[]> = {
  "docs/agents/evals.md": ["eval:title"],
};

test("each relative link in a document names a file and a heading that exist", () => {
  assert.ok(documents.includes("docs/agents/README.md"));

  const broken: string[] = [];
  for (const document of documents) {
    const file = path.join(repoRoot, document);
    const text = readFileSync(file, "utf8");
    for (const [, link = ""] of withoutCode(text).matchAll(
      /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g,
    )) {
      if (/^[a-z]+:/.test(link)) {
        continue;
      }
      const [target, anchor] = link.split("#");
      const targetFile = target
        ? path.resolve(path.dirname(file), target)
        : file;
      if (!existsSync(targetFile)) {
        broken.push(`${document}: ${link}`);
      } else if (
        anchor &&
        targetFile.endsWith(".md") &&
        !anchorsOf(readFileSync(targetFile, "utf8")).includes(anchor)
      ) {
        broken.push(`${document}: ${link}`);
      }
    }
  }

  assert.deepEqual(broken, []);
});

// Code blocks are not left out, because most commands are in them. A name
// that a placeholder follows, such as `eval:<name>`, is not a script name.
test("each script that a document runs with `pnpm run` is in package.json", () => {
  const { scripts } = JSON.parse(
    readFileSync(path.join(repoRoot, "package.json"), "utf8"),
  ) as { scripts: Record<string, string> };

  const missing: string[] = [];
  for (const document of documents) {
    const text = readFileSync(path.join(repoRoot, document), "utf8");
    for (const [, name = ""] of text.matchAll(
      /\bpnpm run ([a-z][\w:-]*(?:\.[\w:-]+)*)(?![\w:<-]|\.\w)/g,
    )) {
      if (!(name in scripts) && !EXAMPLE_SCRIPTS[document]?.includes(name)) {
        missing.push(`${document}: pnpm run ${name}`);
      }
    }
  }

  assert.deepEqual([...new Set(missing)], []);
});
