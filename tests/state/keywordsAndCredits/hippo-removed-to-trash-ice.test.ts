/**
 * Hippo is removed from the game to trash the ice the Runner fully broke,
 * written from the CR and the printed text alone.
 *
 * - Hippo (hardware): "The first time each turn you fully break the
 *   outermost piece of ice protecting the attacked server during a run, you
 *   may remove this hardware from the game to trash that ice."
 * - Ankusa (program): "Whenever this program fully breaks a barrier, add
 *   that barrier to HQ."
 * - Hostile Infrastructure (asset): "Whenever the Runner trashes a Corp card
 *   (including Hostile Infrastructure), do 1 net damage."
 * - CR 4.9.2: a card removed from the game moves to the removed-from-game
 *   zone, so it is not in the heap. CR 1.19.1: trashing moves the card to
 *   its owner's discard pile.
 * - CR 1.14.5: the controller of an ability carries out its effects, so the
 *   Runner is the one who trashes the ice.
 * - CR 9.2.8d: a player triggers their pending abilities in any order.
 * - CR 1.12.1, 1.12.2: a card that changes zones is a new object, and an
 *   effect on the old object does not apply to it.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import { ofKind } from "../../helpers/events.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  optionFor,
  rez,
  runnerInstall,
  runToAccess,
  serverOf,
  startRun,
  takeListed,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const HIPPO = "hippo-1";
const ICE_WALL = "ice-wall-1";
const ENIGMA = "enigma-1";

/** The two answers to Hippo's offer, as the Runner reads them. */
const ACCEPT = "Remove Hippo from the game to trash Ice Wall";
const DECLINE = "Decline";

/**
 * Corp turn 1: Hostile Infrastructure is installed and rezzed, then Enigma
 * and Ice Wall protect HQ, Ice Wall outermost. Runner turn 1: Hippo and
 * `breaker` are installed.
 */
function board(breaker: "corroder" | "ankusa"): GameState {
  let s = newGame({
    hq: ["hostile-infrastructure", "enigma", "ice-wall"],
    grip: ["hippo", breaker, "sure-gamble", "sure-gamble"],
  });
  // Credits for the rezzes, installs and breaks: not what is under test.
  s.corp.credits = 20;
  s = corpInstall(s, "hostile-infrastructure-1", "new");
  s = rez(s, "hostile-infrastructure-1");
  s = corpInstall(s, ENIGMA, { ice: "hq" });
  s = corpInstall(s, ICE_WALL, { ice: "hq" });
  s = endTurn(s);
  s.runner.credits = 20;
  s = runnerInstall(s, HIPPO);
  s = runnerInstall(s, `${breaker}-1`);
  expect(s.servers.hq.ice).toEqual([ICE_WALL, ENIGMA]);
  return s;
}

/** Run HQ and fully break Ice Wall: its one subroutine, with `breaker`. */
function fullyBreakIceWall(
  s: GameState,
  breaker: "corroder" | "ankusa",
): GameState {
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });
  if (breaker === "ankusa") {
    // Ankusa has strength 0, Ice Wall 1.
    s = act(s, {
      type: "use_paid_ability",
      cardId: "ankusa-1",
      abilityId: "ankusa-pump",
    });
  }
  return takeListed(s, {
    type: "break_subroutine",
    breakerId: `${breaker}-1`,
    subIndex: 0,
  }).state;
}

/** Hippo's offer is open: the Runner is asked, in words that say what each answer does. */
function expectHippoOffer(s: GameState): void {
  const choice = engineIdView(s, "runner").pendingChoice;
  expect(choice?.sourceId).toBe(HIPPO);
  expect(choice?.chooser).toBe("runner");
  expect(anyOrder(choice!.options.map((o) => o.label))).toEqual(
    anyOrder([ACCEPT, DECLINE]),
  );
}

describe("Hippo: removed from the game to trash the ice the Runner fully broke (card text; CR 1.2.1, 1.16.1)", () => {
  it("accepting removes Hippo from the game, not to the heap, and trashes Ice Wall to Archives, off the server; Enigma behind it stays (CR 4.9.2, 1.19.1)", () => {
    let s = fullyBreakIceWall(board("corroder"), "corroder");
    expectHippoOffer(s);
    s = act(s, optionFor(s, ACCEPT));

    expect(s.corp.discardPile).toContain(ICE_WALL);
    expect(s.servers.hq.ice).toEqual([ENIGMA]);
    expect(s.runner.installed).not.toContain(HIPPO);
    expect(s.runner.discardPile).not.toContain(HIPPO);
    expect(s.cards[HIPPO]!.zone).toBe("removed-from-game");
  });

  it("Hippo leaves the game and is not trashed on the way (CR 4.9.2, 1.19.1)", () => {
    const s = fullyBreakIceWall(board("corroder"), "corroder");
    const { events } = takeListed(s, optionFor(s, ACCEPT));
    expect(ofKind(events, "trash_card").map((e) => e.card)).not.toContain(
      HIPPO,
    );
    expect(ofKind(events, "remove_card_from_game").map((e) => e.card)).toEqual([
      HIPPO,
    ]);
  });

  it("control: declining leaves Hippo and Ice Wall where they are, and fully breaking Ice Wall again that turn offers nothing; the next turn it is offered again", () => {
    let s = fullyBreakIceWall(board("corroder"), "corroder");
    expectHippoOffer(s);
    s = act(s, optionFor(s, DECLINE));
    const unchanged = (x: GameState) => {
      expect(x.runner.installed).toContain(HIPPO);
      expect(x.servers.hq.ice).toEqual([ICE_WALL, ENIGMA]);
      expect(x.corp.discardPile).not.toContain(ICE_WALL);
    };
    unchanged(s);

    // The run goes on and ends; the Runner runs HQ again with their last click.
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(1);
    s = fullyBreakIceWall(s, "corroder");
    expect(s.pendingChoice).toBeNull();
    unchanged(s);

    s = toRunnerAction(toCorpAction(s));
    s = fullyBreakIceWall(s, "corroder");
    expectHippoOffer(s);
  });
});

