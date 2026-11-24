/** Reads of the answers of the SDK's HTTP handler, for `BetterAuthService`. */

export function rateLimited(response: Response) {
  // Without this check, a missing header gives "Try again in 0 seconds".
  const seconds = Number(response.headers.get("x-retry-after") ?? undefined);
  return {
    ok: false,
    reason: "rateLimited",
    retryAfterSeconds:
      Number.isInteger(seconds) && seconds > 0 ? seconds : undefined,
  } as const;
}

/** Keep only the session cookies the SDK set; the response body stays private. */
export function cookieHeaders(response: Response): Headers {
  const headers = new Headers();
  for (const cookie of response.headers.getSetCookie()) {
    headers.append("set-cookie", cookie);
  }
  return headers;
}

export async function errorCode(response: Response): Promise<string | null> {
  try {
    const { code } = (await response.clone().json()) as { code?: unknown };
    return typeof code === "string" ? code : null;
  } catch {
    return null;
  }
}

export function unexpected(action: string, response: Response): Error {
  return new Error(`${action} failed with status ${response.status}`);
}
