import { parseSync, Visitor } from "vite";

const fixedDelay =
  /^await\s+(?:(?:(?:[\w$.]+\.)?(?:waitForTimeout|sleep|delay)|setTimeout)\s*\(\s*|new\s+Promise(?:<void>)?\s*\(\s*\(?\s*\w+\s*\)?\s*=>\s*\{?\s*setTimeout\s*\(\s*\w+\s*,\s*)(\d[\d_]*)\s*\)/;

export function inspectTestSource(
  file: string,
  source: string,
  checkWaits: boolean,
) {
  const parsed = parseSync(file, source);
  const imports = new Set<string>();
  const waits: number[] = [];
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
    ImportDeclaration(node) {
      if (
        node.importKind !== "type" &&
        (!node.specifiers.length ||
          node.specifiers.some(
            (spec) =>
              spec.type !== "ImportSpecifier" || spec.importKind !== "type",
          ))
      ) {
        imports.add(node.source.value);
      }
    },
    ExportNamedDeclaration(node) {
      if (
        node.source &&
        node.exportKind !== "type" &&
        (!node.specifiers.length ||
          node.specifiers.some((spec) => spec.exportKind !== "type"))
      ) {
        imports.add(node.source.value);
      }
    },
    ExportAllDeclaration(node) {
      if (node.exportKind !== "type") {
        imports.add(node.source.value);
      }
    },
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
  return { imports, waits };
}
