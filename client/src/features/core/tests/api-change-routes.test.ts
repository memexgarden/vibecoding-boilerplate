import { readFileSync, existsSync } from "node:fs";
import { externalCaller, returnsChanges } from "server/testing";
import { describe, expect, it } from "vitest";
import { createFullApplication } from "./full-application.js";

interface ListedRoute {
  route: string;
  reason: string;
}

/** The template's list in `lint/`, and the project's list in `lint.project.json`. */
function readNoCacheRoutes(): ListedRoute[] {
  const read = (path: string): ListedRoute[] => {
    const file = new URL(`../../../../../${path}`, import.meta.url);
    if (!existsSync(file)) {
      return [];
    }
    const lists = JSON.parse(readFileSync(file, "utf8")) as {
      noCacheRoutes?: ListedRoute[];
    };
    return lists.noCacheRoutes ?? [];
  };
  return [...read("lint/api-route-lists.json"), ...read("lint.project.json")];
}

const ORIGIN = "http://app.test";
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

type RouteMarker = "envelope" | "external" | null;

/**
 * The write routes that break the contract. A write route with
 * `returnsChanges` gives a change envelope. A route with `externalCaller` has
 * no browser caller, so no client cache needs its changes. Each other write
 * route is in the no-cache list, with a reason.
 */
function findContractBreaks(
  routes: { method: string; path: string; handler: unknown }[],
  listed: ListedRoute[],
) {
  const writes = new Map<string, RouteMarker>();
  for (const { method, path, handler } of routes) {
    if (!WRITE_METHODS.has(method)) {
      continue;
    }
    const route = `${method} ${path}`;
    const marker: RouteMarker =
      handler === returnsChanges
        ? "envelope"
        : handler === externalCaller
          ? "external"
          : null;
    writes.set(route, writes.get(route) ?? marker);
  }
  const listedRoutes = new Set(listed.map(({ route }) => route));
  const routesWith = (
    test: (marker: RouteMarker, isListed: boolean) => boolean,
  ) =>
    [...writes]
      .filter(([route, marker]) => test(marker, listedRoutes.has(route)))
      .map(([route]) => route);

  return {
    unlisted: routesWith((marker, isListed) => marker === null && !isListed),
    listedEnvelopes: routesWith(
      (marker, isListed) => marker === "envelope" && isListed,
    ),
    listedExternal: routesWith(
      (marker, isListed) => marker === "external" && isListed,
    ),
    missing: [...listedRoutes].filter((route) => !writes.has(route)),
    withoutReason: listed
      .filter(({ reason }) => reason.trim().length === 0)
      .map(({ route }) => route),
  };
}

const NO_BREAKS = {
  unlisted: [],
  listedEnvelopes: [],
  listedExternal: [],
  missing: [],
  withoutReason: [],
};

describe("API change routes", () => {
  it("should give each write route a change envelope, an external caller, or a listed reason", async () => {
    const { httpApp } = await createFullApplication({ authenticated: false });

    expect(findContractBreaks(httpApp.routes, readNoCacheRoutes())).toEqual(
      NO_BREAKS,
    );
  });

  it("should accept an external caller route only when it is not in the no-cache list", async () => {
    const { httpApp } = await createFullApplication({ authenticated: false });
    httpApp.post("/api/probe/webhook", externalCaller, (context) =>
      context.json({ received: true }),
    );
    httpApp.post("/api/probe/plain", (context) => context.json(null));
    const listed = readNoCacheRoutes();

    expect(findContractBreaks(httpApp.routes, listed)).toEqual({
      ...NO_BREAKS,
      unlisted: ["POST /api/probe/plain"],
    });
    expect(
      findContractBreaks(httpApp.routes, [
        ...listed,
        { route: "POST /api/probe/plain", reason: "A probe." },
        { route: "POST /api/probe/webhook", reason: "A probe." },
      ]),
    ).toEqual({ ...NO_BREAKS, listedExternal: ["POST /api/probe/webhook"] });
  });

  it("should refuse a browser request to an external caller route", async () => {
    const { httpApp, transport } = await createFullApplication();
    // Outside `/api`, so that the session gate does not answer first.
    httpApp.post("/probe/webhook", externalCaller, (context) =>
      context.json({ received: true }),
    );

    const fromBrowser = await transport.fetch(`${ORIGIN}/probe/webhook`, {
      method: "POST",
      headers: { Origin: ORIGIN },
    });
    const fromService = await httpApp.request(`${ORIGIN}/probe/webhook`, {
      method: "POST",
    });

    expect(fromBrowser.status).toEqual(403);
    expect(fromService.status).toEqual(200);
  });

  it("should answer 500 when an envelope route gives a success with no changes", async () => {
    const { httpApp, transport, backend } = await createFullApplication();
    httpApp.post("/api/probe/with-changes", returnsChanges, (context) =>
      context.json({ result: null, changes: {} }),
    );
    httpApp.post("/api/probe/without-changes", returnsChanges, (context) =>
      context.json({ result: null }),
    );

    const withChanges = await transport.fetch(
      `${ORIGIN}/api/probe/with-changes`,
      { method: "POST", headers: { Origin: ORIGIN } },
    );
    const withoutChanges = await transport.fetch(
      `${ORIGIN}/api/probe/without-changes`,
      { method: "POST", headers: { Origin: ORIGIN } },
    );

    expect(withChanges.status).toEqual(200);
    expect(withoutChanges.status).toEqual(500);
    expect(
      backend.services.logger.entries.some(({ fields }) =>
        String(fields?.["error"] ?? "").includes(
          "POST /api/probe/without-changes returned no changes",
        ),
      ),
    ).toEqual(true);
  });
});
