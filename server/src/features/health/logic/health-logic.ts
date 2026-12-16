import { Logic } from "@app/common/features/core/logic/logic";
import { Effect } from "effect";
import { AppError } from "../../core/errors/app-error.js";
import type { BackendLogicProps } from "../../core/logic/types.js";

type HealthProps = BackendLogicProps<"health", "logger">;

export class HealthLogic extends Logic<HealthProps, Record<string, never>> {
  constructor(deps: HealthProps) {
    super({ deps, initialState: {} });
  }

  private databaseUnavailable(error: unknown): AppError {
    this.deps.services.logger.warn("Readiness check failed", { error });
    return new AppError({
      code: "UNAVAILABLE",
      message: "The database does not respond",
      cause: error,
    });
  }

  /** Throws `UNAVAILABLE` when the database does not answer. */
  async checkReadiness(): Promise<void> {
    try {
      await this.deps.storage.health.ping();
    } catch (error) {
      throw this.databaseUnavailable(error);
    }
  }

  /** Fails with `UNAVAILABLE` when the database does not answer. */
  checkReadinessEffect(): Effect.Effect<void, AppError> {
    return this.deps.storage.health
      .pingEffect()
      .pipe(
        Effect.catch((error) => Effect.fail(this.databaseUnavailable(error))),
      );
  }
}
