/**
 * "Unless the Runner spends [click]" asks the Runner, also when paying the
 * ability's own cost first opened a choice for the Corp (CR 1.10, 1.16.11b).
 *
 * M.I.C., printed: "[trash]: End the run unless the Runner spends [click].
 * Use this ability only during a run on this server." (rez cost 6). Ob
 * Superheavy Logistics, printed: "Once per turn → When you trash a rezzed
 * card, except during installation, you may search R&D for 1 card with a
 * printed rez cost exactly 1[credit] less than the trashed card's printed rez
 * cost. Install and rez the card you found, ignoring credit costs." Hostile
 * Infrastructure's printed rez cost is 5.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { corpInstall, endTurn, newGame } from "../../helpers/game.js";
import { startRunAt } from "../../helpers/setup.js";
import { step } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const FOUND = "hostile-infrastructure-1";

/**
 * On a run on R&D, the Corp trashes M.I.C. for its ability, then finds,
 * installs and rezzes Hostile Infrastructure with Ob Superheavy Logistics.
 * Stops at the choice that opens next.
 */
function micTrashedAndCardFound(): GameState {
  let s = newGame({
    hq: ["m-i-c"],
    rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hostile-infrastructure"],
    corpIdentity: "ob-superheavy-logistics-extract-export-excel",
  });
  s = endTurn(corpInstall(s, "m-i-c-1", { ice: "rd" }));
  // Set directly: the credits to rez M.I.C.
  s.corp.credits = 6;
  s = startRunAt(s, "rd", "encounter_ice", 0, { rez: ["m-i-c-1"] });
  s = step(s, {
    type: "use_paid_ability",
    cardId: "m-i-c-1",
    abilityId: "mic-trash-etr",
  });
  for (const optionId of [
    "search",
    `choose-card:${FOUND}`,
    "install-dest:__new_remote__",
  ]) {
    expect(s.pendingChoice!.chooser).toBe("corp");
    s = step(s, { type: "choose_option", optionId });
  }
  expect(s.cards["m-i-c-1"]!.zone).toBe("corp:archives");
  expect(s.cards[FOUND]!.rezzed).toBe(true);
  return s;
}

describe("M.I.C. trashed for its ability with Ob Superheavy Logistics: the Corp's search comes first, then the Runner is asked for the click", () => {
  it("the Runner spends 1 click and the run goes on (CR 1.16.11b)", () => {
    let s = micTrashedAndCardFound();
    const { runner, corp } = s;
    expect(s.pendingChoice!.chooser).toBe("runner");
    s = step(s, { type: "choose_option", optionId: "unless-pay" });
    expect(s.runner.clicks).toBe(runner.clicks - 1);
    expect(s.corp.clicks).toBe(corp.clicks);
    expect(s.run?.attackedServerId).toBe("rd");
  });

  it("the Runner does not: the run ends and they keep the click (CR 1.16.11b)", () => {
    let s = micTrashedAndCardFound();
    const { clicks } = s.runner;
    expect(s.pendingChoice!.chooser).toBe("runner");
    s = step(s, { type: "choose_option", optionId: "unless-instruction" });
    expect(s.run).toBeNull();
    expect(s.runner.clicks).toBe(clicks);
  });
});
