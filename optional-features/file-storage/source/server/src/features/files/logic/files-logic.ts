import { Logic } from "@app/common/features/core/logic/logic";
import type { AuthUser } from "../../auth/services/types.js";
import { AppError } from "../../core/errors/app-error.js";
import type {
  BackendLogicProps,
  BackendTransactionProps,
} from "../../core/logic/types.js";
import type { FileContent } from "../storage/types.js";

type Props = BackendLogicProps<"files", "fileDecoder"> &
  BackendTransactionProps & {
    quotaBytes: number;
  };
type OwnedFile = { user: AuthUser; id: string };

export const maxFileBytes = 10_000_000;
function missingFile() {
  return new AppError({ code: "NOT_FOUND", message: "File not found" });
}

export class FilesLogic extends Logic<Props, Record<string, never>> {
  private decoding = 0;

  constructor(deps: Props) {
    super({ deps, initialState: {} });
  }

  async get({ user, id }: OwnedFile) {
    const file = await this.deps.storage.files.get(user.id, id);
    if (!file) {
      throw missingFile();
    }
    return file;
  }

  async save({
    user,
    id,
    body,
    contentType,
  }: FileContent & { user: AuthUser; id?: string }) {
    if (body.byteLength > maxFileBytes) {
      throw new AppError({
        code: "PAYLOAD_TOO_LARGE",
        message: "File too large",
      });
    }
    if (this.decoding >= 4) {
      throw new AppError({
        code: "UNAVAILABLE",
        message: "All file decoders are busy",
      });
    }
    let valid;
    this.decoding++;
    try {
      valid =
        body.byteLength > 0 &&
        (await this.deps.services.fileDecoder.accepts({ body, contentType }));
    } finally {
      this.decoding--;
    }
    if (!valid) {
      throw new AppError({
        code: "INVALID_REQUEST",
        message: "Invalid file or incorrect content type",
      });
    }
    return this.deps.transaction(async ({ files }) => {
      await files.lockOwner(user.id);
      if (
        (await files.usedBytes(user.id, id)) + body.byteLength >
        this.deps.quotaBytes
      ) {
        throw new AppError({
          code: "PAYLOAD_TOO_LARGE",
          message: "Storage limit reached",
        });
      }
      const saved = await files.save(user.id, { body, contentType }, id);
      if (!saved) {
        throw missingFile();
      }
      return saved;
    });
  }

  async delete({ user, id }: OwnedFile) {
    const removed = await this.deps.storage.files.delete(user.id, id);
    if (!removed) {
      throw missingFile();
    }
  }
}
