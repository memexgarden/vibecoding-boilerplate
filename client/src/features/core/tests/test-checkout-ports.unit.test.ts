import { expect, test } from "vitest";
import { checkoutPorts } from "./test-checkout-ports.js";

test("each checkout keeps its own browser test ports", () => {
  const first = checkoutPorts("/work/first");
  const second = checkoutPorts("/work/second");

  expect(checkoutPorts("/work/first")).toEqual(first);
  expect(
    new Set([...Object.values(first), ...Object.values(second)]).size,
  ).toBe(6);
});
