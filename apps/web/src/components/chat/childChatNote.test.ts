import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { mSource } from "gt-react";
import { expect, it } from "vite-plus/test";
import { childChatNote } from "./childChatNote";

const key = (environment: string, id: string) =>
  scopedThreadKey(scopeThreadRef(EnvironmentId.make(environment), ThreadId.make(id)));
const note = (text: string, changes: Parameters<typeof childChatNote>[0]["changes"]) =>
  childChatNote(
    {
      text,
      changes,
      titleOf: (ref) => (ref.threadId === "gone" ? null : `Chat ${ref.threadId}`),
      canRead: (ref) => ref.environmentId === "here",
    },
    mSource,
  );

it("adds the parent's child changes below the user's message", () => {
  const added = { child: key("here", "crop"), added: true };
  const removed = { child: key("away", "mix"), added: false };
  const result = note("Status?", [added, removed, { child: key("here", "gone"), added: true }]);
  expect(result?.text).toMatch(
    /^Status\?\n\nAdded child chats: .*crop.*\nRemoved child chats: "Chat mix"$/,
  );
  // Only a chat its agent can open becomes a reference; the other goes by name.
  expect(result?.contexts.map((record) => record.threadId)).toEqual(["crop"]);
  expect(result?.told).toEqual([added, removed]);
});

it("leaves empty messages, slash commands and unchanged branches alone", () => {
  const changes = [{ child: key("here", "crop"), added: true }];
  expect(note("", changes)).toBeNull();
  expect(note("/compact", changes)).toBeNull();
  expect(note("Status?", [])).toBeNull();
});
