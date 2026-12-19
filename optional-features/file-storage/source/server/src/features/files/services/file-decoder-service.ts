import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { FileContent } from "../storage/types.js";
import type { FileDecoderServiceInterface } from "./types.js";

const decoders = new Map<string, URL>();

export class FileDecoderService implements FileDecoderServiceInterface {
  async accepts({ body, contentType }: FileContent): Promise<boolean> {
    if (contentType === "text/plain") {
      try {
        return !new TextDecoder("utf-8", { fatal: true })
          .decode(body)
          .includes("\0");
      } catch {
        return false;
      }
    }
    const decoder = decoders.get(contentType);
    if (!decoder) {
      return false;
    }
    const script = fileURLToPath(decoder);
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [script, contentType], {
        env: {},
        stdio: ["pipe", "ignore", "ignore"],
        timeout: 10000,
        killSignal: "SIGKILL",
      });
      child.on("error", reject);
      child.stdin.on("error", reject);
      child.on("close", (code) => {
        if (code === 0 || code === 2) {
          resolve(code === 0);
        } else {
          reject(new Error("File decoder stopped before validation"));
        }
      });
      child.stdin.end(body);
    });
  }
}
