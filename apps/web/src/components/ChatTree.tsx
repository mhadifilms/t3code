import { useState, type ReactNode } from "react";
import type { EnvironmentThreadShell as Chat } from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  MoreHorizontalIcon,
  ArrowUpLeftIcon,
  MessageSquareIcon,
  LoaderCircleIcon,
} from "lucide-react";
import {
  useChatTree,
  chatKey,
  originalParent,
  canMove,
  changeTree,
  moveChat,
} from "./chatTreeState";

export function ChatTree({
  threads,
  active,
  open,
  report,
}: {
  threads: readonly Chat[];
  active: string | null;
  open: (chat: Chat) => void;
  report: (parent: Chat, child: Chat, added: boolean) => void;
}) {
  const tree = useChatTree();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [showAll, setAll] = useState(false);
  const chats = new Map(
    threads.filter((c) => c.archivedAt === null).map((c) => [chatKey(c), c] as const),
  );
  const parents = new Map<string, string | null>();
  const children = new Map<string | null, string[]>();
  const expanded = new Set<string>();
  const folded = new Set(tree.folded);
  const list = [...chats.keys()].sort((a, b) =>
    String(chats.get(b)?.updatedAt).localeCompare(String(chats.get(a)?.updatedAt)),
  );
  for (const id of list) {
    const c = chats.get(id)!;
    const target = tree.parents?.[id] === undefined ? originalParent(c) : tree.parents[id];
    const p = target && chats.has(target) && canMove(parents, id, target) ? target : null;
    parents.set(id, p);
    const group = children.get(p) ?? [];
    group.push(id);
    children.set(p, group);
  }
  for (const id of list) {
    const c = chats.get(id)!;
    if (!showAll && c.settledOverride === "settled" && id !== active && !isThreadWorking(c))
      continue;
    for (let k: string | null = id; k && !expanded.has(k); k = parents.get(k) ?? null)
      expanded.add(k);
  }
  const move = (id: string, p: string | null) => {
    if (!canMove(parents, id, p)) return;
    changeTree((t) => moveChat(t, id, parents.get(id) ?? null, p));
    setDrag(null);
    setOver(null);
    setMenu(null);
  };
  const row = (id: string, level: number): ReactNode => {
    const c = chats.get(id)!;
    const p = parents.get(id);
    const kids = (children.get(id) ?? []).filter((k) => expanded.has(k));
    const notes = (tree.notices?.[id] ?? []).filter((n) => chats.has(n.child));
    const toggle = () => {
      if (folded.has(id)) folded.delete(id);
      else folded.add(id);
      changeTree((t) => ({ ...t, folded: [...folded] }));
    };
    const Chevron = folded.has(id) ? ChevronRightIcon : ChevronDownIcon;
    return (
      <li key={id}>
        <div
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData("application/x-t3-chat", id);
            setDrag(id);
          }}
          onDragEnd={() => {
            setDrag(null);
            setOver(null);
          }}
          onDragOver={(e) => {
            if (drag && canMove(parents, drag, id)) {
              e.preventDefault();
              setOver(id);
            }
          }}
          onDrop={(e) => {
            if (drag) {
              e.preventDefault();
              move(drag, id);
            }
          }}
          style={{ paddingInlineStart: 4 + Math.min(level, 6) * 14 }}
          className={
            "group flex h-8 items-center gap-1 rounded-md pr-1 text-sm hover:bg-sidebar-row-hover " +
            (over === id
              ? "ring-1 ring-primary bg-accent"
              : active === id
                ? "bg-sidebar-accent"
                : "")
          }
        >
          {kids.length ? (
            <button aria-label={folded.has(id) ? "Expand" : "Collapse"} onClick={toggle}>
              <Chevron size={15} />
            </button>
          ) : (
            <span className="w-[15px]" />
          )}
          <button
            onClick={() => open(c)}
            title={c.title}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            {isThreadWorking(c) ? (
              <LoaderCircleIcon className="size-3.5 shrink-0 animate-spin text-primary" />
            ) : (
              <MessageSquareIcon className="size-3.5 shrink-0 opacity-55" />
            )}
            <span className="truncate">{c.title}</span>
          </button>
          {notes.length > 0 ? (
            <span title="Child changes" className="size-1.5 rounded-full bg-amber-500" />
          ) : null}
          {kids.length > 0 ? (
            <button onClick={toggle} className="text-xs opacity-60">
              {kids.length}
            </button>
          ) : null}
          <button
            aria-label={"Manage " + c.title}
            className="p-1 opacity-50 hover:opacity-100"
            onClick={() => setMenu(menu === id ? null : id)}
          >
            <MoreHorizontalIcon size={14} />
          </button>
        </div>
        {menu === id ? (
          <div className="mx-2 grid gap-2 rounded-md border p-2 text-xs">
            {p ? (
              <>
                <button onClick={() => move(id, null)}>Move to top level</button>
                <button
                  onClick={() => {
                    report(chats.get(p)!, c, true);
                    setMenu(null);
                  }}
                >
                  Add to parent draft
                </button>
              </>
            ) : null}
            <select
              aria-label="Move under"
              value=""
              className="w-full bg-background"
              onChange={(e) => move(id, e.target.value)}
            >
              <option disabled value="">
                Move under…
              </option>
              {list
                .filter((k) => k !== p && canMove(parents, id, k))
                .map((k) => (
                  <option key={k} value={k}>
                    {chats.get(k)?.title}
                  </option>
                ))}
            </select>
            {c.lineage.relationshipToParent === "subagent" ? (
              <span>Provider controls remain with the original chat.</span>
            ) : null}
          </div>
        ) : null}
        {active === id && notes.length > 0 ? (
          <div className="mx-2 my-1 grid gap-1 rounded bg-muted p-2 text-xs">
            {notes.map((n) => (
              <button
                className="truncate text-left"
                title="Add update to draft"
                key={n.child}
                onClick={() => report(c, chats.get(n.child)!, n.added)}
              >
                {n.added ? "Added" : "Detached"} · {chats.get(n.child)?.title} ↗
              </button>
            ))}
            <button
              className="text-right opacity-65"
              onClick={() => changeTree((t) => ({ ...t, notices: { ...t.notices, [id]: [] } }))}
            >
              Dismiss
            </button>
          </div>
        ) : null}
        {!folded.has(id) && kids.length > 0 ? <ul>{kids.map((k) => row(k, level + 1))}</ul> : null}
      </li>
    );
  };
  return (
    <div className="px-1 py-2">
      {drag ? (
        <div
          className="sticky top-0 z-10 flex items-center gap-2 rounded border border-dashed bg-background p-2 text-xs"
          onDragOver={(e) => {
            e.preventDefault();
            setOver(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            move(drag, null);
          }}
        >
          <ArrowUpLeftIcon size={14} />
          Move to top level
        </div>
      ) : null}
      <ul>
        {children
          .get(null)
          ?.filter((id) => expanded.has(id))
          .map((id) => row(id, 0))}
      </ul>
      <button className="p-2 text-xs text-muted-foreground" onClick={() => setAll(!showAll)}>
        {showAll ? "Hide settled chats" : "Show settled chats"}
      </button>
    </div>
  );
}
