import {
  PROJECT_ICON_COLORS,
  projectIconTintClassName,
  projectIconColorClassName,
} from "../projectIconColors";
import "./chatTree.css";
import { useState, type ReactNode } from "react";
import type { EnvironmentThreadShell as Chat } from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { ChevronDownIcon, MoreHorizontalIcon, ArrowUpLeftIcon } from "lucide-react";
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
  renderRow,
  report,
}: {
  threads: readonly Chat[];
  active: string | null;
  renderRow: (chat: Chat, parent: string | undefined, last: boolean) => ReactNode;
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
    if ((parents.get(id) ?? null) === p || !canMove(parents, id, p)) return;
    changeTree((t) => moveChat(t, id, parents.get(id) ?? null, p));
    setDrag(null);
    setOver(null);
    setMenu(null);
  };
  const row = (id: string, last: boolean): ReactNode => {
    const c = chats.get(id)!;
    const p = parents.get(id);
    const kids = (children.get(id) ?? []).filter((k) => expanded.has(k));
    const notes = (tree.notices?.[id] ?? []).filter((n) => chats.has(n.child));
    const toggle = () => {
      if (folded.has(id)) folded.delete(id);
      else folded.add(id);
      changeTree((t) => ({ ...t, folded: [...folded] }));
    };
    const grouped = kids.length > 0;
    const color =
      tree.colors?.[id] ??
      (["emerald", "blue", "rose", "violet", "amber", "cyan"] as const)[
        Array.from(id).reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 6
      ]!;
    const closed = folded.has(id);

    return (
      <li
        key={id}
        className={[
          "chat-branch",
          grouped && !p && "chat-family",
          grouped && !p && projectIconTintClassName(color),
          p && !last && grouped && "chat-through",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <div
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData("application/x-t3-chat", id);
            e.dataTransfer.effectAllowed = "move";
            setMenu(null);
            setDrag(id);
          }}
          onDragEnd={() => {
            setDrag(null);
            setOver(null);
          }}
          onDragOver={(e) => {
            if (drag && parents.get(drag) !== id && canMove(parents, drag, id)) {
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
          onDragLeave={(e) => {
            if (
              !(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) &&
              over === id
            )
              setOver(null);
          }}
          className={p ? "chat-line" : "chat-line chat-root"}
          data-target={over === id || undefined}
          data-moving={drag === id || undefined}
        >
          {grouped ? (
            <button
              className={"chat-toggle " + projectIconColorClassName(color)}
              aria-expanded={!closed}
              aria-label={closed ? "Expand" : "Collapse"}
              onClick={toggle}
            >
              <ChevronDownIcon size={14} />
            </button>
          ) : null}
          <ul className="min-w-0 flex-1">{renderRow(c, p ?? undefined, last)}</ul>
          {notes.length > 0 ? (
            <span title="Child changes" className="size-1.5 rounded-full bg-amber-500" />
          ) : null}
          {kids.length > 0 ? (
            <button onClick={toggle} className="min-w-5 pe-2 text-xs tabular-nums opacity-60">
              {kids.length}
            </button>
          ) : null}
          <button
            aria-label={"Manage " + c.title}
            className="chat-manage"
            aria-expanded={menu === id}
            onClick={() => setMenu(menu === id ? null : id)}
          >
            <MoreHorizontalIcon size={14} />
          </button>
        </div>
        {menu === id ? (
          <div
            className="mx-2 grid gap-3 rounded-md border bg-popover p-3 text-xs text-popover-foreground shadow-sm"
            onKeyDown={(e) => {
              if (e.key === "Escape") setMenu(null);
            }}
          >
            {grouped && !p ? (
              <div className="flex flex-wrap gap-1">
                {PROJECT_ICON_COLORS.map((item) => (
                  <button
                    key={item.value}
                    aria-label={"Color " + item.value}
                    aria-pressed={color === item.value}
                    className={
                      "size-4 rounded-full aria-pressed:ring-1 ring-offset-1 ring-offset-popover " +
                      item.swatchClassName
                    }
                    onClick={() =>
                      changeTree((t) => ({ ...t, colors: { ...t.colors, [id]: item.value } }))
                    }
                  />
                ))}
              </div>
            ) : null}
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
        {grouped ? (
          <div className="chat-fold" aria-hidden={closed} inert={closed}>
            <ul className="ms-5">{kids.map((k, i) => row(k, i === kids.length - 1))}</ul>
          </div>
        ) : null}
      </li>
    );
  };
  return (
    <li
      className="list-none relative"
      onKeyDown={(e) => {
        if (e.key === "Escape") setMenu(null);
      }}
    >
      {drag && parents.get(drag) ? (
        <div
          data-target={over === "root" || undefined}
          className="data-target:bg-accent data-target:border-primary sticky top-0 z-10 -mb-9 h-9 flex items-center gap-2 rounded border border-dashed bg-background p-2 text-xs"
          onDragOver={(e) => {
            e.preventDefault();
            setOver("root");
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
      <ul className="grid gap-1">
        {children
          .get(null)
          ?.filter((id) => expanded.has(id))
          .map((id) => row(id, true))}
      </ul>
      <button className="p-2 text-xs text-muted-foreground" onClick={() => setAll(!showAll)}>
        {showAll ? "Hide settled chats" : "Show settled chats"}
      </button>
    </li>
  );
}
