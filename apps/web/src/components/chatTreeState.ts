import { useSyncExternalStore } from "react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadParentRef } from "@t3tools/client-runtime/thread-origin";
import type { ProjectIconColor } from "@t3tools/contracts";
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
/** How this device shows the tree. The servers keep the tree itself, on each thread. */
export type TreeView = {
  enabled?: boolean;
  colors?: Record<string, ProjectIconColor>;
  folded?: string[];
};
// Every reader of one saved value shares one object, so it only changes when the tree does.
let parsed: { raw: string; tree: TreeView } = { raw: "{}", tree: {} };
function parse(raw: string): TreeView {
  if (parsed.raw === raw) return parsed.tree;
  let tree: TreeView = {};
  try {
    tree = JSON.parse(raw) ?? {};
  } catch {
    // A damaged value starts over as an empty tree.
  }
  parsed = { raw, tree };
  return tree;
}
const readTree = () => parse(read());
export function useChatTree() {
  return useSyncExternalStore(subscribe, readTree);
}
/** For callers that only branch on the setting, so folding a branch does not re-render them. */
export function useChatTreeEnabled() {
  return useSyncExternalStore(subscribe, () => readTree().enabled === true);
}
export function changeTree(edit: (tree: TreeView) => TreeView) {
  localStorage.setItem(key, JSON.stringify(edit(readTree())));
  window.dispatchEvent(new Event(key));
}
export const chatKey = (c: Chat) => scopedThreadKey(scopeThreadRef(c.environmentId, c.id));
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
export function toggleChatFold(id: string) {
  changeTree((tree) => {
    const folded = tree.folded ?? [];
    return {
      ...tree,
      folded: folded.includes(id) ? folded.filter((other) => other !== id) : [...folded, id],
    };
  });
}

export const setChatColor = (id: string, color: ProjectIconColor) =>
  changeTree((tree) => ({ ...tree, colors: { ...tree.colors, [id]: color } }));

/** Shows a branch that just took in a chat. */
export const openBranch = (id: string) =>
  changeTree((tree) => ({ ...tree, folded: (tree.folded ?? []).filter((other) => other !== id) }));

const DEFAULT_COLORS = ["emerald", "blue", "rose", "violet", "amber", "cyan"] as const;
export const chatColor = (tree: TreeView, id: string) =>
  tree.colors?.[id] ??
  DEFAULT_COLORS[
    Array.from(id).reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % DEFAULT_COLORS.length
  ]!;

export type ChatSection = "pinned" | "active" | "working" | "snoozed" | "settled";
type ChatZone = "main" | "snoozed" | "settled";
const zoneOf = (section: ChatSection): ChatZone =>
  section === "snoozed" || section === "settled" ? section : "main";

/**
 * Nests the chats the sidebar lists. `listed` holds them in the sidebar's own order; `nested`
 * holds agent runs and side chats, newest first, which the sidebar otherwise leaves out.
 *
 * A chat nests only under a parent in the same part of the sidebar, as groups do. So a settled
 * child waits in Settled, and opening a shelf never moves the rows above it.
 */
export function buildChatTree(input: {
  readonly tree: TreeView;
  readonly listed: ReadonlyArray<readonly [chat: Chat, section: ChatSection]>;
  readonly nested: readonly Chat[];
  /** Where each chat that moved to another machine continues, by its old key. */
  readonly moved?: ReadonlyMap<string, string>;
  readonly active: string | null;
}) {
  const { tree, active } = input;
  const chats = new Map<string, Chat>();
  const sections = new Map<string, ChatSection>();
  const zones = new Map<string, ChatZone>();
  const parents = new Map<string, string | null>();
  const children = new Map<string, string[]>();
  const roots: Record<ChatZone, string[]> = { main: [], snoozed: [], settled: [] };

  for (const [chat, section] of input.listed) {
    const id = chatKey(chat);
    chats.set(id, chat);
    sections.set(id, section);
    zones.set(id, zoneOf(section));
  }
  const wanted = (chat: Chat) => {
    const ref = threadParentRef(chat);
    const key = ref === null ? null : scopedThreadKey(ref);
    return key === null ? null : (input.moved?.get(key) ?? key);
  };
  // An agent run goes where its parent is, and out of sight with it. Runs can nest in runs.
  let waiting = input.nested.filter((chat) => !chats.has(chatKey(chat)));
  for (let placed = true; placed;) {
    placed = false;
    waiting = waiting.filter((chat) => {
      const id = chatKey(chat);
      const target = wanted(chat);
      const zone = target === null ? "main" : zones.get(target);
      if (zone === undefined) return true;
      placed = true;
      const settled = chat.settledOverride === "settled";
      if (settled && zone === "main") return false;
      chats.set(id, chat);
      sections.set(id, settled ? "settled" : "active");
      zones.set(id, zone);
      return false;
    });
  }

  for (const [id, chat] of chats) {
    const target = wanted(chat);
    const zone = zones.get(id)!;
    const parent =
      target && zones.get(target) === zone && canMove(parents, id, target) ? target : null;
    parents.set(id, parent);
    if (parent === null) roots[zone].push(id);
    else children.set(parent, [...(children.get(parent) ?? []), id]);
  }

  // A closed branch keeps the open chat's row, so the user can see where they are.
  const activePath = new Set<string>();
  for (let id = active; id && !activePath.has(id); id = parents.get(id) ?? null) activePath.add(id);
  const folded = new Set(tree.folded);
  const shownChildren = (id: string) =>
    (children.get(id) ?? []).filter((child) => !folded.has(id) || activePath.has(child));

  const rows: string[] = [];
  const walk = (id: string) => {
    rows.push(id);
    shownChildren(id).forEach(walk);
  };
  [...roots.main, ...roots.snoozed, ...roots.settled].forEach(walk);
  return { chats, sections, parents, children, folded, roots, rows, shownChildren };
}
export type BuiltChatTree = ReturnType<typeof buildChatTree>;
