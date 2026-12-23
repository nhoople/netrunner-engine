/**
 * A Runner install made by a card effect from the grip or the heap goes
 * through the same install procedure as the basic action (CR 8.5.16), so:
 *
 * - CR 8.5.6c: "When installing a program, the Runner may first trash any
 *   number of programs already installed. They must do so if installing the
 *   new program would exceed their memory limit."
 * - CR 3.9.3b: "When the Runner installs a program that would increase the
 *   total memory cost of installed programs over their memory limit, they
 *   must trash one or more installed programs such that the total memory
 *   cost of installed programs including the new program will not exceed
 *   their memory limit."
 * - CR 1.13.6c: "If a card has an ability stipulating that it can only be
 *   installed hosted onto another card, then during the installation
 *   process a player that wishes to install that card must choose a valid
 *   destination matching the description provided. If no such destination
 *   exists before the installation process begins, the card cannot be
 *   installed." Egret: "Install only on a rezzed piece of ice."
 * - CR 1.20.2: the Runner's starting memory limit is 4[mu] unless the
 *   identity says otherwise (none of these identities does).
 *
 * The cards that install:
 *
 * - Illumination: "Run R&D. If successful, install up to 3 cards from your
 *   grip (one at a time), paying 1[credit] less for each."
 * - Magdalene Keino-Chemutai: Cryptarchitect: "Whenever you discard cards to
 *   reach your maximum hand size, you may install 1 program or piece of
 *   hardware from among those cards."
 * - Scrounge: "As an additional cost to play this event, spend [click].
 *   Install 1 program from your heap. You may add 1 program from your heap
 *   to the bottom of your stack."
 * - Topan: Ormas Leader: "Once per turn → [click]: Install 1 card from your
 *   grip, paying 2[credit] less. When you install that card, suffer 1 meat
 *   damage."
 *
 * Topan's install paid with credits that may only be spent on installs:
 * Sahasrara, "2[recurring-credit] Use these credits to install programs
 * (you cannot use Sahasrara to install a program that trashes Sahasrara)."
 * CR 1.10.5a: recurring credits are placed on the card when it becomes
 * active. CR 1.16.4b: "If an effect directs a player to install ... a card,
 * they must pay the associated cost if able."
 *
 * Ika (a trojan with no "install only on" text): "2[credit]: Host this
 * program on a piece of ice." It is installed like any program, in the rig.
 *
 * Programs used for memory: Sneakdoor Beta (install 4, 2[mu]), Keyhole
 * (install 4, 2[mu]), Battering Ram (install 5, 2[mu]). With Sneakdoor Beta
 * and Keyhole installed the Runner's 4[mu] is full, so installing Battering
 * Ram must trash one of them first. Every game is set up by legal actions
 * (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Deal } from "../../helpers/game.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const RAM = "battering-ram-1";
const SNEAKDOOR = "sneakdoor-beta-1";
const KEYHOLE = "keyhole-1";
const EGRET = "egret-1";
const VANILLA = "vanilla-1";

function ids(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** The open choice's option whose id names `cardId`, or undefined. */
function optionNaming(s: GameState, cardId: string): string | undefined {
  return ids(s).find((id) => id.includes(cardId));
}

/** Choose the option that names `cardId`; throws when there is none. */
function chooseNaming(s: GameState, cardId: string): GameState {
  const id = optionNaming(s, cardId);
  if (!id) {
    throw new Error(`no option naming ${cardId}: ${ids(s).join(", ")}`);
  }
  return act(s, { type: "choose_option", optionId: id });
}

/**
 * The Runner is asked which programs to trash first: pick `trash`, then
 * stop picking if the engine still offers to.
 */
function trashFirst(s: GameState, trash: string): GameState {
  s = chooseNaming(s, trash);
  if (ids(s).includes("choose-cards-done")) {
    s = act(s, { type: "choose_option", optionId: "choose-cards-done" });
  }
  return s;
}

/** Where the Egret ends up: the id of the ice it is hosted on, or its zone. */
function egretHost(s: GameState): string | undefined {
  const view = engineIdView(s, "runner");
  const host = view.servers
    .flatMap((server) => server.ice)
    .find((ice) => ice.hostedCards.some((c) => c.id === EGRET));
  return host?.id;
}

/**
 * Turn 1: the Runner installs Sneakdoor Beta and Keyhole, filling the 4[mu]
 * (CR 1.20.2), and is at their next action with the rest of `grip` in hand.
 * The credits are set: how the Runner came by them is not under test.
 */
