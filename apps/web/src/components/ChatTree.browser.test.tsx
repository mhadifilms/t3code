import { ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { act, render } from "../../test/render";
import { makeThreadFixture } from "../test-fixtures";
import { ChatTree } from "./ChatTree";
import { buildChatTree, changeTree, chatKey, useChatTree } from "./chatTreeState";

it("opens a child, moves it to the top level by dragging, and adds no controls of its own", async () => {
  const parent = makeThreadFixture({ title: "Release" });
  const child = makeThreadFixture({
    id: ThreadId.make("child"),
    title: "Timing",
    lineage: {
      rootThreadId: parent.id,
      parentThreadId: parent.id,
      relationshipToParent: "subagent",
    },
  });
  const open = vi.fn();
  function Harness() {
    const tree = buildChatTree({
      tree: useChatTree(),
      listed: [[parent, "active"]],
      nested: [child],
      active: null,
    });
    return (
      <ul>
        <ChatTree
          tree={tree}
          roots={tree.roots.main}
          acceptsTopLevel
          renderRow={(chat, _section, row) => (
            <li>
              <button onClick={() => open(chat)}>
                {chat.title} {row.childCount} {row.parent ? "nested" : "root"}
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
    await button("Timing 0 nested").click();
    expect(open).toHaveBeenCalledWith(child);

    const dataTransfer = new DataTransfer();
    const fire = (node: Element, type: string) =>
      act(
        () =>
          void node.dispatchEvent(
            new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }),
          ),
      );
    expect(screen.container.textContent).not.toContain("Move to top level");
    await fire(button("Timing 0 nested").element(), "dragstart");
    await fire(screen.getByText("Move to top level").element().parentElement!, "drop");
    await expect.element(button("Timing 0 root")).toBeInTheDocument();
    await expect.element(button("Release 0 root")).toBeInTheDocument();
    // The parent's agent hears of the change with its next message, not through the list.
    expect(screen.container.querySelectorAll("button")).toHaveLength(2);
    expect(JSON.parse(localStorage.getItem("t3.labs.chatTree.v1")!).notices).toEqual({
      [chatKey(parent)]: [{ child: chatKey(child), added: false }],
    });
  } finally {
    changeTree(() => ({}));
  }
});
