import { useGT, useMessages } from "gt-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  type AtomCommandResult,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { threadParentRef } from "@t3tools/client-runtime/thread-origin";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { AuthOrchestrationOperateScope, type EnvironmentId } from "@t3tools/contracts";
import { isAgentRunThread } from "@t3tools/shared/threadNesting";
import { newThreadId } from "~/lib/utils";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { serverEnvironment } from "../state/server";
import { readEnvironmentScope } from "../state/session";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { toastManager } from "./ui/toast";

const supportsNesting = (environmentId: EnvironmentId) =>
  readEnvironmentScope(environmentId, AuthOrchestrationOperateScope) &&
  appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId))?.environment.capabilities
    .threadNesting === true;

/**
 * Whether `thread` can go under `parent`, or to the top level. Both machines must be connected:
 * each one's agent hears of the move from its own server.
 */
export const canNestThread = (
  thread: EnvironmentThreadShell,
  parent: EnvironmentThreadShell | null,
) =>
  !isAgentRunThread(thread) &&
  supportsNesting(thread.environmentId) &&
  (parent === null || (!isAgentRunThread(parent) && supportsNesting(parent.environmentId)));

/** Moves threads in the chat tree, which their servers keep. */
export function useThreadNesting() {
  const gt = useGT();
  const m = useMessages();
  const nestThread = useOrchestrationCommand(threadEnvironment.nest, { reportFailure: false });
  const setRemoteChild = useOrchestrationCommand(threadEnvironment.setRemoteChild, {
    reportFailure: false,
  });
  const createThread = useOrchestrationCommand(threadEnvironment.create, { reportFailure: false });

  const reportFailure = <A, E>(result: AtomCommandResult<A, E>, title: string) => {
    if (result._tag !== "Failure") return false;
    toastManager.add({
      type: "error",
      title,
      description:
        thrownErrorMessage(squashAtomCommandFailure(result), m) ??
        gt`Check the connection and try again.`,
    });
    return true;
  };

  const nest = async (
    threads: ReadonlyArray<EnvironmentThreadShell>,
    parent: Pick<EnvironmentThreadShell, "environmentId" | "id"> | null,
  ) => {
    for (const thread of threads) {
      const { environmentId, id: threadId, title } = thread;
      const from = threadParentRef(thread);
      const moved = await nestThread({
        environmentId,
        input: {
          threadId,
          parent:
            parent === null
              ? null
              : {
                  threadId: parent.id,
                  ...(parent.environmentId === environmentId
                    ? {}
                    : { environmentId: parent.environmentId }),
                },
        },
      });
      if (reportFailure(moved, gt`Could not move ${{ title }}`)) return false;
      // The thread's own server tells a parent beside it. One elsewhere hears from here.
      for (const [ref, nested] of [
        [from, false],
        [parent === null ? null : scopeThreadRef(parent.environmentId, parent.id), true],
      ] as const) {
        if (ref === null || ref.environmentId === environmentId) continue;
        reportFailure(
          await setRemoteChild({
            environmentId: ref.environmentId,
            input: { threadId: ref.threadId, child: { threadId, environmentId, title }, nested },
          }),
          gt`Could not update the parent chat`,
        );
      }
    }
    return true;
  };

  /** Starts an empty chat set up like `like`. */
  const create = async (like: EnvironmentThreadShell) => {
    const { environmentId, projectId, modelSelection, runtimeMode, interactionMode } = like;
    const threadId = newThreadId();
    const created = await createThread({
      environmentId,
      input: {
        threadId,
        projectId,
        // oxlint-disable-next-line t3code/no-untranslated-copy -- stored on the server, which replaces it with a title made from the first message
        title: "New thread",
        modelSelection,
        runtimeMode,
        interactionMode,
        branch: like.branch,
        worktreePath: like.worktreePath,
      },
    });
    return reportFailure(created, gt`Could not create the chat`)
      ? null
      : { environmentId, id: threadId };
  };

  return { nest, create };
}
