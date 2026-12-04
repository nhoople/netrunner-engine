/**
 * The Runner may not learn hidden cards from whether a Corp install choice
 * opens, or from its shape (CR 10.2.2a, 10.2.2b). Four older leaks, fixed
 * together (FX-hidden-picks):
 *
 * 1. Where a hidden card goes: the Corp is asked even when one destination,
 *    or none, is left.
 * 2. An install from HQ or Archives with no qualifying card: the Corp is
 *    asked, with only "None", while those zones hold a hidden card
 *    (CR 1.15.2e). Worlds Plaza's install from HQ too.
 * 3. Trashing before installing a hidden card: whether the Corp may stop
 *    short follows the card's type, so the count is hidden.
 * 4. Accelerated Beta Test: the Corp is asked about each looked-at card,
 *    ice or not.
 *
 * Each test compares what the Runner and a spectator see of the open
 * choice (`getPublicView`), and checks the Corp still sees its real options.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
  evalEffect,
  fx,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { moveCard } from "../../../src/state/zones.js";
import { newRemote, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

/**
 * The Corp's turn on the engine's default board (HQ starts empty, no
 * remote), with its one known defect undone: it marks Marjanah in the grip
 * rezzed (area 16, RUNNER_CARD_REZZED).
 */
function corpTurn(): GameState {
  const s = createInitialState();
  for (const c of Object.values(s.cards)) {
    if (c.side === "runner") c.rezzed = false;
  }
  s.activeSide = "corp";
  s.timingKey = "corp.takeAction";
  s.corp.clicks = 3;
  s.corp.credits = 10;
  s.priorityStack = [];
  return s;
}

function put(s: GameState, defId: string, id: string, zone: ZoneId) {
  return putCard(s, defId, zone, { id });
}

function run(s: GameState, sourceId: string, action: object) {
  const r = evalEffect({ state: s, sourceId }, fx.do(action as never));
  if (!r.ok) throw new Error(r.error);
}

function choose(s: GameState, optionId: string): GameState {
  const r = applyAction(s, { type: "choose_option", optionId });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** What the Runner and a spectator see of the open choice. */
const othersSee = (s: GameState) => ({
  runner: getPublicView(s, "runner").pendingChoice,
  spectator: getPublicView(s, "spectator").pendingChoice,
});

const corpOptionIds = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

describe("1. where a hidden card goes is asked even with one destination or none (CR 10.2.2a)", () => {
  function installFromHq(
    defId: string,
    fields: object = {},
    setup: (s: GameState) => void = () => {},
  ): GameState {
    const s = corpTurn();
    setup(s);
    put(s, defId, "c-1", "corp:hq");
    put(s, "hedge-fund", "src-1", "corp:play-area");
    run(s, "src-1", {
      kind: "install_corp_card",
      cardId: "c-1",
      required: true,
      ...fields,
    });
    return s;
  }

  it("the Runner sees the same destination choice for a hidden asset (only a new remote) and a hidden upgrade (CR 10.2.2a)", () => {
    const asset = installFromHq("pad-campaign");
    const upgrade = installFromHq("manta-grid");
    // The Corp's real options: an asset can only go in a new remote, an
    // upgrade in a new remote or a central server's root.
    expect(corpOptionIds(asset)).toEqual(["install-dest:__new_remote__"]);
    expect(corpOptionIds(upgrade).length).toBeGreaterThan(1);
    expect(asset.cards["c-1"]?.zone).toBe("corp:hq");
    expect(othersSee(asset)).toEqual(othersSee(upgrade));
    expect(othersSee(asset).runner?.options).toHaveLength(1);
  });

  it("the Runner sees the same choice for a hidden asset that cannot go to HQ and a hidden upgrade that can (CR 10.2.2a, 8.5.14)", () => {
    const asset = installFromHq("pad-campaign", { onlyServerId: "hq" });
    const upgrade = installFromHq("manta-grid", { onlyServerId: "hq" });
    expect(corpOptionIds(asset)).toEqual(["install-none"]);
    expect(corpOptionIds(upgrade)).toEqual(["install-dest:hq"]);
    expect(othersSee(asset)).toEqual(othersSee(upgrade));
    // Installing nothing leaves the asset in HQ.
    const after = choose(asset, "install-none");
    expect(after.cards["c-1"]?.zone).toBe("corp:hq");
    expect(after.pendingChoice ?? null).toBeNull();
  });

  it("a faceup card the Runner can see still installs at once where one destination is left (CR 10.2.3a)", () => {
    const s = corpTurn();
    put(s, "pad-campaign", "c-1", "corp:archives").faceup = true;
    put(s, "hedge-fund", "src-1", "corp:play-area");
    run(s, "src-1", { kind: "install_corp_card", cardId: "c-1" });
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.cards["c-1"]?.zone).toMatch(/^server:remote-/);
  });
});

