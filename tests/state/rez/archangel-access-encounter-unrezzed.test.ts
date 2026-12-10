/**
 * Archangel encountered while accessed from HQ or R&D is not rezzed by it
 * (area 7, rez and derez; written from the rules and printed text alone).
 *
 * Archangel: "When the Runner accesses this ice anywhere except in
 * Archives, you may pay 3[credit]. If you do, they encounter it."
 * "[subroutine] Trace[6]. If successful, add 1 installed Runner card to the
 * grip."
 *
 * CR 9.1.8h: "If a piece of ice is encountered while it is not installed,
 * its subroutines are active during that encounter." Its example: "The
 * Runner accesses Archangel from HQ, and the Corp uses its ability to force
 * the Runner to encounter it. Archangel's subroutine is active and can
 * resolve during that encounter."
 *
 * CR 8.1.1: "An asset, upgrade, or piece of ice is rezzed if it is
 * installed and faceup." CR 8.1.2: "To rez an unrezzed card is to turn it
 * faceup." Nothing in Archangel's text rezzes it, and a card in HQ or R&D
 * is not installed, so the encounter leaves it unrezzed where it was, and
 * the Corp pays only the 3 credits, not Archangel's rez cost of 4
 * (CR 8.1.2d). Ice cannot be stolen, and the Runner here does not trash
 * it, so it stays in HQ or R&D.
 *
 * Corroder installed gives the trace something to return to the grip, so
 * the encounter shows: the Catalyst has no link and does not boost, so
 * Trace[6] succeeds.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const ARCHANGEL = "archangel-1";
const CORRODER = "corroder-1";

type From = "hq" | "rd";

/**
 * Archangel in HQ or on top of R&D, Corroder installed, and the Runner
 * accessing Archangel in a run on that server: the Corp's offer to pay
 * 3 credits is open.
 */
function accessArchangel(from: From): GameState {
  // The Corp's mandatory draw takes the top card of R&D (CR 5.6.2), so
  // Archangel is dealt second to be on top once the turn begins.
  let s = newGame(
    from === "hq"
      ? { hq: ["archangel"], grip: ["corroder"] }
      : { rd: ["hedge-fund", "archangel"], grip: ["corroder"] },
  );
  s = endTurn(s);
  s = runnerInstall(s, CORRODER);
  s = startRun(s, from, "breach", null);
  s =
    from === "hq"
      ? accessFromHq(s, ARCHANGEL)
      : act(s, { type: "access_card", cardId: ARCHANGEL });
  return s;
}

/** The Corp answers Archangel's offer, then the run plays out passively. */
function answer(s: GameState, optionId: "accept" | "decline"): GameState {
  s = act(s, { type: "choose_option", optionId });
  if (s.run && !s.pendingChoice) s = passRun(s);
  // A successful trace: the Corp picks the installed card to return.
  const back = s.pendingChoice?.options.find((o) => o.id.includes(CORRODER));
  if (back) s = act(s, { type: "choose_option", optionId: back.id });
  return toRunnerAction(s);
}

const ZONE: Record<From, ZoneId> = { hq: "corp:hq", rd: "corp:rd" };

describe("Archangel encountered while accessed from HQ or R&D stays unrezzed where it was (CR 9.1.8h, 8.1.1)", () => {
  for (const from of ["hq", "rd"] as const) {
    const where = from === "hq" ? "HQ" : "R&D";

    it(`accessed from ${where}, the Corp pays 3 to make the Runner encounter Archangel: afterwards it is unrezzed in ${where} and the Corp paid only the 3 credits`, () => {
      const s = accessArchangel(from);
      const before = snapshot(s);
      const after = answer(s, "accept");
      // The encounter happened: the trace returned Corroder to the grip.
      expect(after.runner.hand).toContain(CORRODER);
      expect(after.runner.installed).not.toContain(CORRODER);
      expect(after.cards[ARCHANGEL]?.zone).toBe(ZONE[from]);
      expect(after.cards[ARCHANGEL]?.rezzed).toBe(false);
      expectStateDelta(before, after, { "corp.credits": -3 });
    });

    it(`control: accessed from ${where}, the Corp declines to pay, so the Runner does not encounter Archangel`, () => {
      const s = accessArchangel(from);
      const corpCredits = s.corp.credits;
      const after = answer(s, "decline");
      expect(after.runner.installed).toContain(CORRODER);
      expect(after.cards[ARCHANGEL]?.zone).toBe(ZONE[from]);
      expect(after.cards[ARCHANGEL]?.rezzed).toBe(false);
      expect(after.corp.credits).toBe(corpCredits);
    });
  }
});
