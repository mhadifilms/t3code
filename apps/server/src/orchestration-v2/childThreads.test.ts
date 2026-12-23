import { assert, it } from "@effect/vitest";
import {
  CommandId,
  EnvironmentId,
  EventId,
  MessageId,
  type OrchestrationV2Command,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2Run,
  type OrchestrationV2ThreadReference,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { CodexProviderCapabilities } from "./Adapters/CodexAdapterSupport.ts";
import * as EventSink from "./EventSink.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";

const instanceId = ProviderInstanceId.make("codex");
const adapter = {
  instanceId,
  driver: ProviderDriverKind.make("codex"),
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
  openSession: () => Effect.die("No provider process needed to move threads"),
} as ProviderAdapter.ProviderAdapter["Service"];
const layerDatabase = SqlitePersistence.layerMemory;
const layerTest = Layer.mergeAll(
  layerDatabase,
  ProviderReplayHarness.layerWithRegistry(
    { name: "child-threads" },
    ProviderAdapterRegistry.layerFromAdapters([adapter]),
    { databaseLayer: layerDatabase, runEffectWorker: false },
  ),
);

const creation = { createdBy: "user", creationSource: "web" } as const;

/** Omits from each command by itself, so each keeps its own fields. */
type WithoutCommandId<Command> = Command extends unknown ? Omit<Command, "commandId"> : never;

/** Threads and commands of one test, whose ids start with `name`. */
const scenario = Effect.fnUntraced(function* (name: string) {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const sink = yield* EventSink.EventSinkV2;
  let count = 0;
  const next = () => `${name}:${++count}`;
  const id = (key: string) => ThreadId.make(`${name}:thread:${key}`);
  const dispatch = (command: WithoutCommandId<OrchestrationV2Command>) =>
    orchestrator.dispatch({ ...command, commandId: CommandId.make(next()) });
  const write = (event: Omit<OrchestrationV2DomainEvent, "id" | "occurredAt">) =>
    Effect.gen(function* () {
      const key = next();
      yield* sink.write({
        commandId: CommandId.make(key),
        events: [
          {
            ...event,
            id: EventId.make(key),
            occurredAt: yield* DateTime.now,
          } as OrchestrationV2DomainEvent,
        ],
      });
    });
  const read = (key: string) => orchestrator.getThreadProjection(id(key));
  const create = (key: string) =>
    dispatch({
      ...creation,
      type: "thread.create",
      threadId: id(key),
      projectId: ProjectId.make("project:child-threads"),
      title: key,
      modelSelection: { instanceId, model: "gpt-5.4" },
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
    });
  const nest = (key: string, parent: string | OrchestrationV2ThreadReference | null) =>
    dispatch({
      type: "thread.nest",
      threadId: id(key),
      parent: typeof parent === "string" ? { threadId: id(parent) } : parent,
    });
  const fork = Effect.fnUntraced(function* (from: string, to: string, sideChat: boolean) {
    const [run] = (yield* read(from)).runs;
    yield* dispatch({
      ...creation,
      type: "thread.fork",
      sourceThreadId: id(from),
      targetThreadId: id(to),
      sourcePoint: { type: "run", runId: run!.id },
      title: to,
      ...(sideChat ? { sideChat } : {}),
    });
  });
  /** Sends a message, ends its run as `status`, and returns what the agent was told with it. */
  const send = Effect.fnUntraced(function* (
    key: string,
    options: { readonly status?: OrchestrationV2Run["status"]; readonly text?: string } = {},
  ) {
    const messageId = MessageId.make(next());
    yield* dispatch({
      ...creation,
      type: "message.dispatch",
      threadId: id(key),
      messageId,
      text: options.text ?? "Continue",
      attachments: [],
      // A client cannot tell the agent about threads that did not move.
      context: {
        version: 1,
        records: [],
        childThreads: [{ title: "Forged", added: true, threadId: id("forged") }],
      },
      dispatchMode: { type: "defer_start" },
    });
    const { messages, runs } = yield* read(key);
    const run = runs.find((candidate) => candidate.userMessageId === messageId)!;
    yield* write({
      type: "run.updated",
      threadId: run.threadId,
      runId: run.id,
      providerInstanceId: instanceId,
      payload: {
        ...run,
        status: options.status ?? "completed",
        completedAt: yield* DateTime.now,
      },
    });
    const context = messages.find((message) => message.id === messageId)?.context;
    return {
      childThreads: context?.childThreads?.map(({ title, added }) => [title, added]) ?? [],
      leftSideChat: context?.leftSideChat === true,
    };
  });
  const rows = (key: string) =>
    Effect.map(read(key), ({ visibleTurnItems }) =>
      visibleTurnItems.flatMap(({ item }) =>
        item.type === "child_thread" && item.status !== "cancelled"
          ? [[item.title, item.change]]
          : [],
      ),
    );
  return { id, dispatch, write, read, create, nest, fork, send, rows };
});

const quiet = { childThreads: [], leftSideChat: false };

it.layer(layerTest)("child threads", (it) => {
  it.effect("shows a move in the parent's chat and tells its agent once", () =>
    Effect.gen(function* () {
      const { id, create, nest, read, rows, send } = yield* scenario("told");
      for (const key of ["parent", "other", "child"]) yield* create(key);
      assert.deepEqual(yield* send("parent"), quiet);

      yield* nest("child", "parent");
      // Nobody wrote in it, so there is nothing to read yet.
      assert.deepEqual(yield* send("parent"), quiet);
      assert.deepEqual(yield* send("child"), quiet);
      assert.deepEqual((yield* read("child")).thread.nestedUnder, { threadId: id("parent") });
      assert.deepEqual(yield* rows("parent"), [["child", "added"]]);
      // An account command gets no news, and leaves it for the next message.
      assert.deepEqual(yield* send("parent", { text: "/compact" }), quiet);
      const added = { ...quiet, childThreads: [["child", true]] };
      assert.deepEqual(yield* send("parent"), added);
      assert.deepEqual(yield* send("parent"), quiet);

      yield* nest("child", "other");
      assert.deepEqual(yield* rows("parent"), [
        ["child", "added"],
        ["child", "removed"],
      ]);
      assert.deepEqual(yield* rows("other"), [["child", "added"]]);
      assert.deepEqual(yield* send("parent"), { ...quiet, childThreads: [["child", false]] });
      assert.deepEqual(yield* send("other"), added);
    }),
  );

  it.effect("tells the agent again when the message that said so did not reach it", () =>
    Effect.gen(function* () {
      const { create, nest, send } = yield* scenario("again");
      for (const key of ["parent", "child"]) yield* create(key);
      yield* send("child");
      yield* nest("child", "parent");
      const added = { ...quiet, childThreads: [["child", true]] };
      for (const status of ["cancelled", "failed", "rolled_back", "completed"] as const) {
        assert.deepEqual(yield* send("parent", { status }), added);
      }
      assert.deepEqual(yield* send("parent"), quiet);
    }),
  );

  it.effect("leaves nothing of a move undone before the agent heard", () =>
    Effect.gen(function* () {
      const { create, nest, rows, send } = yield* scenario("undone");
      for (const key of ["parent", "child"]) yield* create(key);
      yield* send("child");
      yield* nest("child", "parent");
      yield* nest("child", null);
      assert.deepEqual(yield* rows("parent"), []);
      assert.deepEqual(yield* send("parent"), quiet);

      yield* nest("child", "parent");
      yield* send("parent");
      yield* nest("child", null);
      yield* nest("child", "parent");
      assert.deepEqual(yield* rows("parent"), [["child", "added"]]);
      assert.deepEqual(yield* send("parent"), quiet);
    }),
  );

  it.effect("refuses a move that would make a loop", () =>
    Effect.gen(function* () {
      const { create, nest } = yield* scenario("loop");
      for (const key of ["a", "b", "c"]) yield* create(key);
      yield* nest("b", "a");
      yield* nest("c", "b");
      for (const parent of ["a", "c"]) {
        const refused = yield* Effect.flip(nest("a", parent));
        assert.instanceOf(refused, Orchestrator.OrchestratorDispatchError);
      }
      yield* nest("c", null);
      yield* nest("a", "c");
    }),
  );

  it.effect("keeps a side chat in the tree, and its context when it becomes its own thread", () =>
    Effect.gen(function* () {
      const { id, create, fork, nest, read, rows, send, write } = yield* scenario("side");
      yield* create("parent");
      yield* send("parent");
      yield* fork("parent", "side", true);
      assert.deepEqual(yield* rows("parent"), [["side", "added"]]);
      assert.deepEqual(yield* send("parent"), quiet);

      yield* send("side");
      const [transfer] = (yield* read("side")).contextTransfers;
      yield* write({
        type: "context-transfer.updated",
        threadId: id("side"),
        payload: { ...transfer!, status: "pending" },
      });
      const early = yield* Effect.flip(nest("side", null));
      assert.instanceOf(early, Orchestrator.OrchestratorDispatchError);
      yield* write({
        type: "context-transfer.updated",
        threadId: id("side"),
        payload: { ...transfer!, status: "consumed" },
      });
      assert.deepEqual(yield* send("parent"), { ...quiet, childThreads: [["side", true]] });

      yield* nest("side", null);
      const { thread } = yield* read("side");
      assert.isUndefined(thread.lineage.sideChat);
      assert.equal(thread.lineage.sideChatContextThreadId, id("parent"));
      assert.deepEqual(yield* send("side"), { ...quiet, leftSideChat: true });
      assert.deepEqual(yield* send("side"), quiet);
      assert.deepEqual(yield* send("parent"), { ...quiet, childThreads: [["side", false]] });
    }),
  );

  it.effect("keeps a fork beside its source, and takes a deleted child out", () =>
    Effect.gen(function* () {
      const { id, create, dispatch, fork, nest, read, rows, send } = yield* scenario("fork");
      for (const key of ["parent", "child"]) yield* create(key);
      yield* send("child");
      yield* nest("child", "parent");
      yield* fork("child", "copy", false);
      assert.deepEqual((yield* read("copy")).thread.nestedUnder, { threadId: id("parent") });
      yield* send("parent");
      yield* dispatch({ type: "thread.delete", threadId: id("child") });
      assert.deepEqual(yield* rows("parent"), [
        ["child", "added"],
        ["copy", "added"],
        ["child", "removed"],
      ]);
      assert.deepEqual(yield* send("parent"), { ...quiet, childThreads: [["child", false]] });
    }),
  );

  it.effect("tells the agent about a child on another machine", () =>
    Effect.gen(function* () {
      const { id, create, dispatch, nest, read, rows, send } = yield* scenario("remote");
      for (const key of ["parent", "child"]) yield* create(key);
      const environmentId = EnvironmentId.make("environment:laptop");
      const child = { threadId: id("there"), environmentId, title: "There" };
      const set = (nested: boolean) =>
        dispatch({ type: "thread.remote-child.set", threadId: id("parent"), child, nested });
      // It never heard of this child, so nothing changed here.
      yield* set(false);
      assert.deepEqual(yield* rows("parent"), []);
      yield* set(true);
      yield* set(true);
      assert.deepEqual(yield* rows("parent"), [["There", "added"]]);
      assert.deepEqual(yield* send("parent"), { ...quiet, childThreads: [["There", true]] });

      const parent = { threadId: id("elsewhere"), environmentId };
      yield* nest("child", parent);
      assert.deepEqual((yield* read("child")).thread.nestedUnder, parent);
    }),
  );
});
