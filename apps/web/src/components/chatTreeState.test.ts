import { ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { makeThreadFixture } from "../test-fixtures";
import { buildChatTree, canMove, chatKey, type ChatSection, moveChat } from "./chatTreeState";

const chat = (id: string, overrides: Parameters<typeof makeThreadFixture>[0] = {}) =>
  makeThreadFixture({ id: ThreadId.make(id), title: id, ...overrides });
const agentRun = (id: string, parent: string, overrides = {}) =>
  chat(id, {
    lineage: {
      rootThreadId: ThreadId.make(parent),
      parentThreadId: ThreadId.make(parent),
      relationshipToParent: "subagent",
    },
    ...overrides,
  });

it("rejects moving a parent into its own descendants", () => {
  const parents = new Map([
    ["b", "a"],
    ["c", "b"],
  ]);
  expect(canMove(parents, "a", "c")).toBe(false);
  expect(canMove(parents, "a", "a")).toBe(false);
  expect(canMove(parents, "b", null)).toBe(true);
});

it("notes a move for both parents, and drops the note when the chat goes back first", () => {
  const moved = moveChat({ folded: ["b"] }, "child", "a", "b");
  expect(moved.notices).toEqual({
    a: [{ child: "child", added: false }],
    b: [{ child: "child", added: true }],
  });
  expect(moved.folded).toEqual([]);
  const detached = moveChat(moved, "child", "b", null);
  expect(detached.parents?.child).toBeNull();
  expect(detached.notices?.b).toEqual([]);
  expect(moveChat(detached, "child", null, "a").notices?.a).toEqual([]);
});

describe("buildChatTree", () => {
  const build = (
    listed: ReadonlyArray<readonly [ReturnType<typeof chat>, ChatSection]>,
    options: Partial<Parameters<typeof buildChatTree>[0]> = {},
  ) => {
    const tree = buildChatTree({ tree: {}, listed, nested: [], active: null, ...options });
    return { tree, rows: tree.rows.map((id) => tree.chats.get(id)!.title) };
  };
  const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => chat(id)) as [
    ReturnType<typeof chat>,
    ReturnType<typeof chat>,
    ReturnType<typeof chat>,
    ReturnType<typeof chat>,
  ];
  const under = (child: typeof a, parent: typeof a) => ({ [chatKey(child)]: chatKey(parent) });

  it("keeps the sidebar's order and lists children after their parent", () => {
    const { rows } = build(
      [
        [a, "pinned"],
        [b, "active"],
        [c, "active"],
        [d, "active"],
      ],
      { tree: { parents: { ...under(d, a), ...under(b, d) } } },
    );
    expect(rows).toEqual(["a", "d", "b", "c"]);
  });

  it("leaves a settled child in Settled, so opening the shelf moves nothing above it", () => {
    const parents = { ...under(b, a), ...under(d, c) };
    const { tree } = build(
      [
        [a, "active"],
        [b, "settled"],
        [c, "settled"],
        [d, "settled"],
      ],
      { tree: { parents } },
    );
    expect(tree.roots).toEqual({
      main: [chatKey(a)],
      snoozed: [],
      settled: [chatKey(b), chatKey(c)],
    });
    expect(tree.parents.get(chatKey(d))).toBe(chatKey(c));
  });

  it("puts agent runs under a listed parent and hides them with it", () => {
    const run = agentRun("run", "a");
    const deeper = agentRun("deeper", "run");
    const finished = agentRun("finished", "a", { settledOverride: "settled" });
    const nested = [deeper, finished, run];
    expect(build([[a, "active"]], { nested }).rows).toEqual(["a", "run", "deeper"]);
    expect(build([[b, "active"]], { nested }).rows).toEqual(["b"]);
    expect(
      build([[a, "active"]], { nested, tree: { parents: { [chatKey(run)]: null } } }).rows,
    ).toEqual(["a", "run", "deeper"]);
  });

  it("keeps the open chat's row when its branch is closed", () => {
    const tree = { parents: { ...under(b, a), ...under(c, a) }, folded: [chatKey(a)] };
    const listed = [
      [a, "active"],
      [b, "active"],
      [c, "active"],
    ] as const;
    expect(build(listed, { tree }).rows).toEqual(["a"]);
    expect(build(listed, { tree, active: chatKey(c) }).rows).toEqual(["a", "c"]);
  });

  it("survives a saved cycle", () => {
    const { rows } = build(
      [
        [a, "active"],
        [b, "active"],
      ],
      { tree: { parents: { ...under(a, b), ...under(b, a) } } },
    );
    expect([...rows].sort()).toEqual(["a", "b"]);
  });
});
