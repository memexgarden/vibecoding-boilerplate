import { Cause, Effect, Exit } from "effect";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { UnofficialStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import type { AuthEnvironment } from "../../auth/handlers/types.js";
import {
  respondWithChanges,
  returnsChanges,
} from "../../core/handlers/change-envelope.js";
import { validator } from "../../core/handlers/validator.js";
import type { BackendLogic } from "../../core/types.js";

const noteSchema = z.object({
  title: z.string().trim().min(1, "Enter a title").max(200),
  body: z.string().max(20_000),
});

const noteParamsSchema = z.object({ noteId: z.uuid() });

interface NotesHandlerProps {
  logic: Pick<BackendLogic, "notes">;
}

// Keep client disconnects out of server error logs.
function clientClosed(signal: AbortSignal): HTTPException {
  return new HTTPException(499 as UnofficialStatusCode, {
    cause: signal.reason,
  });
}

async function runHandlerEffect<A, E>(
  effect: Effect.Effect<A, E>,
  signal?: AbortSignal,
): Promise<A> {
  if (signal?.aborted) {
    throw clientClosed(signal);
  }
  const exit = await Effect.runPromiseExit(effect, { signal });
  if (Exit.isSuccess(exit)) {
    return exit.value;
  }
  if (Cause.hasInterruptsOnly(exit.cause) && signal?.aborted) {
    throw clientClosed(signal);
  }
  throw Cause.squash(exit.cause);
}

/** Routes for the signed-in user's own notes. Mount them behind the session gate. */
export function createNotesHandlers({ logic }: NotesHandlerProps) {
  return new Hono<AuthEnvironment>()
    .get("/", async (context) => {
      const notes = await runHandlerEffect(
        logic.notes.list({ user: context.get("auth").user }),
        context.req.raw.signal,
      );
      return context.json({ notes });
    })
    .post(
      "/",
      returnsChanges,
      validator("json", noteSchema),
      async (context) => {
        const note = await runHandlerEffect(
          logic.notes.create({
            ...context.req.valid("json"),
            user: context.get("auth").user,
          }),
        );
        return respondWithChanges(
          context,
          { noteId: note.id },
          { notes: { upsert: [note] } },
          201,
        );
      },
    )
    .get("/:noteId", validator("param", noteParamsSchema), async (context) => {
      const note = await runHandlerEffect(
        logic.notes.get({
          id: context.req.valid("param").noteId,
          user: context.get("auth").user,
        }),
        context.req.raw.signal,
      );
      return context.json({ note });
    })
    .put(
      "/:noteId",
      returnsChanges,
      validator("param", noteParamsSchema),
      validator("json", noteSchema),
      async (context) => {
        const note = await runHandlerEffect(
          logic.notes.update({
            ...context.req.valid("json"),
            id: context.req.valid("param").noteId,
            user: context.get("auth").user,
          }),
        );
        return respondWithChanges(context, null, {
          notes: { upsert: [note] },
        });
      },
    )
    .delete(
      "/:noteId",
      returnsChanges,
      validator("param", noteParamsSchema),
      async (context) => {
        const { noteId } = context.req.valid("param");
        await runHandlerEffect(
          logic.notes.delete({
            id: noteId,
            user: context.get("auth").user,
          }),
        );
        return respondWithChanges(context, null, {
          notes: { remove: [noteId] },
        });
      },
    );
}
