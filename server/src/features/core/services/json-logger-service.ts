import {
  logFields,
  diagnosticText,
} from "@app/common/features/core/errors/diagnostics";
import type {
  LogEntry,
  LogFields,
  LoggerServiceInterface,
  LogLevel,
} from "@app/common/features/core/services/types";
import { isLogLevelEnabled } from "@app/common/features/core/utils/log-level";

interface JsonLoggerServiceDeps {
  minLevel: LogLevel;
}

/**
 * One JSON object on each line of standard output, for hosts that collect and
 * search logs.
 */
export class JsonLoggerService implements LoggerServiceInterface {
  constructor(private readonly deps: JsonLoggerServiceDeps) {}

  debug(message: string, fields?: LogFields): void {
    this.write({ level: "debug", message, fields });
  }

  info(message: string, fields?: LogFields): void {
    this.write({ level: "info", message, fields });
  }

  warn(message: string, fields?: LogFields): void {
    this.write({ level: "warn", message, fields });
  }

  error(message: string, fields?: LogFields): void {
    this.write({ level: "error", message, fields });
  }

  private write({ level, message, fields }: LogEntry): void {
    if (!isLogLevelEnabled({ level, minLevel: this.deps.minLevel })) {
      return;
    }

    const entry = {
      time: new Date().toISOString(),
      level,
      message: diagnosticText(message),
      ...logFields(fields),
    };
    process.stdout.write(`${JSON.stringify(entry)}\n`);
  }
}
