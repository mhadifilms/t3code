import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { formatInlineContextReference } from "@t3tools/client-runtime/composer-editor/inline-context-references";
import type { ScopedThreadRef, ThreadContextRecord } from "@t3tools/contracts";
import { threadContextRecord } from "@t3tools/shared/composerContextReferences";
import { msg } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";
import { threadContextReference } from "../../lib/composerContextRecords";

export interface ChildChange {
  readonly child: string;
  readonly added: boolean;
}

/**
 * Tells a parent chat's agent which child chats it gained or lost since its last message. The
 * lines end the user's next message, where the user can see them.
 */
export function childChatNote(
  input: {
    readonly text: string;
    readonly changes: readonly ChildChange[];
    readonly titleOf: (ref: ScopedThreadRef) => string | null;
    /** Whether the parent's agent can read a chat on that machine. */
    readonly canRead: (ref: ScopedThreadRef) => boolean;
  },
  resolve: MessageResolver,
): {
  readonly text: string;
  readonly contexts: readonly ThreadContextRecord[];
  readonly told: readonly ChildChange[];
} | null {
  // An empty message sends only attachments, and a slash command takes the rest as its arguments.
  if (input.text.trim() === "" || input.text.trimStart().startsWith("/")) return null;
  const contexts: ThreadContextRecord[] = [];
  const told: ChildChange[] = [];
  const names = { added: [] as string[], removed: [] as string[] };
  for (const change of input.changes) {
    const ref = parseScopedThreadKey(change.child);
    const title = ref === null ? null : input.titleOf(ref);
    if (ref === null || title === null) continue;
    told.push(change);
    const record = threadContextRecord(ref, title);
    const readable = input.canRead(ref);
    if (readable) contexts.push(record);
    names[change.added ? "added" : "removed"].push(
      readable ? formatInlineContextReference(threadContextReference(record)) : `"${record.label}"`,
    );
  }
  if (told.length === 0) return null;
  const lines = [
    ...(names.added.length > 0
      ? [`${resolve(msg("Added child chats:"))} ${names.added.join(" ")}`]
      : []),
    ...(names.removed.length > 0
      ? [`${resolve(msg("Removed child chats:"))} ${names.removed.join(" ")}`]
      : []),
  ];
  return { text: `${input.text}\n\n${lines.join("\n")}`, contexts, told };
}
