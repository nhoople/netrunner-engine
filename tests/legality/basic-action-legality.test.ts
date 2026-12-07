import { moveCard } from "../../src/state/zones.js";
import { setZone } from "../helpers/setup.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyIntent,
  assertPinnedTag,
  crDataPresent,
  createGame,
  queryLegality,
} from "../../src/index.js";
import type { Action } from "../../src/state/types/actions.js";
import type { GameState } from "../../src/state/types/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run `npm run fetch-cr` before tests.");
  assertPinnedTag("v26.03");
});

function must(state: GameState, action: Action): GameState {
  const applied = applyIntent(state, action);
  if (!applied.ok) throw new Error(applied.error);
  return applied.state;
}

function toCorpTakeAction(state: GameState): GameState {
  let current = state;
  while (
    current.timingKey === "opening.corpMulligan" ||
    current.timingKey === "opening.runnerMulligan"
  ) {
    current = must(current, { type: "keep_starting_hand" });
  }
  for (let i = 0; i < 8 && current.timingKey !== "corp.takeAction"; i++) {
    current = must(current, { type: "pass_window" });
  }
  return current;
}

function ofType<T extends Action["type"]>(
  state: GameState,
  type: T,
): Extract<Action, { type: T }>[] {
  return queryLegality(state)
    .legal.map((entry) => entry.action)
    .filter(
      (action): action is Extract<Action, { type: T }> => action.type === type,
    );
}

function hold(state: GameState, id: string): void {
  const card = state.cards[id];
  moveCard(state, id, card.side === "corp" ? "corp:hq" : "runner:grip");
}

