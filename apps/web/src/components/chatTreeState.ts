import { useSyncExternalStore } from "react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell as Chat } from "@t3tools/client-runtime/state/models";

const key = "t3.labs.chatTree.v1";
const subscribe = (fn: () => void) => {
  window.addEventListener("storage", fn);
  window.addEventListener(key, fn);
  return () => {
    window.removeEventListener("storage", fn);
    window.removeEventListener(key, fn);
  };
};
const read = () => localStorage.getItem(key) ?? "{}";
type Tree = {
  enabled?: boolean;
  icons?: Record<string, string>;
  colors?: Record<string, import("@t3tools/contracts").ProjectIconColor>;
  parents?: Record<string, string | null>;
  folded?: string[];
  notices?: Record<string, { child: string; added: boolean }[]>;
};
function parse(raw: string): Tree {
  try {
    return JSON.parse(raw) ?? {};
  } catch {
    return {};
  }
}
export function useChatTree() {
  return parse(useSyncExternalStore(subscribe, read, () => "{}"));
}
export function changeTree(edit: (tree: Tree) => Tree) {
  localStorage.setItem(key, JSON.stringify(edit(parse(read()))));
  window.dispatchEvent(new Event(key));
}
export const chatKey = (c: Chat) => scopedThreadKey(scopeThreadRef(c.environmentId, c.id));
export function originalParent(c: Chat) {
  if (c.delegatedFrom) return scopedThreadKey(c.delegatedFrom);
  const { parentThreadId, relationshipToParent, sideChat } = c.lineage;
  return parentThreadId && (sideChat || relationshipToParent === "subagent")
    ? scopedThreadKey(scopeThreadRef(c.environmentId, parentThreadId))
    : null;
}
export function canMove(
  parents: ReadonlyMap<string, string | null>,
  child: string,
  parent: string | null,
) {
  const seen = new Set([child]);
  for (let next = parent; next; next = parents.get(next) ?? null) {
    if (seen.has(next)) return false;
    seen.add(next);
  }
  return true;
}
export function moveChat(tree: Tree, child: string, from: string | null, to: string | null): Tree {
  if (from === to) return tree;
  const notices = { ...tree.notices };
  for (const id of [from, to]) {
    if (!id) continue;
    notices[id] = [
      ...(notices[id] ?? []).filter((n) => n.child !== child),
      { child, added: id === to },
    ].slice(-12);
  }
  return {
    ...tree,
    parents: { ...tree.parents, [child]: to },
    folded: (tree.folded ?? []).filter((id) => id !== to),
    notices,
  };
}
