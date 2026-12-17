/**
 * Dedicated Processor installed on Corroder: Corroder gains a strength
 * ability and keeps its own. Written from the printed text alone.
 *
 * - Dedicated Processor (hardware, mod, install 2): "Install Dedicated
 *   Processor on a non-AI icebreaker. Host icebreaker gains
 *   '2[credit]: +4 strength.'"
 * - Corroder (program, icebreaker, fracter, strength 2): "Interface →
 *   1[credit]: Break 1 barrier subroutine. 1[credit]: +1 strength."
 * - Ice Wall (barrier, rez 1, strength 1): "[subroutine] End the run."
 * - CR 1.2.1: card text wins on a direct contradiction. Nothing in
 *   Dedicated Processor gives its host the AI subtype or takes Corroder's
 *   own abilities away.
 */
import { describe, expect, it } from "vitest";
import { effectiveBreakerStrength, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { must } from "../../rulings/rulings-helpers.js";

const CORRODER = "corroder-1";
const DP = "dedicated-processor-1";

const corroderPump: Action = {
  type: "use_paid_ability",
  cardId: CORRODER,
  abilityId: "corroder-pump",
};

/**
 * Corroder installed, Dedicated Processor in the grip with 4 credits, Ice
 * Wall unrezzed protecting HQ.
 */
function board(): GameState {
  let s = newGame({
    grip: ["corroder", "dedicated-processor"],
    hq: ["ice-wall"],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = toRunnerAction(s);
  s = runnerInstall(s, CORRODER);
  // The Runner's pool before Dedicated Processor is installed, as the case
  // states it; how the credits got there is not what the test is about.
  s.runner.credits = 4;
  return s;
}

/** The paid abilities `legalActions` lists on Corroder. */
function corroderAbilities(s: GameState): string[] {
  return legalActions(s)
    .filter(
      (a): a is Extract<Action, { type: "use_paid_ability" }> =>
        a.type === "use_paid_ability" && a.cardId === CORRODER,
    )
    .map((a) => a.abilityId);
}

describe("Dedicated Processor on Corroder (card text; CR 1.2.1)", () => {
  it("installing Dedicated Processor on Corroder costs 2 credits, and Corroder stays a non-AI icebreaker fracter", () => {
    let s = board();
    s = act(s, {
      type: "basic_install",
      cardId: DP,
      destination: { kind: "host_card", hostId: CORRODER },
    });
    expect(s.runner.credits).toBe(2);
    expect(s.cards[DP]!.hostId).toBe(CORRODER);
    expect(s.runner.installed).toContain(DP);
    expect([...(s.cards[CORRODER]!.subtypes ?? [])].sort()).toEqual([
      "fracter",
      "icebreaker",
    ]);
  });

  it("during an encounter with rezzed Ice Wall, the gained '2[credit]: +4 strength' spends 2 credits and makes Corroder strength 6, and Corroder's own 1[credit] +1 strength is still offered", () => {
    let s = board();
    s = act(s, {
      type: "basic_install",
      cardId: DP,
      destination: { kind: "host_card", hostId: CORRODER },
    });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(s.runner.credits).toBe(2);
    expect(effectiveBreakerStrength(s, CORRODER)).toBe(2);

    // Two strength abilities on Corroder: its own and the gained one.
    const abilities = corroderAbilities(s);
    expect(abilities).toContain("corroder-pump");
    expect(abilities).toHaveLength(2);
    const gained = abilities.find((id) => id !== "corroder-pump")!;

    // Corroder's own ability still works: 1 credit, +1 strength.
    const pumped = must(s, corroderPump);
    expect(pumped.runner.credits).toBe(1);
    expect(effectiveBreakerStrength(pumped, CORRODER)).toBe(3);

    // The gained ability: 2 credits, +4 strength.
    const boosted = must(s, {
      type: "use_paid_ability",
      cardId: CORRODER,
      abilityId: gained,
    });
    expect(boosted.runner.credits).toBe(0);
    expect(effectiveBreakerStrength(boosted, CORRODER)).toBe(6);
  });
});