function fullRig(deal: Deal): GameState {
  let s = newGame({
    ...deal,
    grip: [SNEAKDOOR, KEYHOLE]
      .map((id) => id.replace(/-1$/, ""))
      .concat(deal.grip ?? []),
  });
  s = toRunnerAction(s);
  s.runner.credits = 30; // set directly: not what the test is about
  s = runnerInstall(s, SNEAKDOOR);
  s = runnerInstall(s, KEYHOLE);
  return toRunnerAction(s);
}

/**
 * The Corp installs Vanilla on HQ; on the Runner's turn the Runner runs HQ
 * and the Corp rezzes Vanilla as it is approached (CR 6.9.2b); its
 * subroutine ends the run. Returns at the Runner's next action, with one
 * rezzed piece of ice installed.
 */
function rezzedIceOnHq(deal: Deal): GameState {
  let s = newGame({ ...deal, hq: ["vanilla", ...(deal.hq ?? [])] });
  s = corpInstall(s, VANILLA, { ice: "hq" });
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [VANILLA] });
  s = passRun(s);
  s = toRunnerAction(s);
  expect(s.cards[VANILLA]!.rezzed, "Vanilla is rezzed").toBe(true);
  return s;
}

/** Play Illumination on R&D and walk to its "if successful" install offer. */
function illuminate(s: GameState): GameState {
  s = act(s, {
    type: "play_event",
    cardId: "illumination-1",
    serverId: "rd",
  });
  return passRun(s);
}

describe("Illumination installs through the install procedure (CR 8.5.16)", () => {
  it("Illumination's install of a program over free memory has the Runner trash an installed program first, and pays 1 credit less (CR 8.5.6c, 3.9.3b)", () => {
    let s = fullRig({ grip: ["illumination", "battering-ram"] });
    s = illuminate(s);
    const before = snapshot(s);
    s = chooseNaming(s, RAM);
    // The Runner is asked to trash, and both installed programs qualify.
    expect(optionNaming(s, SNEAKDOOR), "Sneakdoor Beta offered").toBeDefined();
    expect(optionNaming(s, KEYHOLE), "Keyhole offered").toBeDefined();
    s = trashFirst(s, KEYHOLE);
    expectStateDelta(before, s, {
      "runner.credits": -4,
      [`cards.${RAM}.zone`]: { from: "runner:grip", to: "runner:installed" },
      [`cards.${KEYHOLE}.zone`]: {
        from: "runner:installed",
        to: "runner:heap",
      },
    });
    expect(s.cards[SNEAKDOOR]!.zone).toBe("runner:installed");
  });

  it("Illumination installs Egret on a rezzed piece of ice, paying 1 credit less (CR 1.13.6c)", () => {
    let s = rezzedIceOnHq({ grip: ["egret", "illumination"] });
    s = illuminate(s);
    const before = snapshot(s);
    s = chooseNaming(s, EGRET);
    // Vanilla is the only valid host; a destination choice names it.
    if (optionNaming(s, VANILLA)) s = chooseNaming(s, VANILLA);
    expectStateDelta(before, s, { "runner.credits": -1 });
    expect(egretHost(s), "Egret is hosted on the rezzed Vanilla").toBe(VANILLA);
  });

  it("Illumination cannot install Egret when the only ice is unrezzed (CR 1.13.6c)", () => {
    let s = newGame({ hq: ["vanilla"], grip: ["egret", "illumination"] });
    s = corpInstall(s, VANILLA, { ice: "hq" });
    s = toRunnerAction(s);
    expect(s.cards[VANILLA]!.rezzed).toBeFalsy();
    s = illuminate(s);
    const credits = s.runner.credits;
    const offer = optionNaming(s, EGRET);
    if (offer) {
      const result = applyAction(s, {
        type: "choose_option",
        optionId: offer,
      });
      if (result.ok) s = result.state;
    }
    expect(s.cards[EGRET]!.zone, "Egret stays in the grip").toBe("runner:grip");
    expect(s.runner.credits, "no credits spent on Egret").toBe(credits);
  });

  it("Illumination installs Ika, a trojan with no install restriction, in the rig", () => {
    let s = newGame({ grip: ["ika", "illumination"] });
    s = toRunnerAction(s);
    s = illuminate(s);
    s = chooseNaming(s, "ika-1");
    if (optionNaming(s, "rig")) s = chooseNaming(s, "rig");
    if (ids(s).includes("choose-cards-done")) {
      s = act(s, { type: "choose_option", optionId: "choose-cards-done" });
    }
    expect(s.cards["ika-1"]!.zone).toBe("runner:installed");
    expect(engineIdView(s, "runner").self.installed).toContain("ika-1");
  });
});

