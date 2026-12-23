import type {
  ChildThreadChange,
  OrchestrationV2ThreadReference,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts";

type ChildThreadItem = Extract<OrchestrationV2TurnItem, { readonly type: "child_thread" }>;

const childKey = (child: OrchestrationV2ThreadReference) =>
  `${child.environmentId ?? ""}:${child.threadId}`;

/** Each child's latest change that stands. `items` are in timeline order. */
const latestChildChanges = (items: ReadonlyArray<OrchestrationV2TurnItem>) => {
  const latest = new Map<string, ChildThreadItem>();
  for (const item of items) {
    if (item.type === "child_thread" && item.status !== "cancelled") {
      latest.set(childKey(item.child), item);
    }
  }
  return latest;
};

export const latestChildChange = (
  items: ReadonlyArray<OrchestrationV2TurnItem>,
  child: OrchestrationV2ThreadReference,
) => latestChildChanges(items).get(childKey(child));

/**
 * The changes the agent has not heard of: the timeline's children against `told`, everything its
 * messages said so far. Comparing the two needs no delivery state, so a rewound, cancelled or
 * failed message puts its news back by itself.
 */
export const untoldChildChanges = (
  items: ReadonlyArray<OrchestrationV2TurnItem>,
  told: ReadonlyArray<ChildThreadChange>,
): ReadonlyArray<ChildThreadItem> => {
  const known = new Map(told.map((change) => [childKey(change), change.added]));
  return [...latestChildChanges(items)].flatMap(([key, item]) =>
    (item.change === "added") === (known.get(key) ?? false) ? [] : [item],
  );
};
