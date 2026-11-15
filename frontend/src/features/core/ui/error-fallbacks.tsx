import { Alert, AlertDescription } from "./coss/alert.js";
import { CircleXIcon } from "lucide-react";
import { Button } from "./coss/button.js";
import type { ErrorFallbackProps } from "./error-boundary.js";

export function PageErrorFallback({ reset }: ErrorFallbackProps) {
  return (
    <div
      data-slot="page"
      className="mx-auto flex w-full min-w-0 max-w-(--width-page) flex-col gap-4 px-4 pt-6 pb-8 in-data-[slot=sidebar-inset]:max-w-(--width-content) in-data-[slot=sidebar-inset]:px-3 in-data-[slot=sidebar-inset]:pt-0 md:in-data-[slot=sidebar-inset]:px-8"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl leading-(--leading-page-title) font-semibold text-balance">
            This page failed to load
          </h1>
        </div>
      </header>
      <Alert variant="error">
        <CircleXIcon aria-hidden="true" />
        <AlertDescription className="flex flex-col gap-2">
          An unexpected error occurred on this page.
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={reset}>
              Try again
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    </div>
  );
}

export function AppErrorFallback({ reset }: ErrorFallbackProps) {
  return (
    <div>
      <div
        data-slot="page"
        className="mx-auto flex w-full min-w-0 max-w-(--width-page) flex-col gap-4 px-4 pt-6 pb-8 in-data-[slot=sidebar-inset]:max-w-(--width-content) in-data-[slot=sidebar-inset]:px-3 in-data-[slot=sidebar-inset]:pt-0 md:in-data-[slot=sidebar-inset]:px-8"
      >
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl leading-(--leading-page-title) font-semibold text-balance">
              Something went wrong
            </h1>
          </div>
        </header>
        <Alert variant="error">
          <CircleXIcon aria-hidden="true" />
          <AlertDescription className="flex flex-col gap-2">
            An unexpected error occurred.
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={reset}>
                Try again
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      </div>
    </div>
  );
}