/**
 * End the Runner's turn by taking credits for the clicks left, reaching the
 * discard step with more cards than the maximum hand size (CR 4.3.6), and
 * discard `discard`. Returns with Magdalene's offer open.
 */
function discardToHandSize(s: GameState, discard: string): GameState {
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = act(s, { type: "discard_to_hand_size" });
  return chooseNaming(s, discard);
}

describe("Magdalene Keino-Chemutai installs through the install procedure (CR 8.5.16)", () => {
  const MAGDALENE = "magdalene-keino-chemutai-cryptarchitect";
  const FILL = ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"];

  it("Magdalene's install of a discarded program over free memory has the Runner trash an installed program first (CR 8.5.6c, 3.9.3b)", () => {
    let s = fullRig({
      runnerIdentity: MAGDALENE,
      grip: [...FILL, "battering-ram"],
    });
    s = discardToHandSize(s, RAM);
    expect(s.cards[RAM]!.zone).toBe("runner:heap");
    const before = snapshot(s);
    s = chooseNaming(s, RAM);
    expect(optionNaming(s, SNEAKDOOR), "Sneakdoor Beta offered").toBeDefined();
    expect(optionNaming(s, KEYHOLE), "Keyhole offered").toBeDefined();
    s = trashFirst(s, KEYHOLE);
    expectStateDelta(before, s, {
      "runner.credits": -5,
      [`cards.${RAM}.zone`]: { from: "runner:heap", to: "runner:installed" },
      [`cards.${KEYHOLE}.zone`]: {
        from: "runner:installed",
        to: "runner:heap",
      },
    });
  });

  it("Magdalene installs a discarded Egret on a rezzed piece of ice (CR 1.13.6c)", () => {
    let s = rezzedIceOnHq({
      runnerIdentity: MAGDALENE,
      grip: [...FILL, "egret"],
    });
    s = discardToHandSize(s, EGRET);
    const before = snapshot(s);
    s = chooseNaming(s, EGRET);
    if (optionNaming(s, VANILLA)) s = chooseNaming(s, VANILLA);
    expectStateDelta(before, s, { "runner.credits": -2 });
    expect(egretHost(s), "Egret is hosted on the rezzed Vanilla").toBe(VANILLA);
  });
});

describe("Scrounge installs from the heap through the install procedure (CR 8.5.16)", () => {
  it("Scrounge's install of a program over free memory has the Runner trash an installed program first (CR 8.5.6c, 3.9.3b)", () => {
    // Six cards in the grip at the end of turn 1: Battering Ram, dealt
    // last, is the one discarded to hand size (CR 4.3.6).
    let s = fullRig({
      grip: [
        "scrounge",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "battering-ram",
      ],
    });
    s = toRunnerAction(endTurn(s));
    expect(s.cards[RAM]!.zone).toBe("runner:heap");
    const before = snapshot(s);
    s = act(s, { type: "play_event", cardId: "scrounge-1" });
    // Battering Ram is the only program in the heap.
    if (optionNaming(s, RAM) && !optionNaming(s, KEYHOLE)) {
      s = chooseNaming(s, RAM);
    }
    expect(optionNaming(s, SNEAKDOOR), "Sneakdoor Beta offered").toBeDefined();
    expect(optionNaming(s, KEYHOLE), "Keyhole offered").toBeDefined();
    s = trashFirst(s, KEYHOLE);
    // Scrounge costs 1[credit] to play; Battering Ram costs 5.
    expectStateDelta(before, s, {
      "runner.credits": -6,
      [`cards.${RAM}.zone`]: { from: "runner:heap", to: "runner:installed" },
      [`cards.${KEYHOLE}.zone`]: {
        from: "runner:installed",
        to: "runner:heap",
      },
    });
  });

  it("Scrounge installs Egret from the heap on a rezzed piece of ice (CR 1.13.6c)", () => {
    // Six cards in the grip at the end of the turn: Egret, dealt last, is
    // the one discarded to hand size (CR 4.3.6).
    let s = rezzedIceOnHq({
      grip: ["scrounge", "sure-gamble", "sure-gamble", "sure-gamble", "egret"],
    });
    s = toRunnerAction(endTurn(s));
    expect(s.cards[EGRET]!.zone).toBe("runner:heap");
    const before = snapshot(s);
    s = act(s, { type: "play_event", cardId: "scrounge-1" });
    if (optionNaming(s, EGRET)) s = chooseNaming(s, EGRET);
    if (optionNaming(s, VANILLA)) s = chooseNaming(s, VANILLA);
    // Scrounge costs 1[credit] to play; Egret costs 2.
    expectStateDelta(before, s, { "runner.credits": -3 });
    expect(egretHost(s), "Egret is hosted on the rezzed Vanilla").toBe(VANILLA);
  });
});

