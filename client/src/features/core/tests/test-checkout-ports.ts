const FIRST_PORT = 20_000;
const PORTS_PER_CHECKOUT = 3;
// The last port stays below 32768, where systems start to give out ports.
const CHECKOUT_PLACES = 4000;

/**
 * The ports of the browser tests of one checkout, so the tests of two checkouts
 * can run together. Each process of a run gets the same ports from the path.
 */
export function checkoutPorts(checkout: string): {
  frontend: number;
  backend: number;
  backendLock: number;
} {
  // The FNV-1a hash, which spreads the similar paths of worktrees.
  let hash = 0x811c9dc5;
  for (const character of checkout) {
    hash = Math.imul(hash ^ character.codePointAt(0)!, 0x01000193);
  }
  const place = (hash >>> 0) % CHECKOUT_PLACES;
  const frontend = FIRST_PORT + place * PORTS_PER_CHECKOUT;
  return { frontend, backend: frontend + 1, backendLock: frontend + 2 };
}
