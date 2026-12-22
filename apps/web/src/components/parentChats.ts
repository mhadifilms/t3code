import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadGroupName } from "@t3tools/client-runtime/state/thread-groups";
import type { ThreadGroup } from "@t3tools/contracts";
import { randomUUID } from "~/lib/utils";

// Other clients can still display and edit the group. A fresh suffix prevents
// an old family from reappearing when its parent leaves and starts another.
export function parentGroup(thread: EnvironmentThreadShell): ThreadGroup | null {
  if (thread.group) return isParentChat(thread) ? thread.group : null;
  if (!/^[\w-]{1,42}$/u.test(thread.id)) return null;
  return {
    id: `main_${thread.id}_${randomUUID().slice(0, 16)}`,
    name: threadGroupName(thread.title) ?? "Chat",
    icon: { kind: "lucide", name: "messages-square", color: "blue" },
  };
}

export function isParentChat(thread: EnvironmentThreadShell) {
  const id = thread.group?.id;
  return id !== undefined && id.slice(0, -17) === `main_${thread.id}`;
}
