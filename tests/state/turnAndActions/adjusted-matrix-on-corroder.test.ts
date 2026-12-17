/**
 * Adjusted Matrix installed on Corroder: Corroder gains AI and a "Lose
 * [click]: Break 1 subroutine" ability and keeps its own, written from the
 * CR and the printed text alone.
 *
 * - Adjusted Matrix (hardware, mod, install 5): "Install only on an
 *   icebreaker. Host icebreaker gains AI and "Interface → Lose [click]:
 *   Break 1 subroutine.""
 * - Corroder (icebreaker, fracter, strength 2): "Interface → 1[credit]:
 *   Break 1 barrier subroutine. 1[credit]: +1 strength."
 * - Enigma (code gate, strength 2): "[subroutine] The Runner loses [click].
 *   [subroutine] End the run." Ice Wall (barrier, strength 1): "[subroutine]
 *   End the run."
 * - CR 1.2.1: card text takes precedence over the rules.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { breakerStrength } from "../../../src/effects/continuous/iceStrength.js";
import { anyOrder } from "../../helpers/choices.js";

const CORRODER = "corroder-1";
const MATRIX = "adjusted-matrix-1";
const ENIGMA = "enigma-1";
const WALL = "ice-wall-1";

function must(s: GameState, action: Parameters<typeof applyAction>[1]) {
  const r = applyAction(s, action);
  expect(r.ok, r.ok ? "" : r.error).toBe(true);
  return r.ok ? r.state : s;
}

/** The subroutines broken this encounter, as the Runner sees the run. */
const broken = (s: GameState) =>
  engineIdView(s, "runner").run?.encounter?.broken;

/**
 * Enigma protecting HQ and Ice Wall protecting R&D, both unrezzed; on the
 * Runner's turn 1, Corroder installed, then Adjusted Matrix on it with
 * exactly 5 credits.
 */
function matrixOnCorroder(): { before: GameState; s: GameState } {
  let s = newGame({
    hq: ["enigma", "ice-wall"],
    grip: ["corroder", "adjusted-matrix"],
  });
  s = corpInstall(s, ENIGMA, { ice: "hq" });
  s = corpInstall(s, WALL, { ice: "rd" });
  s = endTurn(s);
  s = runnerInstall(s, CORRODER);
  s = toRunnerAction(s);
  // Exactly Adjusted Matrix's install cost: how the Runner got it is not under test.
  s.runner.credits = 5;
  const install = legalActions(s).find(
    (a) => a.type === "basic_install" && a.cardId === MATRIX,
  );
  expect(install).toEqual({
    type: "basic_install",
    cardId: MATRIX,
    destination: { kind: "host_card", hostId: CORRODER },
  });
  const before = s;
  return { before, s: act(s, install!) };
}

describe("Adjusted Matrix on Corroder (card text; CR 1.2.1)", () => {
  it("installing it on Corroder costs 5: 0 credits left; Corroder is an icebreaker, a fracter and AI", () => {
    const { s } = matrixOnCorroder();
    expect(s.runner.credits).toBe(0);
    expect(s.cards[MATRIX]!.hostId).toBe(CORRODER);
    expect(s.runner.installed).toContain(MATRIX);
    expect(anyOrder(s.cards[CORRODER]!.subtypes ?? [])).toEqual(
      anyOrder(["icebreaker", "fracter", "ai"]),
    );
  });

  it('on Enigma, Corroder\'s own pump still works, and the gained ability breaks the "lose [click]" subroutine for 1 click and no credits', () => {
    let { s } = matrixOnCorroder();
    // Two credits for the pump: how the Runner got them is not under test.
    s.runner.credits = 2;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [ENIGMA] });
    const abilities = legalActions(s).flatMap((a) =>
      a.type === "use_paid_ability" && a.cardId === CORRODER
        ? [a.abilityId]
        : [],
    );
    expect(abilities).toContain("corroder-pump");
    const gained = abilities.filter((id) => id !== "corroder-pump");
    expect(gained).toHaveLength(1);
    const label = s.cards[CORRODER]!.paidAbilities?.find(
      (p) => p.id === gained[0],
    )?.label;
    expect(label).toMatch(/lose \[click\]/i);
    expect(label).toMatch(/break 1 subroutine/i);

    // Corroder's own ability: 1 credit, +1 strength.
    expect(breakerStrength(s, CORRODER)).toBe(2);
    s = must(s, {
      type: "use_paid_ability",
      cardId: CORRODER,
      abilityId: "corroder-pump",
    });
    expect(s.runner.credits).toBe(1);
    expect(breakerStrength(s, CORRODER)).toBe(3);

    // The gained ability: lose a click, then pick the subroutine to break.
    const clicks = s.runner.clicks;
    s = must(s, {
      type: "use_paid_ability",
      cardId: CORRODER,
      abilityId: gained[0]!,
    });
    expect(s.runner.clicks).toBe(clicks - 1);
    expect(s.runner.credits).toBe(1);
    const options = s.pendingChoice?.options ?? [];
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(options).toHaveLength(2);
    const loseClick = options.filter((o) => /loses \[click\]/i.test(o.label));
    expect(loseClick).toHaveLength(1);
    s = must(s, { type: "choose_option", optionId: loseClick[0]!.id });
    expect(broken(s)).toEqual([true, false]);
    expect(s.runner.credits).toBe(1);
    expect(s.runner.clicks).toBe(clicks - 1);
  });

  it("on Ice Wall, Corroder still breaks the barrier subroutine for 1 credit", () => {
    let { s } = matrixOnCorroder();
    // One run on HQ ends the turn's clicks: play to the Runner's next turn.
    s = endTurn(s);
    s = endTurn(s);
    s.runner.credits = 1;
    s = startRun(s, "rd", "encounter_ice", 0, { rez: [WALL] });
    expect(
      legalActions(s).filter(
        (a) => a.type === "break_subroutine" && a.breakerId === CORRODER,
      ),
    ).toEqual([{ type: "break_subroutine", breakerId: CORRODER, subIndex: 0 }]);
    s = must(s, {
      type: "break_subroutine",
      breakerId: CORRODER,
      subIndex: 0,
    });
    expect(s.runner.credits).toBe(0);
    expect(broken(s)).toEqual([true]);
  });
});
