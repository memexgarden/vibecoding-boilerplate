import {
  returnsChanges,
  respondWithChanges,
} from "../../core/handlers/change-envelope.js";
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AuthEnvironment } from "../../auth/handlers/types.js";
import { routeBodyLimit } from "../../core/handlers/body-limit.js";
import { validator } from "../../core/handlers/validator.js";
import type { BackendLogic } from "../../core/types.js";
import { maxFileBytes } from "../logic/files-logic.js";

const params = validator("param", z.object({ id: z.uuid() }));
const limit = routeBodyLimit({ maxBytes: maxFileBytes });

async function readFile(context: Context<AuthEnvironment>) {
  return {
    user: context.get("auth").user,
    contentType:
      context.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() ??
      "",
    body: new Uint8Array(await context.req.arrayBuffer()),
  };
}

export function createFilesHandlers({
  logic,
}: {
  logic: Pick<BackendLogic, "files">;
}) {
  return new Hono<AuthEnvironment>()
    .post("/", limit, returnsChanges, async (context) => {
      const file = await logic.files.save(await readFile(context));
      return respondWithChanges(
        context,
        file,
        { files: { upsert: [file] } },
        201,
      );
    })
    .put("/:id", params, limit, returnsChanges, async (context) => {
      const file = await logic.files.save({
        ...(await readFile(context)),
        id: context.req.valid("param").id,
      });
      return respondWithChanges(context, file, { files: { upsert: [file] } });
    })
    .get("/:id", params, async (context) => {
      const file = await logic.files.get({
        user: context.get("auth").user,
        id: context.req.valid("param").id,
      });
      return context.body(new Uint8Array(file.body), 200, {
        "Content-Type": file.contentType,
        "Content-Disposition": "attachment",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      });
    })
    .delete("/:id", params, returnsChanges, async (context) => {
      await logic.files.delete({
        user: context.get("auth").user,
        id: context.req.valid("param").id,
      });
      return respondWithChanges(context, null, {
        files: { remove: [context.req.valid("param").id] },
      });
    });
}
