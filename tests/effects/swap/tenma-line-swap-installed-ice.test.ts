/**
 * Tenma Line (printed): "[click]: Swap 2 pieces of installed ice."
 *
 * Written from the rules (CR 8.8.1, 8.8.2, 8.8.3, 8.8.3a) and the printed
 * text only. Every game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Choose the open choice's option whose id names `cardId`. */
function chooseNaming(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (!option) {
    throw new Error(
      `no option names ${cardId}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: option.id });
}

/** Whether an option of the open choice names `cardId`. */
function offers(s: GameState, cardId: string): boolean {
  return (s.pendingChoice?.options ?? []).some((o) => o.id.includes(cardId));
}

const useTenma = (s: GameState) =>
  act(s, {
    type: "use_paid_ability",
    cardId: "tenma-line-1",
    abilityId: "tenma-swap",
  });

/**
 * Tenma Line rezzed in a remote, which Enigma protects unrezzed. Ice Wall
 * protects HQ: rezzed on the Runner's HQ run, with a Tranquilizer the Runner
 * hosted on it, and advanced once on the Corp's second turn. PAD Campaign
 * sits in a second remote. Returns the Corp's second turn, 2 clicks left.
 */
function board(): { s: GameState; tenmaRemote: string } {
  let s = newGame({
    hq: ["tenma-line", "ice-wall", "enigma", "pad-campaign"],
    grip: ["tranquilizer"],
  });
  // Credits are not what these tests are about: enough to rez and install.
  s.corp.credits = 10;
  s = corpInstall(s, "tenma-line-1", "new");
  const tenmaRemote = serverOf(s, "tenma-line-1");
  s = rez(s, "tenma-line-1");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "enigma-1", { ice: tenmaRemote });
  s = toRunnerAction(s);
  s = act(s, {
    type: "basic_install",
    cardId: "tranquilizer-1",
    destination: { kind: "host_ice", iceId: "ice-wall-1" },
  });
  // The Corp rezzes Ice Wall on approach; its subroutine ends the run.
  s = passRun(startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] }));
  s = toCorpAction(endTurn(s));
  s = advance(s, "ice-wall-1");
  s = corpInstall(s, "pad-campaign-1", "new");
  return { s, tenmaRemote };
}

describe("Tenma Line swaps 2 pieces of installed ice (CR 8.8.3, 8.8.3a)", () => {
  it("offers only installed ice, never Tenma Line or another non-ice card (printed text, CR 8.8.2)", () => {
    let { s } = board();
    s = useTenma(s);
    expect(offers(s, "ice-wall-1")).toBe(true);
    expect(offers(s, "enigma-1")).toBe(true);
    expect(offers(s, "tenma-line-1")).toBe(false);
    expect(offers(s, "pad-campaign-1")).toBe(false);
  });

  it("ice on two servers trade places; Ice Wall keeps its rez state, advancement counter and hosted Tranquilizer, Enigma stays unrezzed; a click is spent", () => {
    const { s: start, tenmaRemote } = board();
    const before = snapshot(start);
    let s = useTenma(start);
    s = chooseNaming(s, "ice-wall-1");
    if (s.pendingChoice) s = chooseNaming(s, "enigma-1");
    expectStateDelta(before, s, {
      "servers.hq.ice": { from: ["ice-wall-1"], to: ["enigma-1"] },
      [`servers.${tenmaRemote}.ice`]: {
        from: ["enigma-1"],
        to: ["ice-wall-1"],
      },
      "corp.clicks": -1,
    });
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    expect(s.cards["ice-wall-1"]?.advancementCounters).toBe(1);
    expect(s.cards["enigma-1"]?.rezzed).toBe(false);
    expect(s.cards["tranquilizer-1"]?.zone).toBe("runner:installed");
    expect(s.cards["tranquilizer-1"]?.hostId).toBe("ice-wall-1");
    expect(s.cards["tranquilizer-1"]?.virusCounters).toBe(
      before.cards["tranquilizer-1"]?.virusCounters,
    );
  });

  it("two ice protecting the same server trade positions (CR 8.8.1)", () => {
    let s = newGame({ hq: ["tenma-line", "ice-wall", "enigma"] });
    s.corp.credits = 10;
    s = corpInstall(s, "tenma-line-1", "new");
    s = rez(s, "tenma-line-1");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = toCorpAction(endTurn(s));
    const before = snapshot(s);
    s = useTenma(s);
    s = chooseNaming(s, "enigma-1");
    if (s.pendingChoice) s = chooseNaming(s, "ice-wall-1");
    expectStateDelta(before, s, {
      "servers.hq.ice": {
        from: ["enigma-1", "ice-wall-1"],
        to: ["ice-wall-1", "enigma-1"],
      },
    });
  });
});