describe("2. an install from HQ or Archives is asked even when no card qualifies (CR 10.2.2a, 1.15.2e)", () => {
  function setUp(
    hq: Array<[string, string]>,
    archives: Array<[string, string, boolean]> = [],
  ): GameState {
    const s = corpTurn();
    newRemote(s, "remote-1");
    for (const [defId, id] of hq) put(s, defId, id, "corp:hq");
    for (const [defId, id, faceup] of archives) {
      put(s, defId, id, "corp:archives").faceup = faceup;
    }
    put(s, "hedge-fund", "src-1", "corp:play-area");
    return s;
  }

  const cases: Array<{
    name: string;
    action: object;
    none: () => GameState;
    some: () => GameState;
  }> = [
    {
      name: "a required install of an asset from HQ",
      action: {
        kind: "install_corp_card",
        from: ["hq"],
        cardTypes: ["asset"],
        required: true,
      },
      none: () => setUp([["hedge-fund", "x-1"]]),
      some: () => setUp([["pad-campaign", "x-1"]]),
    },
    {
      name: "an optional install of an asset from HQ",
      action: { kind: "install_corp_card", from: ["hq"], cardTypes: ["asset"] },
      none: () => setUp([["hedge-fund", "x-1"]]),
      some: () => setUp([["pad-campaign", "x-1"]]),
    },
    {
      name: "License Acquisition (an asset or upgrade from HQ or Archives)",
      action: { kind: "install_and_rez_asset_or_upgrade_free" },
      none: () => setUp([["hedge-fund", "x-1"]]),
      some: () => setUp([["pad-campaign", "x-1"]]),
    },
    {
      name: "install from HQ or Archives",
      action: { kind: "install_from_hq_or_archives", required: true },
      none: () => setUp([["hedge-fund", "x-1"]]),
      some: () => setUp([["pad-campaign", "x-1"]]),
    },
    {
      name: "Trust Operation (a card from Archives)",
      action: { kind: "install_and_rez_from_archives_free" },
      none: () => setUp([], [["hedge-fund", "x-1", false]]),
      some: () => setUp([], [["pad-campaign", "x-1", false]]),
    },
    {
      name: "Hybrid Release (a facedown card from Archives)",
      action: { kind: "may_install_facedown_from_archives" },
      none: () => setUp([], [["hedge-fund", "x-1", false]]),
      some: () => setUp([], [["pad-campaign", "x-1", false]]),
    },
  ];

  for (const c of cases) {
    it(`${c.name}: the Runner sees the same choice whether a card qualifies or not`, () => {
      const none = c.none();
      const some = c.some();
      run(none, "src-1", c.action);
      run(some, "src-1", c.action);
      // The Corp sees its real options: only "None" when nothing qualifies.
      expect(corpOptionIds(none)).toEqual(["choose-cards-done"]);
      expect(corpOptionIds(some)).toContain("choose-card:x-1");
      expect(othersSee(none).runner).not.toBeNull();
      expect(othersSee(none)).toEqual(othersSee(some));
      // Picking "None" installs nothing and leaves nothing open.
      const after = choose(none, "choose-cards-done");
      expect(after.cards["x-1"]?.zone).toBe(none.cards["x-1"]?.zone);
      expect(after.pendingChoice ?? null).toBeNull();
    });
  }

  it("with HQ empty and only faceup cards in Archives, none qualifying, nothing is asked (CR 10.2.3a)", () => {
    const s = setUp([], [["hedge-fund", "x-1", true]]);
    for (const id of [...s.corp.hand]) moveCard(s, id, "removed-from-game");
    run(s, "src-1", { kind: "install_and_rez_asset_or_upgrade_free" });
    expect(s.pendingChoice ?? null).toBeNull();
  });

  describe("Worlds Plaza's install from HQ", () => {
    function worldsPlaza(hq: Array<[string, string]>): GameState {
      const s = setUp(hq);
      const wp = put(s, "worlds-plaza", "wp-1", "server:remote-1:root");
      wp.rezzed = true;
      wp.faceup = true;
      run(s, "wp-1", { kind: "install_asset_from_hq_rez_discount" });
      return s;
    }

    it("no asset, one or two in HQ: the Runner sees the same choice (CR 10.2.2a)", () => {
      const none = worldsPlaza([["hedge-fund", "x-1"]]);
      const one = worldsPlaza([["pad-campaign", "x-1"]]);
      const two = worldsPlaza([
        ["pad-campaign", "x-1"],
        ["launch-campaign", "x-2"],
      ]);
      expect(corpOptionIds(none)).toEqual(["wp-none"]);
      expect(corpOptionIds(two)).toEqual(["wp:x-1", "wp:x-2"]);
      expect(othersSee(none)).toEqual(othersSee(one));
      expect(othersSee(one)).toEqual(othersSee(two));
      expect(othersSee(one).runner?.options).toHaveLength(1);
    });
  });
});

