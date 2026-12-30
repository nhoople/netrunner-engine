/**
 * An ability that says "prevent a 'when encountered' ability" can still be used
 * after the Runner says no to another offer about the same encounter: the ice's
 * ability has not resolved yet (CR 9.9.1, 9.9.4d).
 *
 * - Hunting Grounds: "[interrupt], once per turn → 0[credit]: Prevent a 'when
 *   encountered' ability on a piece of ice."
 * - Femme Fatale: "Whenever you encounter the chosen ice, you may pay 1[credit]
 *   for each subroutine it has. If you do, bypass that ice."
 * - Tollbooth: "When the Runner encounters this ice, they must pay 3[credit],
 *   if able. If they do not, end the run."
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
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
import { walk } from "../../helpers/walk.js";
import { pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Femme Fatale's offer against the Tollbooth she chose, on R&D. */
function atFemmesOffer(...installed: string[]): GameState {
  let s = newGame({
    hq: ["tollbooth"],
    grip: ["femme-fatale", ...installed],
  });
  s.corp.credits = 20;
  s.runner.credits = 30;
  s = toRunnerAction(endTurn(corpInstall(s, "tollbooth-1", { ice: "rd" })));
  s = runnerInstall(s, "femme-fatale-1");
  s = pick(s, "tollbooth-1");
  for (const id of installed) s = runnerInstall(toRunnerAction(s), `${id}-1`);
  s = act(toRunnerAction(s), { type: "basic_run", serverId: "rd" });
  s = walk(s, (now) => legalActions(now).some((a) => a.type === "rez_ice"));
  s = act(s, { type: "rez_ice", cardId: "tollbooth-1" });
  return walk(s, (now) => now.pendingChoice !== null);
}
const prevention = {
  type: "use_paid_ability" as const,
  cardId: "hunting-grounds-1",
  abilityId: "hunting-grounds-prevent",
};

describe("Femme Fatale declined, Tollbooth's ability still to come", () => {
  it("without Hunting Grounds, the Runner pays Tollbooth 3 credits", () => {
    const s = atFemmesOffer();
    const after = pick(s, "decline");
    expect(after.runner.credits).toBe(s.runner.credits - 3);
  });

  it("with Hunting Grounds installed, they may prevent it and keep the credits", () => {
    const s = atFemmesOffer("hunting-grounds");
    const after = pick(s, "decline");
    expect(after.runner.credits).toBe(s.runner.credits);
    expect(legalActions(after)).toContainEqual(prevention);
    const kept = act(after, prevention);
    expect(kept.runner.credits).toBe(s.runner.credits);
    expect(kept.run!.encounter!.iceId).toBe("tollbooth-1");
  });
});

describe("Hunting Grounds, once per turn, already used this turn", () => {
  it("cannot prevent Tollbooth's ability again, so it resolves as the encounter begins: 3 credits (CR 6.9.3a)", () => {
    let s = newGame({ hq: ["tollbooth"], grip: ["hunting-grounds"] });
    s.corp.credits = 20;
    s = toRunnerAction(endTurn(corpInstall(s, "tollbooth-1", { ice: "rd" })));
    s.runner.credits = 30;
    s = runnerInstall(s, "hunting-grounds-1");
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["tollbooth-1"] });
    const before = s.runner.credits;
    s = passRun(act(s, prevention));
    expect(s.runner.credits, "prevented the first time").toBe(before);
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = walk(s, (now) => Boolean(now.run?.encounter));
    s = walk(s, (now) =>
      legalActions(now).some((a) => a.type === "pass_window"),
    );
    expect(s.run!.encounter!.iceId).toBe("tollbooth-1");
    expect(s.runner.credits).toBe(before - 3);
  });
});
