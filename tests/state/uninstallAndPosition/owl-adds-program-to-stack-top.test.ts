/**
 * Owl's subroutine puts an installed program on top of the stack.
 *
 * Owl: "[subroutine] Add 1 installed program to the top of the stack."
 *
 * - CR 1.15.2: the player resolving an instruction chooses its targets; the
 *   subroutine is the Corp's, so the Corp chooses the program.
 * - CR 1.15.2c: "only counters in the play area and installed cards are
 *   valid targets": both installed programs may be chosen.
 * - CR 8.5.1b: "A card or counter is uninstalled when it stops being
 *   installed for any reason." The program added to the stack is no longer
 *   installed.
 *
 * The board is reached by legal moves: Owl protects HQ; the Runner installs
 * Corroder and Mimic from the grip, runs HQ, and the Corp rezzes Owl on
 * approach. The Runner breaks nothing (it has no credits left).
 */
import { describe, expect, it } from "vitest";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";

const OWL = "owl-1";
const CORRODER = "corroder-1";
const MIMIC = "mimic-1";

describe("Owl puts a program on top of the stack (CR 1.15.2, 8.5.1b)", () => {
  it("the Corp is offered Corroder and Mimic, picks Corroder: Corroder is the stack's top card and not installed, Mimic is still installed", () => {
    let s = newGame({ hq: ["owl"], grip: ["corroder", "mimic"] });
    s = corpInstall(s, OWL, { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, CORRODER);
    s = runnerInstall(s, MIMIC);
    expect(engineIdView(s, "runner").self.installed).toEqual(
      expect.arrayContaining([CORRODER, MIMIC]),
    );
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [OWL] });
    const deckBefore = [...s.runner.deck];
    s = passRun(s);

    expect(s.pendingChoice?.sourceId).toBe(OWL);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("corp");
    const ids = (s.pendingChoice?.options ?? []).map((o) => o.id);
    expect(ids).toHaveLength(2);
    const corroder = ids.find((id) => id.includes(CORRODER));
    const mimic = ids.find((id) => id.includes(MIMIC));
    expect(anyOrder([corroder ?? "", mimic ?? ""])).toEqual(anyOrder(ids));
    s = act(s, { type: "choose_option", optionId: corroder! });

    expect(s.runner.deck[0]).toBe(CORRODER);
    expect(s.runner.deck.slice(1)).toEqual(deckBefore);
    const installed = engineIdView(s, "runner").self.installed;
    expect(installed).not.toContain(CORRODER);
    expect(installed).toContain(MIMIC);
    expect(engineIdView(s, "runner").self.deckCount).toBe(
      deckBefore.length + 1,
    );
  });
});
