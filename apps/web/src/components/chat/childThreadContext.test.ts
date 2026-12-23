import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { expect, it } from "vite-plus/test";
import { childThreadContext } from "./childThreadContext";

const ref = (environment: string, id: string) =>
  scopeThreadRef(EnvironmentId.make(environment), ThreadId.make(id));

it("describes the parent's child changes and keeps the ones it cannot name yet", () => {
  const added = { child: scopedThreadKey(ref("here", "crop")), added: true };
  const removed = { child: scopedThreadKey(ref("away", "mix")), added: false };
  const unloaded = { child: scopedThreadKey(ref("here", "unloaded")), added: true };
  const result = childThreadContext({
    changes: [added, removed, unloaded],
    titleOf: ({ threadId }) => (threadId === "unloaded" ? null : `Chat ${threadId}`),
    canRead: ({ environmentId }) => environmentId === "here",
  });
  // Only a chat its agent can open says where it is; the other goes by name.
  expect(result.childThreads).toEqual([
    { title: "Chat crop", added: true, ref: ref("here", "crop") },
    { title: "Chat mix", added: false },
  ]);
  expect(result.told).toEqual([added, removed]);
});
