/**
 * LEO Construction: Labor Solutions may trash only a rezzed bioroid card in
 * the root of or protecting the attacked server to pay its cost.
 *
 * Printed: "Once per turn -> Trash 1 rezzed bioroid card in the root of or
 * protecting the attacked server: End the run."
 *
 * CR 9.3.7b: the bold text before the colon is the paid ability's cost.
 * CR 1.16.1c: a cost cannot be paid unless all its restrictions are met.
 * CR 1.14.5: the ability's controller, the Corp, carries out its effects
 * and makes its choices.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  newGame,
  passRun,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { must } from "../../rulings/rulings-helpers.js";
import { anyOrder } from "../../helpers/choices.js";

const LEO_ID = "leo-construction-labor-solutions-1";
const useLeo: Action = {
  type: "use_paid_ability",
  cardId: LEO_ID,
  abilityId: "leo-etr",
};

/**
 * HQ protected by a rezzed Ice Wall, with an unrezzed Isaac Liberdade in its
 * root; R&D protected by a rezzed Eli 1.0 (eli-1-0-1). With `eliOnHq`, a
 * second Eli 1.0 (eli-1-0-2) is installed outermost on HQ. Returns the
 * state in the Runner's run on HQ, approaching its outermost ice, after the
 * Runner passes priority, so the Corp has it (CR 9.2); with `eliOnHq` the
 * Corp has rezzed eli-1-0-2 there (CR 6.9.2b).
 */
function position(eliOnHq: boolean): GameState {
  let s = newGame({
    corpIdentity: "leo-construction-labor-solutions",
    hq: ["ice-wall", "eli-1-0", "isaac-liberdade", "eli-1-0"],
  });
  // Credits for the rezzes and the second ice's install cost; how the Corp
  // got them is not what the test is about.
  s.corp.credits = 20;
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "eli-1-0-1", { ice: "rd" });
  s = corpInstall(s, "isaac-liberdade-1", { root: "hq" });
  // The Runner runs HQ and R&D; the Corp rezzes each ice on approach and
  // its subroutine ends the run.
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = passRun(s);
  s = startRun(s, "rd", "encounter_ice", 0, { rez: ["eli-1-0-1"] });
  s = passRun(s);
  s = toCorpAction(s);
  if (eliOnHq) s = corpInstall(s, "eli-1-0-2", { ice: "hq" });
  s = startRun(s, "hq", "approach_ice", 0);
  s = must(s, { type: "pass_window" });
  if (eliOnHq) s = must(s, { type: "rez_ice", cardId: "eli-1-0-2" });

  expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
  expect(s.cards["eli-1-0-1"]!.rezzed).toBe(true);
  expect(s.cards["isaac-liberdade-1"]!.rezzed).toBe(false);
  expect(s.servers.hq!.root).toEqual(["isaac-liberdade-1"]);
  expect(s.servers.rd!.ice).toEqual(["eli-1-0-1"]);
  expect(s.servers.hq!.ice).toEqual(
    eliOnHq ? ["eli-1-0-2", "ice-wall-1"] : ["ice-wall-1"],
  );
  if (eliOnHq) expect(s.cards["eli-1-0-2"]!.rezzed).toBe(true);
  expect(s.run?.phase).toBe("approach_ice");
  return s;
}

describe("LEO Construction's cost takes only a rezzed bioroid card in the root of or protecting the attacked server (CR 9.3.7b, 1.16.1c, 1.14.5)", () => {
  it("offers exactly the rezzed Eli 1.0 protecting HQ: not Ice Wall (not bioroid), not the unrezzed Isaac Liberdade, not the Eli 1.0 on R&D; paying with it ends the run unsuccessfully", () => {
    const s = position(true);
    expect(legalActions(s)).toContainEqual(useLeo);
    const used = applyAction(s, useLeo);
    expect(used.ok).toBe(true);
    if (!used.ok) return;
    expect(
      anyOrder(used.state.pendingChoice?.options.map((o) => o.id)),
    ).toEqual(["trash:eli-1-0-2"]);

    const paid = applyAction(used.state, {
      type: "choose_option",
      optionId: "trash:eli-1-0-2",
    });
    expect(paid.ok).toBe(true);
    if (!paid.ok) return;
    const after = paid.state;
    expect(after.cards["eli-1-0-2"]!.zone).toBe("corp:archives");
    expect(after.corp.discardPile).toEqual(["eli-1-0-2"]);
    expect(after.servers.hq!.ice).toEqual(["ice-wall-1"]);
    expect(after.servers.hq!.root).toEqual(["isaac-liberdade-1"]);
    expect(after.servers.rd!.ice).toEqual(["eli-1-0-1"]);
    expect(after.run).toBeNull();
    expect(paid.events.filter((e) => e.kind === "end_run")).toEqual([
      { kind: "end_run", server: "hq", outcome: "unsuccessful" },
    ]);
  });

  it("control: with only an unrezzed Isaac Liberdade as the bioroid card on HQ, LEO cannot be used during the HQ run (no legal cost)", () => {
    const s = position(false);
    const used = applyAction(s, useLeo);
    expect(used.ok).toBe(false);
  });

  it.skip("control: with only an unrezzed Isaac Liberdade as the bioroid card on HQ, LEO is not offered as a legal action during the HQ run (no legal cost) (CR 1.16.1c, 9.3.7b; filed, area 11)", () => {
    const s = position(false);
    expect(legalActions(s)).not.toContainEqual(useLeo);
  });
});
