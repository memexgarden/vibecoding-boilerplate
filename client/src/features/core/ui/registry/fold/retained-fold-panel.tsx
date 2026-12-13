import type { ReactNode } from "react";
import { cn } from "../../coss/lib/utils.js";
import { useLogic } from "../../../logic/use-logic.js";
import { RetainedFoldPanelLogic } from "./retained-fold-panel-logic.js";
import { CollapsiblePanel } from "../../coss/collapsible.js";

// A hidden panel would report a width of zero to the charts inside it.
export function RetainedFoldPanel({
  open,
  className,
  children,
}: {
  open: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { state } = useLogic({
    LogicClass: RetainedFoldPanelLogic,
    deps: {},
    inputs: { open },
  });
  return (
    <CollapsiblePanel
      keepMounted
      hidden={false}
      inert={!open}
      className={cn(
        "transition-none duration-0",
        open
          ? "h-auto overflow-visible data-starting-style:h-auto"
          : "h-0 overflow-clip",
      )}
    >
      {(open || state.hasOpened) && (
        <div
          className={cn(
            "min-w-0",
            open
              ? "motion-safe:animate-in motion-safe:fade-in-75 motion-safe:slide-in-from-top-1 motion-safe:duration-150 motion-safe:ease-out"
              : "invisible",
            className,
          )}
        >
          {children}
        </div>
      )}
    </CollapsiblePanel>
  );
}
