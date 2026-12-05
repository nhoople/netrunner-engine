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
 * FX-install-trash brought the same to the Corp's basic install action, and
 * stopped hiding a card that installs faceup (CR 8.5.16a, 10.2.3b):
 *
 * 5. The basic install's trash-first pick: for a hidden card going to a root
 *    that holds a card, it always opens, with the cards that must go on
 *    offer and its count hidden (`corpInstallTrashFirst`).
 * 6. A card installed faceup from HQ is open while it installs.
 * 7. But a card installed faceup where a facedown card sits is asked what
 *    to trash first, like a hidden one: which cards there must go follows
 *    the facedown card's type too.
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
  legalActions,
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

/**
 * What the Runner and a spectator see of the open choice, and of the Corp's
 * play area, where the card waits while the Corp chooses (CR 8.5.16a). A
 * spectator's view is built from the Corp's side, so its play area is
 * `self`.
 */
const othersSee = (s: GameState) => {
  const runner = getPublicView(s, "runner");
  const spectator = getPublicView(s, "spectator");
  return {
    runner: runner.pendingChoice,
    spectator: spectator.pendingChoice,
    runnerSeesPlayArea: runner.opponent.playArea,
    spectatorSeesPlayArea: spectator.self.playArea,
  };
};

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
    // The card waits in the play area facedown while the Corp chooses
    // (CR 8.5.16a).
    expect(asset.cards["c-1"]?.zone).toBe("corp:play-area");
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

  /**
   * The Corp installs hidden `defId` in remote-1, whose root holds
   * `root`, and answers each choice in turn with `answers`. Returns what
   * the Runner and a spectator saw at each step, and the Corp's options.
   */
  function overRoot(
    defId: string,
    root: Array<[string, string, boolean]>,
    answers: string[],
  ) {
    let s = corpTurn();
    newRemote(s, "remote-1");
    for (const [rootDef, id, rezzed] of root) {
      const c = put(s, rootDef, id, "server:remote-1:root");
      c.rezzed = rezzed;
      c.faceup = rezzed;
    }
    put(s, defId, "c-1", "corp:hq");
    put(s, "hedge-fund", "src-1", "corp:play-area");
    run(s, "src-1", {
      kind: "install_corp_card",
      cardId: "c-1",
      onlyServerId: "remote-1",
      required: true,
    });
    const seen: Array<ReturnType<typeof othersSee>> = [];
    const corp: string[][] = [];
    for (const answer of answers) {
      seen.push(othersSee(s));
      corp.push(corpOptionIds(s));
      s = choose(s, answer);
    }
    expect(s.pendingChoice ?? null).toBeNull();
    return { seen, corp, state: s };
  }

  it("the Runner sees the same choices for a hidden asset and a hidden upgrade going where a facedown asset sits (CR 10.2.2a, 8.5.6a)", () => {
    const root: Array<[string, string, boolean]> = [
      ["pad-campaign", "pad-1", false],
    ];
    // Picking the one card there ends the pick for either type.
    const steps = ["install-dest-trash:remote-1", "choose-card:pad-1"];
    const asset = overRoot("launch-campaign", root, steps);
    const upgrade = overRoot("manta-grid", root, steps);
    expect(asset.seen).toEqual(upgrade.seen);
    // The Corp's real options: the asset must trash PAD Campaign, so it is
    // asked to pick it and cannot stop first (CR 8.5.6a); the upgrade may.
    expect(asset.corp[0]).toEqual(["install-dest-trash:remote-1"]);
    expect(asset.corp[1]).toEqual(["choose-card:pad-1"]);
    expect(upgrade.corp[1]).toEqual(["choose-card:pad-1", "choose-cards-done"]);
    for (const { state } of [asset, upgrade]) {
      expect(state.servers["remote-1"]?.root).toEqual(["c-1"]);
      expect(state.cards["pad-1"]?.zone).toBe("corp:archives");
    }
  });

  it("trashing the asset but not the upgrade in a root: the Runner sees the same steps for a hidden asset and a hidden upgrade (CR 10.2.2a, 8.5.6a)", () => {
    const root: Array<[string, string, boolean]> = [
      ["pad-campaign", "pad-1", true],
      ["manta-grid", "mg-1", true],
    ];
    const steps = [
      "install-dest-trash:remote-1",
      "choose-card:pad-1",
      "choose-cards-done",
    ];
    const asset = overRoot("launch-campaign", root, steps);
    const upgrade = overRoot("ash-2x3zb9cy", root, steps);
    expect(asset.seen).toEqual(upgrade.seen);
    // Both trash PAD Campaign and keep Manta Grid.
    for (const { state } of [asset, upgrade]) {
      expect(state.cards["pad-1"]?.zone).toBe("corp:archives");
      expect(state.servers["remote-1"]?.root).toEqual(["mg-1", "c-1"]);
    }
  });

  it("the cards trashed first go to Archives in the order the Corp picked them, so Archives looks the same for a hidden asset and a hidden upgrade (CR 10.2.2a, 4.4.2)", () => {
    const root: Array<[string, string, boolean]> = [
      ["pad-campaign", "pad-1", false],
      ["manta-grid", "mg-1", true],
    ];
    // The Corp picks Manta Grid first, then PAD Campaign, which the asset
    // must trash anyway.
    const steps = [
      "install-dest-trash:remote-1",
      "choose-card:mg-1",
      "choose-card:pad-1",
    ];
    const asset = overRoot("launch-campaign", root, steps);
    const upgrade = overRoot("ash-2x3zb9cy", root, steps);
    // What anyone sees of Archives: open cards by id, facedown ones as such.
    const archives = (s: GameState) =>
      s.corp.discardPile.map((id) => (s.cards[id]?.faceup ? id : "facedown"));
    expect(archives(asset.state)).toEqual(archives(upgrade.state));
    expect(archives(asset.state).slice(-2)).toEqual(["mg-1", "facedown"]);
    expect(getPublicView(asset.state, "runner").opponent).toEqual(
      getPublicView(upgrade.state, "runner").opponent,
    );
  });

  it("the Runner sees the same choices for a hidden region and a hidden upgrade that is not one, going where a facedown region sits (CR 10.2.2a, 8.5.6a)", () => {
    const root: Array<[string, string, boolean]> = [
      ["mumbad-city-grid", "reg-1", false],
    ];
    const steps = ["install-dest-trash:remote-1", "choose-card:reg-1"];
    const region = overRoot("breaker-bay-grid", root, steps);
    const other = overRoot("ash-2x3zb9cy", root, steps);
    expect(region.seen).toEqual(other.seen);
    // A region must trash the region there, so it cannot stop first; the
    // other upgrade may (CR 8.5.6a).
    expect(region.corp[1]).toEqual(["choose-card:reg-1"]);
    expect(other.corp[1]).toEqual(["choose-card:reg-1", "choose-cards-done"]);
    for (const { state } of [region, other]) {
      expect(state.cards["reg-1"]?.zone).toBe("corp:archives");
      expect(state.servers["remote-1"]?.root).toEqual(["c-1"]);
    }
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

describe("5. the basic install action asks what to trash first like an install by an ability (CR 10.2.2a)", () => {
  /** The Corp's basic install offers for card `c-1` into remote-1's root. */
  const rootOffers = (s: GameState) =>
    legalActions(s).filter(
      (a) =>
        a.type === "basic_install" &&
        a.cardId === "c-1" &&
        a.destination.kind === "remote_root" &&
        a.destination.serverId === "remote-1",
    );

  /**
   * The Corp installs hidden `defId` from HQ into remote-1, whose root holds
   * `root`, with its click, taking the one offer there, and answers each
   * choice in turn with `answers`. Returns what the Runner and a spectator
   * saw at each step, and the Corp's options.
   */
  function basicOverRoot(
    defId: string,
    root: Array<[string, string, boolean]>,
    answers: string[],
  ) {
    let s = corpTurn();
    newRemote(s, "remote-1");
    for (const [rootDef, id, rezzed] of root) {
      const c = put(s, rootDef, id, "server:remote-1:root");
      c.rezzed = rezzed;
      c.faceup = rezzed;
    }
    put(s, defId, "c-1", "corp:hq");
    const offers = rootOffers(s);
    // One offer, which asks: the Corp's offers do not show the type either.
    expect(offers).toEqual([
      {
        type: "basic_install",
        cardId: "c-1",
        destination: { kind: "remote_root", serverId: "remote-1" },
        trashFirst: true,
      },
    ]);
    const asked = applyAction(s, offers[0]!);
    if (!asked.ok) throw new Error(asked.error);
    s = asked.state;
    const seen: Array<ReturnType<typeof othersSee>> = [];
    const corp: string[][] = [];
    for (const answer of answers) {
      seen.push(othersSee(s));
      corp.push(corpOptionIds(s));
      s = choose(s, answer);
    }
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.servers["remote-1"]?.root).toContain("c-1");
    return { seen, corp, state: s };
  }

  it("the Runner sees the same basic-install choice for a hidden asset and a hidden upgrade going where a facedown asset sits (CR 10.2.2a, 8.5.6a)", () => {
    const root: Array<[string, string, boolean]> = [
      ["pad-campaign", "pad-1", false],
    ];
    const steps = ["cost-card:pad-1"];
    const asset = basicOverRoot("launch-campaign", root, steps);
    const upgrade = basicOverRoot("manta-grid", root, steps);
    expect(asset.seen).toEqual(upgrade.seen);
    expect(asset.seen[0]?.runner).not.toBeNull();
    expect(asset.seen[0]?.runner?.options).toHaveLength(1);
    // The Corp's real options: the asset must trash PAD Campaign, so it
    // picks it and cannot stop first (CR 8.5.6a); the upgrade may stop.
    expect(asset.corp[0]).toEqual(["cost-card:pad-1"]);
    expect(upgrade.corp[0]).toEqual(["cost-card:pad-1", "cost-card-done"]);
    for (const { state } of [asset, upgrade]) {
      expect(state.servers["remote-1"]?.root).toEqual(["c-1"]);
      expect(state.cards["pad-1"]?.zone).toBe("corp:archives");
    }
  });

  it("an upgrade's 'Done' with nothing trashed looks like the asset's must-pick to the Runner until it ends (CR 10.2.2a)", () => {
    const root: Array<[string, string, boolean]> = [
      ["pad-campaign", "pad-1", true],
      ["manta-grid", "mg-1", true],
    ];
    // Both trash PAD Campaign, then stop, keeping Manta Grid.
    const steps = ["cost-card:pad-1", "cost-card-done"];
    const asset = basicOverRoot("launch-campaign", root, steps);
    const upgrade = basicOverRoot("ash-2x3zb9cy", root, steps);
    expect(asset.seen).toEqual(upgrade.seen);
    // Before PAD Campaign is picked the asset may not stop (CR 8.5.6a).
    expect(asset.corp[0]).toEqual(["cost-card:pad-1", "cost-card:mg-1"]);
    expect(upgrade.corp[0]).toEqual([
      "cost-card:pad-1",
      "cost-card:mg-1",
      "cost-card-done",
    ]);
    for (const { state } of [asset, upgrade]) {
      expect(state.cards["pad-1"]?.zone).toBe("corp:archives");
      expect(state.servers["remote-1"]?.root).toEqual(["mg-1", "c-1"]);
    }
  });

  it("the cards trashed before a basic install reach Archives in the order the Corp picked them, the same for a hidden asset and a hidden upgrade (CR 10.2.2a, 4.4.2)", () => {
    const root: Array<[string, string, boolean]> = [
      ["pad-campaign", "pad-1", false],
      ["manta-grid", "mg-1", true],
    ];
    const steps = ["cost-card:mg-1", "cost-card:pad-1"];
    const asset = basicOverRoot("launch-campaign", root, steps);
    const upgrade = basicOverRoot("ash-2x3zb9cy", root, steps);
    expect(asset.seen).toEqual(upgrade.seen);
    const archives = (s: GameState) =>
      s.corp.discardPile.map((id) => (s.cards[id]?.faceup ? id : "facedown"));
    expect(archives(asset.state)).toEqual(archives(upgrade.state));
    expect(archives(asset.state).slice(-2)).toEqual(["mg-1", "facedown"]);
    expect(getPublicView(asset.state, "runner").opponent).toEqual(
      getPublicView(upgrade.state, "runner").opponent,
    );
  });

  it("the Runner sees the same basic-install choice for a hidden region and a hidden upgrade that is not one, going where a facedown region sits (CR 10.2.2a, 8.5.6a)", () => {
    const root: Array<[string, string, boolean]> = [
      ["mumbad-city-grid", "reg-1", false],
    ];
    const steps = ["cost-card:reg-1"];
    const region = basicOverRoot("breaker-bay-grid", root, steps);
    const other = basicOverRoot("ash-2x3zb9cy", root, steps);
    expect(region.seen).toEqual(other.seen);
    // A region must trash the region there (CR 8.5.6a).
    expect(region.corp[0]).toEqual(["cost-card:reg-1"]);
    expect(other.corp[0]).toEqual(["cost-card:reg-1", "cost-card-done"]);
    for (const { state } of [region, other]) {
      expect(state.cards["reg-1"]?.zone).toBe("corp:archives");
      expect(state.servers["remote-1"]?.root).toEqual(["c-1"]);
    }
  });

  it("a host that sends the basic install without trashFirst gets the same pick for a hidden asset (CR 10.2.2a)", () => {
    const s = corpTurn();
    newRemote(s, "remote-1");
    put(s, "pad-campaign", "pad-1", "server:remote-1:root");
    put(s, "launch-campaign", "c-1", "corp:hq");
    const r = applyAction(s, {
      type: "basic_install",
      cardId: "c-1",
      destination: { kind: "remote_root", serverId: "remote-1" },
    });
    if (!r.ok) throw new Error(r.error);
    expect(corpOptionIds(r.state)).toEqual(["cost-card:pad-1"]);
    expect(r.state.cards["c-1"]?.zone).toBe("corp:play-area");
  });
});

describe("6. a card installed faceup from HQ is open while it installs (CR 10.2.3b, 8.5.16a)", () => {
  /**
   * remote-1 holds a rezzed PAD Campaign and a rezzed Manta Grid, both open
   * (a facedown card there is section 7).
   */
  function board(): GameState {
    const s = corpTurn();
    newRemote(s, "remote-1");
    for (const [def, id] of [
      ["pad-campaign", "pad-1"],
      ["manta-grid", "mg-1"],
    ] as const) {
      const c = put(s, def, id, "server:remote-1:root");
      c.rezzed = true;
      c.faceup = true;
    }
    put(s, "hedge-fund", "src-1", "corp:play-area");
    return s;
  }

  /**
   * How many options the Runner and a spectator see, and whether the count
   * is hidden.
   */
  const othersCount = (s: GameState) =>
    (["runner", "spectator"] as const).map((viewer) => {
      const choice = getPublicView(s, viewer).pendingChoice;
      return {
        options: choice?.options.length ?? 0,
        countHidden: Boolean(choice?.optionCountHidden),
      };
    });
  const sameCount = (s: GameState) => {
    const corp = { options: corpOptionIds(s).length, countHidden: false };
    return [corp, corp];
  };
  /**
   * The ids and labels of the options the Runner and a spectator see, and
   * the Corp's. The card is placed faceup at step 8.5.16a, so an option that
   * names it is open too, not a "hidden:N" option (CR 8.5.16a, 10.2.3b).
   */
  const othersOptions = (s: GameState) =>
    (["runner", "spectator"] as const).map((viewer) =>
      (getPublicView(s, viewer).pendingChoice?.options ?? []).map((o) => [
        o.id,
        o.label,
      ]),
    );
  const corpOptions = (s: GameState) => {
    const corp = (s.pendingChoice?.options ?? []).map((o) => [o.id, o.label]);
    return [corp, corp];
  };

  it("the Runner sees the destination options for Oaktown Renovation, which installs only faceup, as the Corp does (CR 10.2.3b, 8.5.16a)", () => {
    const s = board();
    put(s, "oaktown-renovation", "c-1", "corp:hq");
    run(s, "src-1", { kind: "install_corp_card", cardId: "c-1" });
    expect(corpOptionIds(s).length).toBeGreaterThan(1);
    expect(othersCount(s)).toEqual(sameCount(s));
    // Each option names the card, and the Runner sees each as the Corp does.
    expect(othersOptions(s)).toEqual(corpOptions(s));
  });

  it("the Runner sees the trash-first options for Oaktown Renovation, and the Corp's real ones are the same (CR 10.2.3b, 8.5.6a)", () => {
    const s = board();
    put(s, "oaktown-renovation", "c-1", "corp:hq");
    run(s, "src-1", {
      kind: "install_corp_card",
      cardId: "c-1",
      serverId: "remote-1",
      trashFirst: true,
    });
    // PAD Campaign goes anyway (CR 8.5.6a); the Corp may also trash Manta
    // Grid, and the Runner sees that.
    expect(corpOptionIds(s)).toEqual(["choose-card:mg-1", "choose-cards-done"]);
    expect(othersCount(s)).toEqual(sameCount(s));
  });

  it("the Runner sees the trash-first options for an agenda BANGUN installs faceup, but not for one it installs facedown (CR 10.2.3b, 10.2.2a)", () => {
    const pick = (faceup: boolean) => {
      const s = board();
      s.cards[s.corp.identityId]!.mayInstallAgendasFaceup = true;
      put(s, "hostile-takeover", "c-1", "corp:hq");
      run(s, "src-1", {
        kind: "install_corp_card",
        cardId: "c-1",
        serverId: "remote-1",
        trashFirst: true,
        ...(faceup ? { faceup: true } : {}),
      });
      return s;
    };
    const up = pick(true);
    expect(corpOptionIds(up)).toEqual([
      "choose-card:mg-1",
      "choose-cards-done",
    ]);
    expect(othersCount(up)).toEqual(sameCount(up));
    const down = pick(false);
    expect(corpOptionIds(down)).toEqual([
      "choose-card:pad-1",
      "choose-card:mg-1",
    ]);
    expect(othersCount(down)).toEqual([
      { options: 1, countHidden: true },
      { options: 1, countHidden: true },
    ]);
  });

  it("the basic install of Oaktown Renovation offers the root as for a card the Runner can see (CR 10.2.3b)", () => {
    const s = board();
    put(s, "oaktown-renovation", "c-1", "corp:hq");
    const offers = legalActions(s).filter(
      (a) =>
        a.type === "basic_install" &&
        a.cardId === "c-1" &&
        a.destination.kind === "remote_root",
    );
    expect(
      offers.map((a) => a.type === "basic_install" && a.trashFirst),
    ).toEqual([undefined, true]);
    const asked = applyAction(s, offers[1]!);
    if (!asked.ok) throw new Error(asked.error);
    expect(corpOptionIds(asked.state)).toEqual([
      "cost-card:mg-1",
      "cost-card-done",
    ]);
    expect(othersCount(asked.state)).toEqual(sameCount(asked.state));
  });

  it("an Oaktown Renovation with no destination is asked like a hidden asset, since it never reaches play (CR 8.5.14, 10.2.2a)", () => {
    const noPlace = (defId: string) => {
      const s = corpTurn();
      put(s, defId, "c-1", "corp:hq");
      put(s, "hedge-fund", "src-1", "corp:play-area");
      run(s, "src-1", {
        kind: "install_corp_card",
        cardId: "c-1",
        onlyServerId: "hq",
        required: true,
      });
      return s;
    };
    const oaktown = noPlace("oaktown-renovation");
    const asset = noPlace("pad-campaign");
    expect(corpOptionIds(oaktown)).toEqual(["install-none"]);
    expect(othersSee(oaktown)).toEqual(othersSee(asset));
    expect(othersCount(oaktown)).toEqual([
      { options: 1, countHidden: true },
      { options: 1, countHidden: true },
    ]);
  });

  it("the Runner sees the destination options for IP Enforcement's agenda, faceup in their score area (CR 10.2.3a, 10.2.3b)", () => {
    const s = board();
    put(s, "hostile-takeover", "c-1", "runner:score").faceup = true;
    s.runner.tags = 1;
    s.turn.ipEnforcementTagsRemoved = 1;
    run(s, "src-1", { kind: "install_from_runner_score" });
    // PAD Campaign is trashed anyway, without asking (CR 8.5.6a).
    expect(corpOptionIds(s)).toEqual(
      expect.arrayContaining([
        "install-dest:__new_remote__",
        "install-dest:remote-1",
      ]),
    );
    expect(othersCount(s)).toEqual(sameCount(s));
  });
});

describe("7. a faceup card installed where a facedown card sits does not show that card's type (CR 10.2.2a, 8.5.6a)", () => {
  /**
   * Oaktown Renovation, which installs only faceup, on its way from HQ to
   * remote-1, whose root holds facedown `rootDef` as `r-1`, by an ability
   * or by the basic install action: the state at its first choice.
   */
  function atPick(rootDef: string, path: "ability" | "basic"): GameState {
    let s = corpTurn();
    newRemote(s, "remote-1");
    put(s, rootDef, "r-1", "server:remote-1:root");
    put(s, "oaktown-renovation", "c-1", "corp:hq");
    if (path === "ability") {
      put(s, "hedge-fund", "src-1", "corp:play-area");
      run(s, "src-1", {
        kind: "install_corp_card",
        cardId: "c-1",
        onlyServerId: "remote-1",
        required: true,
      });
    } else {
      const offers = legalActions(s).filter(
        (a) =>
          a.type === "basic_install" &&
          a.cardId === "c-1" &&
          a.destination.kind === "remote_root" &&
          a.destination.serverId === "remote-1",
      );
      // One offer, which asks, for a facedown asset or upgrade alike.
      expect(offers).toEqual([
        {
          type: "basic_install",
          cardId: "c-1",
          destination: { kind: "remote_root", serverId: "remote-1" },
          trashFirst: true,
        },
      ]);
      const asked = applyAction(s, offers[0]!);
      if (!asked.ok) throw new Error(asked.error);
      s = asked.state;
    }
    return s;
  }

  /**
   * Oaktown Renovation, which installs only faceup, goes from HQ to
   * remote-1, whose root holds facedown `rootDef` as `r-1`: by an ability
   * (`ability`) or by the basic install action. Answers each choice in
   * turn with `answers`; returns what the Runner and a spectator saw at
   * each step, and the Corp's options.
   */
  function oaktownOver(
    rootDef: string,
    path: "ability" | "basic",
    answers: string[],
  ) {
    let s = atPick(rootDef, path);
    const seen: unknown[] = [];
    const corp: string[][] = [];
    for (const answer of answers) {
      // The whole table as the Runner and a spectator see it.
      seen.push({
        runner: getPublicView(s, "runner"),
        spectator: getPublicView(s, "spectator"),
      });
      corp.push(corpOptionIds(s));
      s = choose(s, answer);
    }
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.servers["remote-1"]?.root).toEqual(["c-1"]);
    expect(s.cards["c-1"]?.faceup).toBe(true);
    // The reveal ends with the install (CR 1.21.6).
    expect(s.cards["c-1"]?.revealing).toBeUndefined();
    expect(s.cards["r-1"]?.zone).toBe("corp:archives");
    return { seen, corp };
  }

  it("by an ability: the Runner sees the same trash choice for Oaktown Renovation over a facedown asset and over a facedown upgrade (CR 10.2.2a, 8.5.6a)", () => {
    const asset = oaktownOver("pad-campaign", "ability", ["choose-card:r-1"]);
    const upgrade = oaktownOver("manta-grid", "ability", ["choose-card:r-1"]);
    expect(asset.seen).toEqual(upgrade.seen);
    expect(
      othersSee(atPick("pad-campaign", "ability")).runner?.optionCountHidden,
    ).toBe(true);
    // The Corp's real options: the asset there must go (CR 8.5.6a), so the
    // Corp picks it and cannot stop first; the upgrade may stay.
    expect(asset.corp[0]).toEqual(["choose-card:r-1"]);
    expect(upgrade.corp[0]).toEqual(["choose-card:r-1", "choose-cards-done"]);
  });

  it("by the basic install action: the Runner sees the same trash choice for Oaktown Renovation over a facedown asset and over a facedown upgrade (CR 10.2.2a, 8.5.6a)", () => {
    const asset = oaktownOver("pad-campaign", "basic", ["cost-card:r-1"]);
    const upgrade = oaktownOver("manta-grid", "basic", ["cost-card:r-1"]);
    expect(asset.seen).toEqual(upgrade.seen);
    expect(
      othersSee(atPick("pad-campaign", "basic")).runner?.optionCountHidden,
    ).toBe(true);
    expect(asset.corp[0]).toEqual(["cost-card:r-1"]);
    expect(upgrade.corp[0]).toEqual(["cost-card:r-1", "cost-card-done"]);
  });

  it("over a facedown upgrade the Corp may still keep it, by either path (CR 8.5.6a)", () => {
    for (const [path, done] of [
      ["ability", "choose-cards-done"],
      ["basic", "cost-card-done"],
    ] as const) {
      let s = corpTurn();
      newRemote(s, "remote-1");
      put(s, "manta-grid", "r-1", "server:remote-1:root");
      put(s, "oaktown-renovation", "c-1", "corp:hq");
      if (path === "ability") {
        put(s, "hedge-fund", "src-1", "corp:play-area");
        run(s, "src-1", {
          kind: "install_corp_card",
          cardId: "c-1",
          onlyServerId: "remote-1",
          required: true,
        });
      } else {
        const r = applyAction(s, {
          type: "basic_install",
          cardId: "c-1",
          destination: { kind: "remote_root", serverId: "remote-1" },
          trashFirst: true,
        });
        if (!r.ok) throw new Error(r.error);
        s = r.state;
      }
      s = choose(s, done);
      expect(s.pendingChoice ?? null).toBeNull();
      expect(s.servers["remote-1"]?.root).toEqual(["r-1", "c-1"]);
    }
  });

  it("an open upgrade that is not a region, going where a facedown card sits, has nothing that must go, so the Runner sees its options (CR 8.5.6a, 10.2.3b)", () => {
    let s = corpTurn();
    newRemote(s, "remote-1");
    put(s, "pad-campaign", "r-1", "server:remote-1:root");
    // Revealed in HQ, so the Runner can see it.
    put(s, "ash-2x3zb9cy", "c-1", "corp:hq").revealing = true;
    const offers = legalActions(s).filter(
      (a) =>
        a.type === "basic_install" &&
        a.cardId === "c-1" &&
        a.destination.kind === "remote_root" &&
        a.destination.serverId === "remote-1",
    );
    expect(
      offers.map((a) => a.type === "basic_install" && a.trashFirst),
    ).toEqual([undefined, true]);
    const asked = applyAction(s, offers[1]!);
    if (!asked.ok) throw new Error(asked.error);
    s = asked.state;
    expect(corpOptionIds(s)).toEqual(["cost-card:r-1", "cost-card-done"]);
    expect(othersSee(s).runner?.optionCountHidden).toBeFalsy();
    expect(othersSee(s).runner?.options.length).toBe(2);
  });
});
