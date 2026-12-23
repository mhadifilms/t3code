import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ChildThreadChange, ScopedThreadRef } from "@t3tools/contracts";
import { sanitizeComposerContextLabel } from "@t3tools/shared/composerContextReferences";

export interface ChildChange {
  readonly child: string;
  readonly added: boolean;
}

/**
 * The child chats a parent gained or lost since its agent last heard, for its next message to
 * carry beside the text. A chat whose title is not loaded yet waits for a later message.
 */
export function childThreadContext(input: {
  readonly changes: readonly ChildChange[];
  readonly titleOf: (ref: ScopedThreadRef) => string | null;
  /** Whether the parent's agent can read a chat on that machine. */
  readonly canRead: (ref: ScopedThreadRef) => boolean;
}): { readonly childThreads: ChildThreadChange[]; readonly told: ChildChange[] } {
  const childThreads: ChildThreadChange[] = [];
  const told: ChildChange[] = [];
  for (const change of input.changes) {
    const ref = parseScopedThreadKey(change.child);
    const title = ref === null ? null : input.titleOf(ref);
    if (ref === null || title === null) continue;
    told.push(change);
    childThreads.push({
      title: sanitizeComposerContextLabel(title, "thread"),
      added: change.added,
      ...(input.canRead(ref) ? { ref } : {}),
    });
  }
  return { childThreads, told };
}