describe("3. trashing before installing a hidden card does not show its type (CR 10.2.2a)", () => {
  /**
   * remote-1 has two unrezzed ice and an unrezzed asset in its root; the
   * Corp has 1 credit. Ice must trash at least one ice to pay its install
   * cost; an upgrade may trash the asset or nothing.
   */
  function trashFirst(defId: string): GameState {
    const s = corpTurn();
    newRemote(s, "remote-1");
    put(s, "ice-wall", "iw-1", "server:remote-1:ice");
    put(s, "enigma", "en-1", "server:remote-1:ice");
    put(s, "pad-campaign", "pad-1", "server:remote-1:root");
    s.corp.credits = 1;
    put(s, defId, "c-1", "corp:hq");
    put(s, "hedge-fund", "src-1", "corp:play-area");
    run(s, "src-1", {
      kind: "install_corp_card",
      cardId: "c-1",
      serverId: "remote-1",
      trashFirst: true,
      required: true,
    });
    return s;
  }

  it("the Runner sees the same trash-before-installing choice for a hidden ice and a hidden upgrade (CR 10.2.2a)", () => {
    const ice = trashFirst("ice-wall");
    const upgrade = trashFirst("manta-grid");
    // The Corp's real options: the ice may not stop before trashing one.
    expect(corpOptionIds(ice)).not.toContain("choose-cards-done");
    expect(corpOptionIds(upgrade)).toContain("choose-cards-done");
    expect(othersSee(ice)).toEqual(othersSee(upgrade));
    expect(othersSee(ice).runner?.options).toHaveLength(1);
  });

  it("the Runner sees the same choices for a hidden asset and a hidden upgrade going where a facedown asset sits (CR 10.2.2a, 8.5.6a)", () => {
    /** The Corp installs `defId` in remote-1, asking to trash first. */
    function overAsset(defId: string) {
      const s = corpTurn();
      newRemote(s, "remote-1");
      put(s, "pad-campaign", "pad-1", "server:remote-1:root");
      put(s, defId, "c-1", "corp:hq");
      put(s, "hedge-fund", "src-1", "corp:play-area");
      run(s, "src-1", {
        kind: "install_corp_card",
        cardId: "c-1",
        onlyServerId: "remote-1",
        required: true,
      });
      const destination = othersSee(s);
      const ids = corpOptionIds(s);
      const after = choose(s, "install-dest-trash:remote-1");
      return { destination, ids, after };
    }
    const asset = overAsset("launch-campaign");
    const upgrade = overAsset("manta-grid");
    // The asset trashes PAD Campaign anyway (CR 8.5.6a); asking to trash
    // first is still offered, so the Runner cannot tell the two apart.
    expect(asset.ids).toEqual(upgrade.ids);
    expect(asset.destination).toEqual(upgrade.destination);
    // The Corp's real options: nothing to pick for the asset, PAD Campaign
    // or nothing for the upgrade.
    expect(corpOptionIds(asset.after)).toEqual(["choose-cards-done"]);
    expect(corpOptionIds(upgrade.after)).toEqual([
      "choose-card:pad-1",
      "choose-cards-done",
    ]);
    expect(othersSee(asset.after)).toEqual(othersSee(upgrade.after));
    // Picking nothing installs the asset, and PAD Campaign is trashed.
    const done = choose(asset.after, "choose-cards-done");
    expect(done.servers["remote-1"]?.root).toEqual(["c-1"]);
    expect(done.cards["pad-1"]?.zone).toBe("corp:archives");
  });
});

