import {
  isDelegatedAppThread,
  isListedThreadLineage,
  type OrchestrationV2AppThread,
  type OrchestrationV2AppThreadLineage,
  type OrchestrationV2ThreadReference,
  type ThreadId,
} from "@t3tools/contracts";

type NestableThread = Pick<OrchestrationV2AppThread, "lineage"> & {
  readonly [Key in "delegatedFrom" | "workflowRun" | "nestedUnder"]?:
    | OrchestrationV2AppThread[Key]
    | null;
};

export const sameThreadReference = (
  a: OrchestrationV2ThreadReference | null,
  b: OrchestrationV2ThreadReference | null,
) => a?.threadId === b?.threadId && a?.environmentId === b?.environmentId;

/**
 * An agent's run stays under the thread that waits for its result: it cannot move, and nothing
 * can go under it.
 */
export const isAgentRunThread = (thread: NestableThread) =>
  isDelegatedAppThread(thread) ||
  thread.workflowRun != null ||
  thread.lineage.workflowStep === true;

/** The thread a listed thread was filed under, or the one a side chat or agent run belongs to. */
export const parentOf = (thread: NestableThread): OrchestrationV2ThreadReference | null => {
  if (thread.delegatedFrom != null) {
    const { environmentId, threadId } = thread.delegatedFrom;
    return { environmentId, threadId };
  }
  if (isListedThreadLineage(thread.lineage)) return thread.nestedUnder ?? null;
  const { parentThreadId } = thread.lineage;
  return parentThreadId === null ? null : { threadId: parentThreadId };
};

/** A side chat that became a thread of its own keeps its rows, and the context it began with. */
export const leftSideChatLineage = (
  lineage: OrchestrationV2AppThreadLineage,
  origin: ThreadId,
): OrchestrationV2AppThreadLineage => ({
  parentThreadId: origin,
  relationshipToParent: "fork",
  rootThreadId: lineage.rootThreadId,
  sideChatContextThreadId: origin,
});

/** Not a fork of a side chat, which has that side chat as its parent instead. */
export const hasLeftSideChat = ({ lineage }: Pick<OrchestrationV2AppThread, "lineage">) =>
  lineage.sideChat !== true &&
  lineage.parentThreadId !== null &&
  lineage.sideChatContextThreadId === lineage.parentThreadId;