describe("Hippo: the Runner is the one who trashes the ice (CR 1.14.5)", () => {
  it("Hostile Infrastructure does 1 net damage when the Runner trashes Ice Wall with Hippo (CR 1.14.5a)", () => {
    let s = fullyBreakIceWall(board("corroder"), "corroder");
    const before = snapshot(s);
    // To the Runner's next action, so the damage is done whenever it falls due.
    s = toRunnerAction(act(s, optionFor(s, ACCEPT)));
    expect(s.runner.hand).toHaveLength(before.runner.hand.length - 1);
  });

  it("the trash is recorded as the Runner's", () => {
    const s = fullyBreakIceWall(board("corroder"), "corroder");
    const { events } = takeListed(s, optionFor(s, ACCEPT));
    expect(
      ofKind(events, "trash_card")
        .filter((e) => e.card === ICE_WALL)
        .map((e) => e.by),
    ).toEqual(["runner"]);
  });

  it("control: declining Hippo trashes nothing, so Hostile Infrastructure does no damage", () => {
    let s = fullyBreakIceWall(board("corroder"), "corroder");
    const before = snapshot(s);
    s = toRunnerAction(act(s, optionFor(s, DECLINE)));
    expect(s.runner.hand).toEqual(before.runner.hand);
  });

  it("control: Hostile Infrastructure does 1 net damage when the Runner trashes a Corp card they access", () => {
    let s = board("corroder");
    const asset = "hostile-infrastructure-1";
    s = runToAccess(s, serverOf(s, asset), asset);
    const before = snapshot(s);
    s = toRunnerAction(act(s, { type: "trash_accessed", cardId: asset }));
    expect(s.corp.discardPile).toContain(asset);
    expect(s.runner.hand).toHaveLength(before.runner.hand.length - 1);
  });
});

describe("Hippo with Ankusa: both see the same full break, and the Runner orders them (CR 9.2.8d, 1.12.1)", () => {
  /** Ankusa has fully broken Ice Wall and both abilities are pending. */
  function bothPending(): GameState {
    const s = fullyBreakIceWall(board("ankusa"), "ankusa");
    const choice = engineIdView(s, "runner").pendingChoice;
    expect(choice?.chooser).toBe("runner");
    expect(anyOrder(choice?.options.map((o) => o.label))).toEqual(
      anyOrder(["Ankusa", "Hippo"]),
    );
    return s;
  }

  it("Hippo first: Ice Wall is trashed and stays in Archives, a new object Ankusa cannot add to HQ (CR 1.12.1, 1.12.2)", () => {
    let s = bothPending();
    s = act(s, optionFor(s, "Hippo"));
    expectHippoOffer(s);
    s = act(s, optionFor(s, ACCEPT));
    expect(s.corp.discardPile).toContain(ICE_WALL);
    expect(s.corp.hand).not.toContain(ICE_WALL);
    expect(s.servers.hq.ice).toEqual([ENIGMA]);
    expect(s.cards[HIPPO]!.zone).toBe("removed-from-game");
  });

  it("Ankusa first: Ice Wall is in HQ, a new object, and Hippo does not trash it out of HQ (CR 1.12.1, 1.12.2)", () => {
    let s = bothPending();
    s = act(s, optionFor(s, "Ankusa"));
    expect(s.corp.hand).toContain(ICE_WALL);
    const before = snapshot(s);
    // The rules do not say here whether Hippo still asks; if it does, the
    // Runner says yes.
    if (s.pendingChoice) s = act(s, optionFor(s, ACCEPT));
    expect(s.corp.hand).toEqual(before.corp.hand);
    expect(s.corp.discardPile).toEqual(before.corp.discardPile);
    expect(s.servers.hq.ice).toEqual([ENIGMA]);
    // No Corp card was trashed: Hostile Infrastructure does no damage, up to
    // the Runner's next action.
    s = toRunnerAction(s);
    expect(s.corp.discardPile).toEqual(before.corp.discardPile);
    expect(s.runner.hand).toEqual(before.runner.hand);
  });

  it("control: Hippo first and declined, Ankusa then adds Ice Wall to HQ and Hippo stays installed", () => {
    let s = bothPending();
    s = act(s, optionFor(s, "Hippo"));
    s = act(s, optionFor(s, DECLINE));
    expect(s.corp.hand).toContain(ICE_WALL);
    expect(s.corp.discardPile).not.toContain(ICE_WALL);
    expect(s.runner.installed).toContain(HIPPO);
  });
});