describe("4. Accelerated Beta Test asks about each looked-at card (CR 10.2.2a)", () => {
  /** Score-time look at R&D holding `rd`; the Corp declines every install. */
  function declineAll(rd: Array<[string, string]>) {
    const s = corpTurn();
    newRemote(s, "remote-1");
    for (const id of [...s.corp.deck]) moveCard(s, id, "removed-from-game");
    for (const [defId, id] of rd) put(s, defId, id, "corp:rd");
    put(s, "accelerated-beta-test", "abt-1", "corp:score");
    run(s, "abt-1", { kind: "accelerated_beta_test", n: 3, look: true });
    const seen: Array<ReturnType<typeof othersSee>> = [];
    const corp: string[][] = [];
    let state = s;
    while (state.pendingChoice) {
      seen.push(othersSee(state));
      corp.push(corpOptionIds(state));
      const skip = corpOptionIds(state).find((id) =>
        id.startsWith("abt-skip:"),
      );
      if (!skip) throw new Error("no way to decline");
      state = choose(state, skip);
    }
    return { seen, corp, state };
  }

  it("three ice, one ice or none among the 3 cards: the Runner sees the same choices", () => {
    const three = declineAll([
      ["ice-wall", "r-1"],
      ["enigma", "r-2"],
      ["ice-wall", "r-3"],
    ]);
    const one = declineAll([
      ["hedge-fund", "r-1"],
      ["ice-wall", "r-2"],
      ["pad-campaign", "r-3"],
    ]);
    const none = declineAll([
      ["hedge-fund", "r-1"],
      ["hedge-fund", "r-2"],
      ["pad-campaign", "r-3"],
    ]);
    expect(three.seen).toHaveLength(3);
    expect(one.seen).toEqual(three.seen);
    expect(none.seen).toEqual(three.seen);
    // The Corp sees its real options: install or not for an ice, only
    // "continue" for a card that is not ice.
    expect(three.corp[0]).toEqual(["abt-install:r-1", "abt-skip:r-1"]);
    expect(one.corp[0]).toEqual(["abt-skip:r-1"]);
    expect(one.corp[1]).toEqual(["abt-install:r-2", "abt-skip:r-2"]);
    // The rest are trashed.
    for (const id of ["r-1", "r-2", "r-3"]) {
      expect(one.state.cards[id]?.zone).toBe("corp:archives");
    }
  });
});
