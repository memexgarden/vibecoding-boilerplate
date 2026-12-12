import {
  diagnosticKey,
  privateReport,
} from "@app/common/features/core/errors/diagnostics";
import type { ErrorFilters } from "../storage/types.js";
import { Logic } from "@app/common/features/core/logic/logic";
import type { ErrorReport } from "@app/common/features/core/errors/types";
import type { AuthUser } from "../../auth/services/types.js";
import { AppError } from "../../core/errors/app-error.js";
import type { BackendLogicProps } from "../../core/logic/types.js";

export class ErrorsLogic extends Logic<
  BackendLogicProps<"errors">,
  Record<string, never>
> {
  constructor(deps: BackendLogicProps<"errors">) {
    super({ deps, initialState: {} });
  }

  // Only the operator command can read totals across accounts or expire closed reports.
  counts() {
    return this.deps.storage.errors.counts();
  }

  prune(days: number) {
    if (!Number.isInteger(days) || days < 1 || days > 36500) {
      throw new Error("Keep closed reports for 1 to 36500 days.");
    }
    return this.deps.storage.errors.deleteClosedBefore(
      new Date(Date.now() - days * 86_400_000),
    );
  }

  list({ user, ...filters }: ErrorFilters & { user: AuthUser }) {
    return this.deps.storage.errors.list({ ...filters, userId: user.id });
  }

  capture({ user, ...report }: ErrorReport & { user: AuthUser }) {
    return this.deps.storage.errors.capture({
      ...privateReport(report),
      userId: user.id,
    });
  }

  resolve({ user, key }: { user: AuthUser; key: string }) {
    return this.deps.storage.errors.resolve({
      userId: user.id,
      key: diagnosticKey(key),
    });
  }

  async dismiss({ user, id }: { user: AuthUser; id: string }) {
    const error = await this.deps.storage.errors.dismiss({
      userId: user.id,
      id,
    });
    if (!error) {
      throw new AppError({
        code: "NOT_FOUND",
        message: "This open error does not exist",
      });
    }
    return error;
  }
}
