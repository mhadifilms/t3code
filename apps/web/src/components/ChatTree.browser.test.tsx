import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { ThreadId } from "@t3tools/contracts";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { act, render } from "../../test/render";
import { makeThreadFixture } from "../test-fixtures";
import { ChatTree } from "./ChatTree";
import { buildChatTree, changeTree, useChatTree } from "./chatTreeState";

it("opens a child, moves it by dragging, and leaves one that cannot move", async () => {
  const parent = makeThreadFixture({ title: "Release" });
  const child = makeThreadFixture({
    id: ThreadId.make("child"),
    title: "Timing",
    nestedUnder: { threadId: parent.id },
  });
  const run = makeThreadFixture({
    id: ThreadId.make("run"),
    title: "Review",
    lineage: {
      rootThreadId: parent.id,
      parentThreadId: parent.id,
      relationshipToParent: "subagent",
    },
  });
  const open = vi.fn();
  function Harness() {
    const [moved, setMoved] = useState<EnvironmentThreadShell>(child);
    const tree = buildChatTree({
      tree: useChatTree(),
      listed: [
        [parent, "active"],
        [moved, "active"],
      ],
      nested: [run],
      active: null,
    });
    return (
      <ul>
        <ChatTree
          tree={tree}
          roots={tree.roots.main}
          acceptsTopLevel
          canNest={(chat) => chat.id !== run.id}
          onNest={(chat, target) =>
            setMoved({ ...chat, nestedUnder: target && { threadId: target.id } })
          }
          renderRow={(chat, _section, row) => (
            <li>
              <button onClick={() => open(chat)}>
                {chat.title} {row.parent ? "nested" : "root"}
              </button>
            </li>
          )}
        />
      </ul>
    );
  }
  changeTree(() => ({ enabled: true }));
  try {
    await using screen = await render(<Harness />);
    const button = (name: string) => screen.getByRole("button", { name, exact: true });
    await button("Timing nested").click();
    expect(open).toHaveBeenCalledWith(child);

    const dataTransfer = new DataTransfer();
    const fire = (node: Element, type: string) =>
      act(
        () =>
          void node.dispatchEvent(
            new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }),
          ),
      );
    await fire(button("Review nested").element(), "dragstart");
    expect(screen.container.textContent).not.toContain("Move to top level");
    await fire(button("Review nested").element(), "dragend");

    await fire(button("Timing nested").element(), "dragstart");
    await fire(screen.getByText("Move to top level").element().parentElement!, "drop");
    await expect.element(button("Timing root")).toBeInTheDocument();
    await expect.element(button("Release root")).toBeInTheDocument();
  } finally {
    changeTree(() => ({}));
  }
});
