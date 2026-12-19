import type { FileContent } from "../storage/types.js";

export interface FileDecoderServiceInterface {
  accepts(file: FileContent): Promise<boolean>;
}
