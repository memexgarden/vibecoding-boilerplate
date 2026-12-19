import type { BackendStorageProps } from "./storage/types.js";
import type { Database } from "./database/database.js";
import { ActivityStorage } from "../activity/storage/activity-storage.js";
import { AuthAccessLogic } from "../auth/logic/auth-access-logic.js";
import { AuthPasswordResetLogic } from "../auth/logic/auth-password-reset-logic.js";
import { AuthSessionLogic } from "../auth/logic/auth-session-logic.js";
import { AuthSignUpLogic } from "../auth/logic/auth-sign-up-logic.js";
import { AuthTwoFactorLogic } from "../auth/logic/auth-two-factor-logic.js";
import { OwnerSetupLogic } from "../auth/logic/owner-setup-logic.js";
import { AuthStorage } from "../auth/storage/auth-storage.js";
import type { AccountPolicy, TwoFactorMode } from "../auth/types.js";
import { HealthLogic } from "../health/logic/health-logic.js";
import { HealthStorage } from "../health/storage/health-storage.js";
import { NotesLogic } from "../notes/logic/notes-logic.js";
import { NotesStorage } from "../notes/storage/notes-storage.js";
import { ErrorsStorage } from "../errors/storage/errors-storage.js";
import { ErrorsLogic } from "../errors/logic/errors-logic.js";
import type {
  App,
  BackendLogic,
  BackendServices,
  BackendStorage,
} from "./types.js";
import { cleanupLogic } from "./logic/lifecycle.js";
import { MigrationLogic } from "./logic/migration-logic.js";
import type { RunTransaction } from "./logic/types.js";
import { MigrationStorage } from "./storage/migration-storage.js";

interface ComposeAppProps {
  db: Database;
  readQueryAbortStrategy?: BackendStorageProps["readQueryAbortStrategy"];
  services: BackendServices;
  accountPolicy: AccountPolicy;
  /** Whether users can, or must, turn on an authenticator app. */
  twoFactor: TwoFactorMode;
}

/** Every Storage class around one database, or around one transaction on it. */
function createStorage({
  db,
  readQueryAbortStrategy,
}: BackendStorageProps): BackendStorage {
  const storageProps: BackendStorageProps = { db, readQueryAbortStrategy };
  return {
    errors: new ErrorsStorage(storageProps),
    activity: new ActivityStorage(storageProps),
    auth: new AuthStorage(storageProps),
    health: new HealthStorage(storageProps),
    migration: new MigrationStorage(storageProps),
    notes: new NotesStorage(storageProps),
  };
}

/**
 * Build Storage and Logic around the database and Services chosen by the live
 * or test root. Both roots share this wiring so they cannot drift apart.
 */
export function composeApp({
  db,
  services,
  accountPolicy,
  twoFactor,
  readQueryAbortStrategy,
}: ComposeAppProps): App {
  const storage = createStorage({ db, readQueryAbortStrategy });
  const transaction: RunTransaction = (run) =>
    db
      .transaction()
      .execute((transactionDb) =>
        run(createStorage({ db: transactionDb, readQueryAbortStrategy })),
      );

  const logic: BackendLogic = {
    errors: new ErrorsLogic({ storage, services }),
    authAccess: new AuthAccessLogic({
      storage: {},
      services: {},
      accountPolicy,
    }),
    authPasswordReset: new AuthPasswordResetLogic({
      storage: {},
      services,
      accountPolicy,
    }),
    authSession: new AuthSessionLogic({ storage: {}, services }),
    authSignUp: new AuthSignUpLogic({ storage: {}, services, accountPolicy }),
    authTwoFactor: new AuthTwoFactorLogic({
      storage: {},
      services,
      accountPolicy,
      twoFactor,
    }),
    ownerSetup: new OwnerSetupLogic({ storage, services, accountPolicy }),
    health: new HealthLogic({ storage, services }),
    migration: new MigrationLogic({ storage, services }),
    notes: new NotesLogic({ storage, services, transaction }),
  };

  return {
    storage,
    services,
    logic,
    async close() {
      try {
        await cleanupLogic({ logic });
      } finally {
        await db.destroy();
      }
    },
  };
}
