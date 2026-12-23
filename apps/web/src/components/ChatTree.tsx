import { useGT } from "gt-react";
import { useState, type ReactNode } from "react";
import type { EnvironmentThreadShell as Chat } from "@t3tools/client-runtime/state/models";
import { cn } from "~/lib/utils";
import { projectIconTintClassName } from "../projectIconColors";
import { useUiStateStore } from "../uiStateStore";
import {
  type BuiltChatTree,
  canMove,
  chatColor,
  type ChatSection,
  useChatTree,
} from "./chatTreeState";
import { resolveHeadingStatus } from "./sidebar/SidebarThreadGroup";

/** What a tree row adds to the native row it draws. */
export interface ChatTreeRow {
  readonly parent: string | undefined;
  /** The last child ends the connector line. */
  readonly last: boolean;
  readonly childCount: number;
  readonly collapsed: boolean;
  /** Whether children are listed below. A closed branch can still list the open chat. */
  readonly connects: boolean;
  /** The most urgent status among the chats a closed branch hides. */
  readonly status: ReturnType<typeof resolveHeadingStatus>;
}

/** The chats of one sidebar section, nested. Rows are the sidebar's own. */
export function ChatTree({
  tree,
  roots,
  acceptsTopLevel = false,
  canNest,
  onNest,
  renderRow,
}: {
  tree: BuiltChatTree;
  roots: readonly string[];
  /** Shows a place to drop a child that should stand on its own. */
  acceptsTopLevel?: boolean;
  canNest: (chat: Chat, parent: Chat | null) => boolean;
  onNest: (chat: Chat, parent: Chat | null) => void;
  renderRow: (chat: Chat, section: ChatSection, row: ChatTreeRow) => ReactNode;
}) {
  const gt = useGT();
  const saved = useChatTree();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const { chats, sections, parents, children, folded, shownChildren } = tree;
  const lastVisited = useUiStateStore((state) =>
    folded.size > 0 ? state.threadLastVisitedAtById : null,
  );

  const endDrag = () => {
    setDrag(null);
    setOver(null);
  };
  const chatAt = (id: string | null) => (id === null ? null : (chats.get(id) ?? null));
  const accepts = (target: string | null) => {
    const chat = chatAt(drag);
    return (
      chat !== null &&
      (parents.get(drag!) ?? null) !== target &&
      canMove(parents, drag!, target) &&
      canNest(chat, chatAt(target))
    );
  };
  const drop = (target: string | null) => {
    const chat = chatAt(drag);
    if (chat !== null && accepts(target)) onNest(chat, chatAt(target));
    endDrag();
  };
  const descendants = (id: string): string[] =>
    (children.get(id) ?? []).flatMap((child) => [child, ...descendants(child)]);
  const rows = new Set(tree.rows);
  const hiddenStatus = (id: string, visited: Readonly<Record<string, string>>) =>
    resolveHeadingStatus(
      descendants(id).flatMap((child) => (rows.has(child) ? [] : [chats.get(child)!])),
      visited,
    );

  const branch = (id: string, last: boolean): ReactNode => {
    const parent = parents.get(id) ?? undefined;
    const all = children.get(id) ?? [];
    const collapsed = folded.has(id);
    const shown = shownChildren(id);
    // Closing animates, so the children stay mounted unless the open chat keeps its own row.
    const mounted = shown.length > 0 ? shown : all;
    return (
      <li
        key={id}
        className={cn(
          "relative min-w-0 list-none",
          all.length > 0 &&
            !parent && [
              "isolate before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:rounded-md",
              projectIconTintClassName(chatColor(saved, id)),
            ],
        )}
      >
        <div
          data-testid="chat-tree-line"
          className="relative transition-opacity data-moving:opacity-45 data-target:**:data-sidebar-row:bg-primary/10 data-target:**:data-sidebar-row:inset-ring data-target:**:data-sidebar-row:inset-ring-primary/70 motion-reduce:transition-none"
          draggable={canNest(chats.get(id)!, null)}
          data-target={(over === id && accepts(id)) || undefined}
          data-moving={drag === id || undefined}
          onDragStart={(event) => {
            // Renaming selects text with the same gesture.
            if (event.currentTarget.querySelector("input")) {
              event.preventDefault();
              return;
            }
            event.dataTransfer.setData("application/x-t3-chat", id);
            event.dataTransfer.effectAllowed = "move";
            setDrag(id);
          }}
          onDragEnd={endDrag}
          onDragOver={(event) => {
            if (!accepts(id)) return;
            event.preventDefault();
            if (over !== id) setOver(id);
          }}
          onDragLeave={(event) => {
            const next = event.relatedTarget;
            if (over === id && !(next instanceof Node && event.currentTarget.contains(next)))
              setOver(null);
          }}
          onDrop={(event) => {
            if (drag === null) return;
            event.preventDefault();
            drop(id);
          }}
        >
          <ul role="presentation" className="min-w-0">
            {renderRow(chats.get(id)!, sections.get(id)!, {
              parent,
              last,
              childCount: all.length,
              collapsed,
              connects: shown.length > 0,
              status: collapsed && lastVisited ? hiddenStatus(id, lastVisited) : null,
            })}
          </ul>
        </div>
        {all.length > 0 ? (
          <div
            data-testid="chat-tree-children"
            className={cn(
              // `grid-cols-1` has a zero minimum, so a long title truncates instead of
              // stretching every nested row past the sidebar.
              "relative grid grid-cols-1 transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
              shown.length > 0 ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0",
              parent && "ms-5",
              // A branch with siblings below it carries its parent's line past its own children.
              parent &&
                !last &&
                "before:absolute before:inset-y-0 before:-start-2 before:border-s before:border-sidebar-foreground before:opacity-20",
            )}
            aria-hidden={shown.length === 0}
            inert={shown.length === 0}
          >
            <ul
              role="presentation"
              // The first connector starts 1px above its row, inside the clipped list.
              className={cn(
                "flex min-h-0 flex-col gap-px overflow-hidden",
                shown.length > 0 && "pt-px",
              )}
            >
              {mounted.map((child, index) => branch(child, index === mounted.length - 1))}
            </ul>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <>
      {roots.map((id) => branch(id, true))}
      {acceptsTopLevel && accepts(null) ? (
        // Pinned to the end of the list, so starting a drag never moves a row under the pointer.
        <li
          className="sticky bottom-0 z-10 list-none rounded-md bg-sidebar"
          onDragOver={(event) => {
            event.preventDefault();
            if (over !== "top") setOver("top");
          }}
          onDragLeave={() => setOver(null)}
          onDrop={(event) => {
            event.preventDefault();
            drop(null);
          }}
        >
          <div
            className={cn(
              "pointer-events-none flex h-9 items-center justify-center rounded-md border border-dashed border-sidebar-foreground/25 text-xs text-sidebar-foreground/80",
              over === "top" && "border-primary/40 bg-primary/5 text-primary",
            )}
          >
            {gt`Move to top level`}
          </div>
        </li>
      ) : null}
    </>
  );
}
