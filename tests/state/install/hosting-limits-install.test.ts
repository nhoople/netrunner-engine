/**
 * Hosting limits on Runner installs (CR 1.13.5, 1.13.6a).
 *
 * - CR 1.13.5: "A card can host any number of other objects, except where
 *   explicitly restricted by a card ability."
 * - CR 1.13.6a: "If a card has an ability describing the types and/or
 *   numbers of cards it can host, but it does not have an ability that
 *   directly hosts cards onto itself, then the card is permitted as an
 *   eligible installation destination for the types of cards listed, up to
 *   the number specified. A host card is chosen as an installation
 *   destination during step 8.5.16b of the installation process."
 * - Leprechaun (program): "Leprechaun can host up to 2 programs. The memory
 *   costs of hosted programs do not count against your memory limit."
 * - Djinn (program, daemon, not an icebreaker): "Djinn can host up to 3[mu]
 *   of non-icebreaker programs. ..." Djinn is itself a program, so
 *   Leprechaun may host it.
 *
 * Boomerang installed by Masterwork (v37):
 *
 * - Masterwork (v37): "Whenever a run begins, you may install 1 piece of
 *   hardware from your grip, paying 1[credit] more."
 * - Boomerang (hardware): "When you install this hardware, choose 1
 *   installed piece of ice. Use this hardware only during encounters with
 *   that ice."
 * - CR 8.5.16f: "When installed..." abilities meet their trigger
 *   conditions once the card is installed, so the Runner chooses among the
 *   installed ice, rezzed or not.
 *
 * Every game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const LEPRECHAUN = "leprechaun-1";

function ontoLeprechaun(cardId: string): Action {
  return {
    type: "basic_install",
    cardId,
    destination: { kind: "host_card", hostId: LEPRECHAUN },
  };
}

function listed(s: GameState, action: Action): boolean {
  return legalActions(s).some(
    (a) => JSON.stringify(a) === JSON.stringify(action),
  );
}

function leprechaunBoard(grip: string[]): GameState {
  let s = newGame({ grip: ["leprechaun", ...grip] });
  s = toRunnerAction(s);
  s.runner.credits = 30; // set directly: not what the test is about
  s = runnerInstall(s, LEPRECHAUN);
  return toRunnerAction(s);
}

describe("Leprechaun can host up to 2 programs, Djinn among them (CR 1.13.5, 1.13.6a)", () => {
  it("Djinn can be installed hosted on Leprechaun", () => {
    let s = leprechaunBoard(["djinn"]);
    expect(listed(s, ontoLeprechaun("djinn-1"))).toBe(true);
    s = act(s, ontoLeprechaun("djinn-1"));
    expect(s.cards["djinn-1"]!.zone).toBe("runner:installed");
    expect(s.cards[LEPRECHAUN]!.hostedCardIds ?? []).toContain("djinn-1");
  });

  it("a third program cannot be installed on Leprechaun once it hosts 2", () => {
    let s = leprechaunBoard(["djinn", "mantle", "sneakdoor-beta"]);
    s = act(s, ontoLeprechaun("djinn-1"));
    s = toRunnerAction(act(s, ontoLeprechaun("mantle-1")));
    expect(listed(s, ontoLeprechaun("sneakdoor-beta-1"))).toBe(false);
  });

  it("control: a second program can be installed on Leprechaun while it hosts 1", () => {
    let s = leprechaunBoard(["djinn", "mantle", "sneakdoor-beta"]);
    s = toRunnerAction(act(s, ontoLeprechaun("djinn-1")));
    expect(listed(s, ontoLeprechaun("sneakdoor-beta-1"))).toBe(true);
  });
});

describe("Masterwork (v37) installs Boomerang and the Runner chooses its ice (CR 8.5.16f)", () => {
  it("on a run's start, Masterwork installs Boomerang paying 1 more, and the Runner is asked to choose among the installed ice", () => {
    let s = newGame({
      hq: ["vanilla", "ice-wall"],
      grip: ["masterwork-v37", "boomerang"],
    });
    s = corpInstall(s, "vanilla-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = toRunnerAction(s);
    s.runner.credits = 10; // set directly: not what the test is about
    s = runnerInstall(s, "masterwork-v37-1");
    s = toRunnerAction(s);
    const before = snapshot(s);
    s = act(s, { type: "basic_run", serverId: "archives" });
    const offer = s.pendingChoice?.options.find((o) =>
      o.id.includes("boomerang-1"),
    );
    expect(offer, "Masterwork offers Boomerang").toBeDefined();
    s = act(s, { type: "choose_option", optionId: offer!.id });
    // Boomerang (2) plus Masterwork's 1 more.
    expectStateDelta(before, s, {
      "runner.credits": -3,
      "cards.boomerang-1.zone": { from: "runner:grip", to: "runner:installed" },
    });
    expect(s.pendingChoice?.chooser, "the Runner chooses").toBe("runner");
    const named = (id: string) =>
      (s.pendingChoice?.options ?? []).filter((o) => o.id.includes(id));
    expect(named("vanilla-1"), "Vanilla offered").toHaveLength(1);
    expect(named("ice-wall-1"), "Ice Wall offered").toHaveLength(1);
    s = act(s, { type: "choose_option", optionId: named("ice-wall-1")[0]!.id });
    expect(engineIdView(s, "corp").opponent.chosenIce).toEqual([
      { cardId: "boomerang-1", iceId: "ice-wall-1" },
    ]);
  });
});
