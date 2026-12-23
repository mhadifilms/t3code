import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { makeThreadFixture } from "../test-fixtures";
import { buildChatTree, canMove, chatKey, type ChatSection } from "./chatTreeState";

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
  const under = (child: typeof a, parent: typeof a) => ({
    ...child,
    nestedUnder: { threadId: parent.id },
  });

  it("keeps the sidebar's order and lists children after their parent", () => {
    const { rows } = build([
      [a, "pinned"],
      [under(b, d), "active"],
      [c, "active"],
      [under(d, a), "active"],
    ]);
    expect(rows).toEqual(["a", "d", "b", "c"]);
  });

  it("leaves a settled child in Settled, so opening the shelf moves nothing above it", () => {
    const { tree } = build([
      [a, "active"],
      [under(b, a), "settled"],
      [c, "settled"],
      [under(d, c), "settled"],
    ]);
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
  });

  it("keeps the open chat's row when its branch is closed", () => {
    const tree = { folded: [chatKey(a)] };
    const listed = [
      [a, "active"],
      [under(b, a), "active"],
      [under(c, a), "active"],
    ] as const;
    expect(build(listed, { tree }).rows).toEqual(["a"]);
    expect(build(listed, { tree, active: chatKey(c) }).rows).toEqual(["a", "c"]);
  });

  it("follows a parent that moved to another machine", () => {
    const away = chat("a", { environmentId: EnvironmentId.make("elsewhere") });
    const { tree } = build(
      [
        [away, "active"],
        [under(b, a), "active"],
      ],
      { moved: new Map([[chatKey(a), chatKey(away)]]) },
    );
    expect(tree.parents.get(chatKey(b))).toBe(chatKey(away));
  });

  // Two machines can each accept one half of it.
  it("survives a cycle", () => {
    const { rows } = build([
      [under(a, b), "active"],
      [under(b, a), "active"],
    ]);
    expect([...rows].sort()).toEqual(["a", "b"]);
  });
});
