import { createHmac } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PERIOD_SECONDS = 30;

function decodeBase32(text: string): Buffer {
  let bits = "";
  for (const letter of text.replace(/=+$/, "").toUpperCase()) {
    const value = ALPHABET.indexOf(letter);
    if (value < 0) {
      throw new Error(
        `The setup key has the letter ${letter}, which is not Base32`,
      );
    }
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let start = 0; start + 8 <= bits.length; start += 8) {
    bytes.push(Number.parseInt(bits.slice(start, start + 8), 2));
  }
  return Buffer.from(bytes);
}

function codeAt(setupKey: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", decodeBase32(setupKey))
    .update(counter)
    .digest();
  const offset = (digest.at(-1) ?? 0) & 15;
  const value = digest.readUInt32BE(offset) & 0x7fffffff;
  return (value % 1_000_000).toString().padStart(6, "0");
}

function currentStep(): number {
  return Math.floor(Date.now() / 1000 / PERIOD_SECONDS);
}

/**
 * The code that an authenticator app shows now for the setup key, as the
 * user reads it from the phone (RFC 6238, SHA-1, 6 digits, 30 seconds).
 */
export function totpCode(setupKey: string): string {
  return codeAt(setupKey, currentStep());
}

/** A code that the server refuses now. It accepts the codes of one step before and after. */
export function wrongTotpCode(setupKey: string): string {
  const step = currentStep();
  const accepted = new Set(
    [step - 1, step, step + 1].map((each) => codeAt(setupKey, each)),
  );
  for (let candidate = 0; ; candidate += 1) {
    const code = candidate.toString().padStart(6, "0");
    if (!accepted.has(code)) {
      return code;
    }
  }
}
