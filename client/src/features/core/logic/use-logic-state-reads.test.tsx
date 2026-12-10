// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { useEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { Logic } from "@app/common/features/core/logic/logic";
import { useLogicState } from "./use-logic-state.js";

afterEach(cleanup);

interface CounterDeps {
  label: string;
  trace: string[];
}

class TwoFieldLogic extends Logic<
  CounterDeps,
  { value: number; other: number }
> {
  constructor(deps: CounterDeps) {
    super({ deps, initialState: { value: 0, other: 0 } });
  }

  increment(): void {
    this.setState({ value: this.state.value + 1 });
  }

  incrementOther(): void {
    this.setState({ other: this.state.other + 1 });
  }
}

function ValueObserver({
  logic,
  children,
}: {
  logic: TwoFieldLogic;
  children?: React.ReactNode;
}) {
  const state = useLogicState(logic);
  return (
    <>
      <output>{state.value}</output>
      {children}
    </>
  );
}

function OtherFieldWriter({ logic }: { logic: TwoFieldLogic }) {
  // Effect: writes a field that the parent observer does not read, during the
  // commit of the first render.
  useEffect(() => {
    logic.incrementOther();
  }, [logic]);
  return null;
}

describe("useLogicState reads", () => {
  it("renders again only when a field that it read changes", () => {
    const logic = new TwoFieldLogic({ label: "value", trace: [] });
    let renders = 0;
    render(
      <React.Profiler id="value" onRender={() => (renders += 1)}>
        <ValueObserver logic={logic} />
      </React.Profiler>,
    );
    expect(renders).toBe(1);

    act(() => logic.incrementOther());
    expect(logic.state.other).toBe(1);
    expect(renders).toBe(1);

    act(() => logic.increment());
    expect(screen.getByRole("status").textContent).toBe("1");
    expect(renders).toBe(2);
  });

  it("does not render again for an unread field written during the commit", () => {
    const logic = new TwoFieldLogic({ label: "value", trace: [] });
    let renders = 0;
    render(
      <React.Profiler id="value" onRender={() => (renders += 1)}>
        <ValueObserver logic={logic}>
          <OtherFieldWriter logic={logic} />
        </ValueObserver>
      </React.Profiler>,
    );

    expect(logic.state.other).toBe(1);
    expect(renders).toBe(1);

    act(() => logic.increment());
    expect(screen.getByRole("status").textContent).toBe("1");
    expect(renders).toBe(2);
  });
});