describe("basic action legality", () => {
  it("offers each Corp basic action only when that action is legal", () => {
    const state = toCorpTakeAction(createGame());
    expect(state.timingKey).toBe("corp.takeAction");
    state.corp.clicks = 3;
    state.corp.credits = 5;
    // corp-fill-3 waits in Archives for the operation check below: a card
    // setZone removes from the game cannot come back (CR 4.9.5).
    moveCard(state, "corp-fill-3", "corp:archives");
    setZone(state, "corp:rd", ["corp-fill-2"]);

    expect(ofType(state, "basic_gain_credit")).toHaveLength(1);
    state.corp.clicks = 0;
    expect(ofType(state, "basic_gain_credit")).toHaveLength(0);
    state.corp.clicks = 3;

    expect(ofType(state, "basic_draw")).toHaveLength(1);
    // R&D empties into Archives: a card setZone removes from the game
    // cannot come back (CR 4.9.5).
    moveCard(state, "corp-fill-2", "corp:archives");
    expect(ofType(state, "basic_draw")).toHaveLength(0);
    setZone(state, "corp:rd", ["corp-fill-2"]);

    expect(ofType(state, "basic_purge_virus")).toHaveLength(1);
    state.corp.clicks = 2;
    expect(ofType(state, "basic_purge_virus")).toHaveLength(0);
    state.corp.clicks = 3;

    hold(state, "corp-fill-3");
    state.cards["corp-fill-3"].type = "operation";
    expect(
      ofType(state, "play_operation").some(
        (action) => action.cardId === "corp-fill-3",
      ),
    ).toBe(true);
    expect(
      ofType(state, "basic_install").some(
        (action) => action.cardId === "corp-fill-3",
      ),
    ).toBe(false);

    const upgrade = structuredClone(state.cards["corp-asset-1"]);
    upgrade.id = "upgrade-1";
    upgrade.type = "upgrade";
    upgrade.title = "Upgrade";
    state.cards[upgrade.id] = upgrade;
    hold(state, upgrade.id);
    expect(
      ofType(state, "basic_install").some(
        (action) =>
          action.type === "basic_install" &&
          action.cardId === upgrade.id &&
          action.destination.kind === "remote_root" &&
          action.destination.serverId === "hq",
      ),
    ).toBe(true);

    const resource = structuredClone(state.cards["runner-program-1"]);
    resource.id = "resource-1";
    resource.type = "resource";
    resource.side = "runner";
    resource.title = "Resource";
    resource.zone = "runner:installed";
    state.cards[resource.id] = resource;
    setZone(state, "runner:installed", [resource.id]);
    const program = state.cards["runner-program-1"];
    program.zone = "runner:installed";
    state.runner.installed.push(program.id);
    state.runner.hand = state.runner.hand.filter((id) => id !== program.id);

    state.runner.tags = 0;
    expect(ofType(state, "basic_trash_resource")).toHaveLength(0);
    state.runner.tags = 1;
    state.corp.credits = 1;
    expect(ofType(state, "basic_trash_resource")).toHaveLength(0);
    state.corp.credits = 5;
    const trash = ofType(state, "basic_trash_resource");
    expect(trash.map((action) => action.cardId)).toEqual([resource.id]);
    const before = state.corp.credits;
    const trashed = must(state, {
      type: "basic_trash_resource",
      cardId: resource.id,
    });
    expect(trashed.corp.credits).toBe(before - 2);
  });

  it("installing an upgrade in a new remote creates that server (CR 4.6.8b)", () => {
    const state = toCorpTakeAction(createGame());
    state.corp.clicks = 3;
    state.corp.credits = 5;
    const upgrade = structuredClone(state.cards["corp-asset-1"]);
    upgrade.id = "upgrade-new-remote";
    upgrade.type = "upgrade";
    upgrade.title = "Upgrade";
    state.cards[upgrade.id] = upgrade;
    hold(state, upgrade.id);

    expect(
      ofType(state, "basic_install").some(
        (action) =>
          action.type === "basic_install" &&
          action.cardId === upgrade.id &&
          action.destination.kind === "new_remote",
      ),
    ).toBe(true);

    const next = must(state, {
      type: "basic_install",
      cardId: upgrade.id,
      destination: { kind: "new_remote" },
    });
    const remote = Object.values(next.servers).find((s) => s.kind === "remote");
    expect(remote?.root).toContain(upgrade.id);
    expect(next.cards[upgrade.id].zone).toBe(`server:${remote?.id}:root`);
  });

  it("offers an ice install protecting a server only when the Corp can pay for the ice already there (CR 1.16.6b)", () => {
    const state = toCorpTakeAction(createGame());
    state.corp.clicks = 3;
    state.corp.credits = 1;
    hold(state, "corp-ice-1");
    for (const id of ["hq-ice-a", "hq-ice-b"]) {
      const ice = structuredClone(state.cards["corp-ice-1"]);
      ice.id = id;
      ice.zone = "server:hq:ice";
      state.cards[id] = ice;
      state.servers.hq.ice.push(id);
    }
    const installsOn = (kind: string, serverId?: string) =>
      ofType(state, "basic_install").filter(
        (action) =>
          action.type === "basic_install" &&
          action.cardId === "corp-ice-1" &&
          action.destination.kind === kind &&
          !action.trashFirst &&
          (serverId === undefined ||
            (action.destination.kind === "protect" &&
              action.destination.serverId === serverId)),
      );
    expect(installsOn("protect", "hq")).toHaveLength(0);
    expect(installsOn("new_remote")).toHaveLength(1);
    state.corp.credits = 2;
    expect(installsOn("protect", "hq")).toHaveLength(1);
  });

  it("offers to trash ice first, which lowers the install cost (CR 8.5.6b)", () => {
    const state = toCorpTakeAction(createGame());
    state.corp.clicks = 3;
    state.corp.credits = 1;
    hold(state, "corp-ice-1");
    for (const id of ["hq-ice-a", "hq-ice-b"]) {
      const ice = structuredClone(state.cards["corp-ice-1"]);
      ice.id = id;
      ice.zone = "server:hq:ice";
      ice.rezzed = id === "hq-ice-a";
      ice.faceup = ice.rezzed;
      state.cards[id] = ice;
      state.servers.hq.ice.push(id);
    }
    const offer = {
      type: "basic_install" as const,
      cardId: "corp-ice-1",
      destination: { kind: "protect" as const, serverId: "hq" as const },
      trashFirst: true,
    };
    // 2 ice cost 2¢ and the Corp has 1¢: only the trash-first install is on offer.
    expect(ofType(state, "basic_install")).toContainEqual(offer);
    const asked = applyIntent(state, offer);
    if (!asked.ok) throw new Error(asked.error);
    expect(asked.state.pendingChoice?.chooser).toBe("corp");
    expect(asked.state.pendingChoice?.options.map((o) => o.id)).toEqual([
      "cost-card:hq-ice-a",
      "cost-card:hq-ice-b",
      "cost-card-done",
    ]);
    // Nothing is paid yet; the card waits in the play area while the Corp
    // picks (CR 8.5.16a).
    expect(asked.state.cards["corp-ice-1"]!.zone).toBe("corp:play-area");
    expect(asked.state.corp.clicks).toBe(3);
    const picked = applyIntent(asked.state, {
      type: "choose_option",
      optionId: "cost-card:hq-ice-b",
    });
    if (!picked.ok) throw new Error(picked.error);
    // The window re-opens after the pick: "None" becomes "Done", the picked
    // ice is no longer offered, and the Runner may see the installed ice.
    expect(asked.state.pendingChoice?.options.at(-1)?.label).toBe("None");
    expect(picked.state.pendingChoice?.chooser).toBe("corp");
    expect(
      picked.state.pendingChoice?.options.map((o) => [o.id, o.label]),
    ).toEqual([
      ["cost-card:hq-ice-a", asked.state.cards["hq-ice-a"].title],
      ["cost-card-done", "Done"],
    ]);
    expect(picked.state.pendingChoice?.prompt).toContain("(1 chosen)");
    expect(picked.state.pendingChoice?.hiddenFromOpponent).toBeUndefined();
    const installed = applyIntent(picked.state, {
      type: "choose_option",
      optionId: "cost-card-done",
    });
    if (!installed.ok) throw new Error(installed.error);
    const after = installed.state;
    // One ice left, so the new ice costs 1¢ (CR 8.5.6b).
    expect(after.servers.hq.ice).toEqual(["corp-ice-1", "hq-ice-a"]);
    expect(after.corp.credits).toBe(0);
    expect(after.corp.clicks).toBe(2);
    // The unrezzed ice goes to Archives facedown (CR 8.5.7).
    expect(after.cards["hq-ice-b"].zone).toBe("corp:archives");
    expect(after.cards["hq-ice-b"].faceup).toBe(false);
    // Stopping without trashing anything cannot pay for 2 ice.
    const none = applyIntent(asked.state, {
      type: "choose_option",
      optionId: "cost-card-done",
    });
    if (!none.ok) throw new Error(none.error);
    expect(none.state.corp.hand).toContain("corp-ice-1");
    expect(none.state.corp.clicks).toBe(3);
    expect(none.state.pendingCost).toBeUndefined();
  });

  it("installs an asset or agenda into an existing remote, trashing the one there (CR 4.6.8a, 8.5.6a)", () => {
    const state = toCorpTakeAction(createGame());
    state.corp.clicks = 3;
    hold(state, "corp-asset-1");
    const old = structuredClone(state.cards["corp-asset-1"]);
    old.id = "old-asset";
    old.zone = "server:remote-1:root";
    old.rezzed = true;
    old.faceup = true;
    state.cards["old-asset"] = old;
    const wall = structuredClone(state.cards["corp-ice-1"]);
    wall.id = "remote-ice";
    wall.zone = "server:remote-1:ice";
    state.cards["remote-ice"] = wall;
    state.servers["remote-1"] = {
      id: "remote-1",
      kind: "remote",
      ice: ["remote-ice"],
      root: ["old-asset"],
    };
    state.nextRemoteNumber = 2;
    const install = {
      type: "basic_install" as const,
      cardId: "corp-asset-1",
      destination: {
        kind: "remote_root" as const,
        serverId: "remote-1" as const,
      },
      trashFirst: true,
    };
    // The asset in HQ is hidden, so the one offer for that root asks what
    // to trash first, with the asset there on offer, and the Corp picks it
    // itself (CR 8.5.6a, 10.2.2a).
    expect(
      ofType(state, "basic_install").filter(
        (a) =>
          a.type === "basic_install" &&
          a.cardId === "corp-asset-1" &&
          a.destination.kind === "remote_root",
      ),
    ).toEqual([install]);
    const asked = applyIntent(state, install);
    if (!asked.ok) throw new Error(asked.error);
    expect(asked.state.pendingChoice?.options.map((o) => o.id)).toEqual([
      "cost-card:old-asset",
    ]);
    const done = applyIntent(asked.state, {
      type: "choose_option",
      optionId: "cost-card:old-asset",
    });
    if (!done.ok) throw new Error(done.error);
    expect(done.state.servers["remote-1"]?.root).toEqual(["corp-asset-1"]);
    expect(done.state.servers["remote-1"]?.ice).toEqual(["remote-ice"]);
    // The rezzed asset goes to Archives faceup (CR 8.5.7).
    expect(done.state.cards["old-asset"].zone).toBe("corp:archives");
    expect(done.state.cards["old-asset"].faceup).toBe(true);
    expect(done.state.log.join("\n")).toContain("8.5.6a");
  });

  it("offers a Runner install only when the Runner can pay its install cost", () => {
    const state = toCorpTakeAction(createGame());
    state.timingKey = "runner.takeAction";
    state.activeSide = "runner";
    state.runner.clicks = 4;
    hold(state, "runner-program-1");
    state.cards["runner-program-1"].installCost = 3;
    const installs = () =>
      ofType(state, "basic_install").filter(
        (action) =>
          action.type === "basic_install" &&
          action.cardId === "runner-program-1" &&
          action.destination.kind === "installed",
      );
    state.runner.credits = 2;
    expect(installs()).toHaveLength(0);
    state.runner.credits = 3;
    expect(installs()).toHaveLength(1);
  });

  it("offers each Runner basic action only when that action is legal", () => {
    const state = toCorpTakeAction(createGame());
    state.timingKey = "runner.takeAction";
    state.activeSide = "runner";
    state.runner.clicks = 4;
    state.runner.credits = 5;
    state.runner.tags = 0;

    hold(state, "runner-program-1");
    const event = state.cards["runner-fill-1"];
    event.type = "event";
    hold(state, event.id);

    const installs = ofType(state, "basic_install");
    expect(
      installs.some((action) => action.cardId === "runner-program-1"),
    ).toBe(true);
    expect(installs.some((action) => action.cardId === event.id)).toBe(false);
    expect(
      ofType(state, "play_event").some((action) => action.cardId === event.id),
    ).toBe(true);
    expect(
      ofType(state, "basic_run")
        .map((action) => action.serverId)
        .sort(),
    ).toEqual(["archives", "hq", "rd"]);

    expect(ofType(state, "basic_remove_tag")).toHaveLength(0);
    state.runner.tags = 1;
    state.runner.credits = 1;
    expect(ofType(state, "basic_remove_tag")).toHaveLength(0);
    state.runner.credits = 2;
    expect(ofType(state, "basic_remove_tag")).toHaveLength(1);
    state.runner.clicks = 0;
    expect(ofType(state, "basic_gain_credit")).toHaveLength(0);
  });
});
