import { expect, it } from "vite-plus/test";
import { canMove, moveChat } from "./chatTreeState";
it("rejects moving a parent into its own descendants", () => {
  const parents = new Map([
    ["b", "a"],
    ["c", "b"],
  ]);
  expect(canMove(parents, "a", "c")).toBe(false);
  expect(canMove(parents, "a", "a")).toBe(false);
  expect(canMove(parents, "b", null)).toBe(true);
});
it("notifies both parents and keeps a detached native child at top level", () => {
  const moved = moveChat({ folded: ["b"] }, "child", "a", "b");
  expect(moved.notices).toEqual({
    a: [{ child: "child", added: false }],
    b: [{ child: "child", added: true }],
  });
  expect(moved.folded).toEqual([]);
  const detached = moveChat(moved, "child", "b", null);
  expect(detached.parents?.child).toBeNull();
  expect(detached.notices?.b).toEqual([{ child: "child", added: false }]);
});
