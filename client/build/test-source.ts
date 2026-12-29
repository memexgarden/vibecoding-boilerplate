import { parseSync, Visitor } from "vite";

const fixedDelay =
  /^await\s+(?:(?:[\w$.]+\.)?(?:waitForTimeout|sleep|delay|setTimeout)\s*\(\s*|new\s+Promise(?:<void>)?\s*\(\s*\(?\s*\w+\s*\)?\s*=>\s*\{?\s*setTimeout\s*\(\s*\w+\s*,\s*)(\d[\d_]*)\s*\)/;

export function inspectTestSource(
  file: string,
  source: string,
  checkWaits: boolean,
) {
  const parsed = parseSync(file, source);
  const imports = new Set<string>();
  const waits: number[] = [];
  for (const item of parsed.module.staticImports) {
    if (!item.entries.length || item.entries.some((entry) => !entry.isType)) {
      imports.add(item.moduleRequest.value);
    }
  }
  for (const item of parsed.module.staticExports) {
    for (const entry of item.entries) {
      if (!entry.isType && entry.moduleRequest) {
        imports.add(entry.moduleRequest.value);
      }
    }
  }
  // The parser builds the full JS tree lazily. Most helpers only need the import table.
  if (
    parsed.module.dynamicImports.length ||
    source.includes("require") ||
    (checkWaits && /waitForTimeout|sleep|delay|setTimeout/.test(source))
  ) {
    function addLiteral(arg: {
      type: string;
      value?: unknown;
      quasis?: readonly { value: { cooked: string | null } }[];
      expressions?: readonly unknown[];
    }) {
      if (arg.type === "Literal" && typeof arg.value === "string") {
        imports.add(arg.value);
      }
      if (
        arg.type === "TemplateLiteral" &&
        arg.expressions?.length === 0 &&
        arg.quasis?.[0]?.value.cooked
      ) {
        imports.add(arg.quasis[0].value.cooked);
      }
    }
    new Visitor({
      ImportExpression(node) {
        addLiteral(node.source);
      },
      CallExpression(node) {
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "require" &&
          node.arguments[0]
        ) {
          addLiteral(node.arguments[0]);
        }
      },
      AwaitExpression(node) {
        if (!checkWaits) {
          return;
        }
        const match = fixedDelay.exec(source.slice(node.start, node.end));
        if (!match || !Number(match[1]!.replaceAll("_", ""))) {
          return;
        }
        const lines = source.slice(0, node.start).split("\n");
        if (!/^\s*\/\/ test-clock: \S/.test(lines.at(-2) ?? "")) {
          waits.push(lines.length);
        }
      },
    }).visit(parsed.program);
  }
  return { imports, waits };
}
