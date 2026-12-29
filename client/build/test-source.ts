import { parseSync, Visitor } from "vite";

const timerPromise =
  /^new\s+Promise(?:<void>)?\s*\(\s*\(?\s*\w+\s*\)?\s*=>\s*\{?\s*setTimeout\s*\(\s*\w+\s*,\s*(\d[\d_]*)\s*\)/;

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
  const timers = new Set(["setTimeout"]);
  for (const node of parsed.program.body) {
    if (node.type === "ImportDeclaration" && node.importKind !== "type") {
      const values = node.specifiers.filter(
        (spec) => spec.type !== "ImportSpecifier" || spec.importKind !== "type",
      );
      if (!node.specifiers.length || values.length) {
        imports.add(node.source.value);
      }
      if (/^(node:)?timers\/promises$/.test(node.source.value)) {
        for (const spec of values) {
          if (spec.type !== "ImportSpecifier") {
            timers.add(spec.local.name + ".setTimeout");
          } else if (
            spec.imported.type === "Identifier" &&
            spec.imported.name === "setTimeout"
          ) {
            timers.add(spec.local.name);
          }
        }
      }
    }
    if (
      node.type === "ExportNamedDeclaration" &&
      node.source &&
      node.exportKind !== "type" &&
      (!node.specifiers.length ||
        node.specifiers.some((spec) => spec.exportKind !== "type"))
    ) {
      imports.add(node.source.value);
    }
    if (node.type === "ExportAllDeclaration" && node.exportKind !== "type") {
      imports.add(node.source.value);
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
      const expr = node.argument;
      if (expr.type === "CallExpression") {
        const callee = source.slice(expr.callee.start, expr.callee.end);
        if (
          !timers.has(callee) &&
          !/(^|\.)(waitForTimeout|sleep|delay)$/.test(callee)
        ) {
          return;
        }
        const ms = expr.arguments[0];
        if (
          ms?.type !== "Literal" ||
          typeof ms.value !== "number" ||
          ms.value <= 0
        ) {
          return;
        }
      } else if (expr.type === "NewExpression") {
        const match = timerPromise.exec(source.slice(expr.start, expr.end));
        if (!match || !Number(match[1]!.replaceAll("_", ""))) {
          return;
        }
      } else {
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