describe("Topan: Ormas Leader installs through the install procedure (CR 8.5.16)", () => {
  const TOPAN = "topan-ormas-leader";
  const topan = {
    type: "use_identity_ability",
    abilityId: "topan-install",
  } as const;

  it("Topan's install of a program over free memory has the Runner trash an installed program first, and pays 2 credits less (CR 8.5.6c, 3.9.3b)", () => {
    let s = fullRig({
      runnerIdentity: TOPAN,
      grip: ["sure-gamble", "sure-gamble", "battering-ram"],
    });
    const before = snapshot(s);
    s = act(s, topan);
    s = chooseNaming(s, RAM);
    expect(optionNaming(s, SNEAKDOOR), "Sneakdoor Beta offered").toBeDefined();
    expect(optionNaming(s, KEYHOLE), "Keyhole offered").toBeDefined();
    s = trashFirst(s, KEYHOLE);
    expectStateDelta(before, s, {
      "runner.credits": -3,
      [`cards.${RAM}.zone`]: { from: "runner:grip", to: "runner:installed" },
    });
    expect(s.cards[KEYHOLE]!.zone).toBe("runner:heap");
  });

  it("Topan installs Egret on a rezzed piece of ice, paying 2 credits less (CR 1.13.6c)", () => {
    let s = rezzedIceOnHq({
      runnerIdentity: TOPAN,
      grip: ["sure-gamble", "sure-gamble", "egret"],
    });
    const before = snapshot(s);
    s = act(s, topan);
    s = chooseNaming(s, EGRET);
    if (optionNaming(s, VANILLA)) s = chooseNaming(s, VANILLA);
    expect(s.runner.credits - before.runner.credits).toBe(0);
    expect(egretHost(s), "Egret is hosted on the rezzed Vanilla").toBe(VANILLA);
  });

  /**
   * Sahasrara installed with its 2 recurring credits, the Runner's pool
   * then set to 0 (how the pool emptied is not under test). Sneakdoor Beta
   * costs 4, 2 with Topan: only Sahasrara's credits can pay it.
   */
  function sahasraraAndEmptyPool(withSahasrara: boolean): GameState {
    let s = newGame({
      runnerIdentity: TOPAN,
      grip: ["sahasrara", "sneakdoor-beta", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(s);
    if (withSahasrara) s = runnerInstall(s, "sahasrara-1");
    s = toRunnerAction(s);
    s.runner.credits = withSahasrara ? 0 : 2; // set directly
    return s;
  }

  it("Topan's install can be paid with Sahasrara's install-only recurring credits when the credit pool is empty (CR 1.10.5, 1.16.4b)", () => {
    let s = sahasraraAndEmptyPool(true);
    const before = snapshot(s);
    s = act(s, topan);
    s = chooseNaming(s, SNEAKDOOR);
    // Sneakdoor Beta fits in memory; the Runner trashes nothing.
    if (ids(s).includes("choose-cards-done")) {
      s = act(s, { type: "choose_option", optionId: "choose-cards-done" });
    }
    expect(s.cards[SNEAKDOOR]!.zone).toBe("runner:installed");
    expectStateDelta(before, s, {
      [`cards.sahasrara-1.recurringCredits`]: -2,
    });
    expect(s.runner.credits).toBe(0);
  });

  it("control: Topan's install paid from 2 credits in the pool installs the same program", () => {
    let s = sahasraraAndEmptyPool(false);
    const before = snapshot(s);
    s = act(s, topan);
    s = chooseNaming(s, SNEAKDOOR);
    if (ids(s).includes("choose-cards-done")) {
      s = act(s, { type: "choose_option", optionId: "choose-cards-done" });
    }
    expectStateDelta(before, s, {
      "runner.credits": -2,
      [`cards.${SNEAKDOOR}.zone`]: {
        from: "runner:grip",
        to: "runner:installed",
      },
    });
  });
});
