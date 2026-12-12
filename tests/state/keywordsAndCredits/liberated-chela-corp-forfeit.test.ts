/**
 * Liberated Chela: the Corp forfeits its only agenda to remove it from the
 * game.
 *
 * Liberated Chela: "[click][click][click][click][click], forfeit an agenda:
 * The Corp may forfeit an agenda to remove this resource from the game. If
 * they do not, add this resource to your score area as an agenda worth 2
 * agenda points."
 *
 * CR 8.2.5: "To forfeit an agenda is to move it from a player's score area
 * to the removed-from-game zone." CR 4.9.3: "Forfeiting an agenda removes
 * it from the game." With exactly one agenda in its score area, the Corp
 * has nothing left to choose once it forfeits.
 *
 * Setup by legal moves: the Corp installs, advances and scores Hostile
 * Takeover on turn 1; the Runner steals a second Hostile Takeover from HQ
 * and installs Liberated Chela on turn 1, then on turn 2 plays Amped Up
 * ("Gain [click][click][click]") for the fifth click and uses Liberated
 * Chela, forfeiting the stolen agenda.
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
import {
  act,
  endTurn,
  installAndScore,
  newGame,
  play,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { passIdle } from "../../../src/demo/passIdle.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

const CHELA = "liberated-chela-1";
const CORP_AGENDA = "hostile-takeover-1";
const STOLEN = "hostile-takeover-2";

/** The game with the Corp asked whether to forfeit an agenda. */
function chelaUsed(): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "hostile-takeover"],
    grip: ["liberated-chela", "amped-up", "sure-gamble"],
  });
  s = installAndScore(s, CORP_AGENDA);
  // The default test identity offers to add a card from Archives to HQ
  // when an agenda is scored; the Corp declines.
  if (s.pendingChoice) {
    s = act(s, { type: "choose_option", optionId: "decline" });
  }
  s = startRun(endTurn(s), "hq", "breach", null);
  s = accessFromHq(s, STOLEN);
  s = toRunnerAction(s);
  expect(s.cards[STOLEN]?.zone, "setup: the Runner stole one").toBe(
    "runner:score",
  );
  s = runnerInstall(s, CHELA);
  s = toRunnerAction(endTurn(endTurn(s)));
  s = play(s, "amped-up-1");
  s = act(s, {
    type: "use_paid_ability",
    cardId: CHELA,
    abilityId: "liberated-chela-forfeit",
  });
  expect(s.pendingChoice?.chooser, "setup: the Corp is asked").toBe("corp");
  expect(s.pendingChoice?.sourceId, "setup: by Liberated Chela").toBe(CHELA);
  return s;
}

interface Outcome {
  chela?: string;
  corpAgenda?: string;
  choiceOpen: boolean;
}

/**
 * What the Corp's answer leads to: `decline` is the option that does not
 * forfeit; `forfeit` is the one other option, which must be the only other.
 */
function answer(s: GameState, which: "decline" | "forfeit"): Outcome {
  const ids = s.pendingChoice!.options.map((o) => o.id);
  expect(ids, "the Corp may decline").toContain("decline");
  const others = ids.filter((id) => id !== "decline");
  expect(others.length, "one option forfeits").toBe(1);
  const optionId = which === "decline" ? "decline" : others[0]!;
  const r = applyAction(s, { type: "choose_option", optionId });
  if (!r.ok) throw new Error(`${optionId}: ${r.error}`);
  const end = passIdle(r.state);
  return {
    chela: end.cards[CHELA]?.zone,
    corpAgenda: end.cards[CORP_AGENDA]?.zone,
    choiceOpen: Boolean(end.pendingChoice),
  };
}

describe("Liberated Chela: the Corp forfeits its only agenda (CR 8.2.5)", () => {
  it("control: the agenda the Runner forfeits to pay Liberated Chela's cost is removed from the game (CR 8.2.5)", () => {
    const s = chelaUsed();
    expect(s.cards[STOLEN]?.zone).toBe("removed-from-game");
  });

  it("control: if the Corp does not forfeit, Liberated Chela goes to the Runner's score area and the Corp keeps its agenda", () => {
    const s = chelaUsed();
    expect(answer(s, "decline")).toEqual({
      chela: "runner:score",
      corpAgenda: "corp:score",
      choiceOpen: false,
    });
  });

  it("with exactly one agenda in its score area, the Corp forfeiting removes Liberated Chela from the game and opens no further choice", () => {
    const out = answer(chelaUsed(), "forfeit");
    expect(out.corpAgenda, "the Corp's agenda").not.toBe("corp:score");
    expect(out.chela, "Liberated Chela").toBe("removed-from-game");
    expect(out.choiceOpen, "a further choice opens").toBe(false);
  });

  it("the agenda the Corp forfeits leaves its score area for the removed-from-game zone, not Archives (CR 8.2.5, 4.9.3)", () => {
    const out = answer(chelaUsed(), "forfeit");
    expect(out.corpAgenda, "the Corp's forfeited agenda").toBe(
      "removed-from-game",
    );
  });
});
