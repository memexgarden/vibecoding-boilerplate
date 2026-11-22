import { CamelCasePlugin } from "kysely";

/**
 * The database has snake_case names, and TypeScript has camelCase names. This
 * plugin changes each name in a query and in its result. The auth SDK gets the
 * query builder without this plugin, and `BetterAuthService` gives it the
 * snake_case name of each column. A raw SQL string gets no change, so a
 * migration writes the snake_case names.
 *
 * Without `maintainNestedObjectKeys`, the plugin also changes the keys inside
 * a JSON value that a query returns, and a stored document comes back with
 * other keys.
 */
export class DatabaseNames extends CamelCasePlugin {
  constructor() {
    super({ maintainNestedObjectKeys: true });
  }

  inDatabase(name: string): string {
    return this.snakeCase(name);
  }

  inTypeScript(name: string): string {
    return this.camelCase(name);
  }
}
