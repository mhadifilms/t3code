import { ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../test/render";
import { makeThreadFixture } from "../test-fixtures";
import { ChatTree } from "./ChatTree";
import { changeTree, chatKey } from "./chatTreeState";

it("opens a child, detaches it and lets the parent report the change", async () => {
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
  const report = vi.fn();
  changeTree(() => ({ enabled: true }));
  try {
    await using screen = await render(
      <ChatTree
        threads={[parent, child]}
        open={open}
        active={chatKey(parent)}
        renderRow={(chat) => (
          <li>
            <button onClick={() => open(chat)}>{chat.title}</button>
          </li>
        )}
        report={report}
      />,
    );
    const click = (name: string) => screen.getByRole("button", { name, exact: true }).click();
    await click("Release");
    expect(open).toHaveBeenCalledWith(parent);
    await click("Timing");
    expect(open).toHaveBeenCalledWith(child);
    await click("Manage Timing");
    await click("Move to top level");
    await click("Detached · Timing ↗");
    expect(report).toHaveBeenCalledWith(parent, child, false);
  } finally {
    changeTree(() => ({}));
  }
});
