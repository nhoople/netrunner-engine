/**
 * Mirāju derezzes itself and sends the Runner to Archives after an
 * encounter in which its printed subroutine was broken (area 7, rez and
 * derez; written from the rules and printed text alone).
 *
 * Mirāju: "Whenever an encounter with this ice ends, if the Runner broke
 * its printed subroutine, the Runner moves to the outermost position of
 * Archives instead of passing this ice. They may jack out. Derez this ice."
 *
 * CR 8.1.3: "To derez a rezzed card is to turn it facedown." CR 8.1.3a:
 * "Cards are only derezzed by card effects." The derez comes after the
 * offer to jack out in the same ability, so it happens whether the Runner
 * jacks out or not. Gordian Blade: "1[credit]: Break 1 code gate
 * subroutine." (strength 2; Mirāju is a code gate of strength 0).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

const MIRAJU = "miraju-1";
const GORDIAN = "gordian-blade-1";

function step(s: GameState, action: Parameters<typeof applyAction>[1]) {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Mirāju protecting HQ, Gordian Blade installed, the Runner encountering
 * Mirāju (rezzed on approach) on a run on HQ, breaks its subroutine with
 * Gordian Blade and passes until the encounter ends and a choice opens.
 */
function brokenAndEnded(): GameState {
  let s = newGame({ hq: ["miraju"], grip: ["gordian-blade"] });
  setZone(s, "corp:hq", [MIRAJU]);
  s = corpInstall(s, MIRAJU, { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, GORDIAN);
  // The Runner's pool, to pay for the break: how it got there is not under test.
  s.runner.credits = 5;
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [MIRAJU] });
  expect(s.cards[MIRAJU]?.rezzed).toBe(true);
  const brk = legalActions(s).find(
    (a) =>
      a.type === "break_subroutine" &&
      a.breakerId === GORDIAN &&
      a.subIndex === 0,
  );
  expect(brk, "Gordian Blade may break Mirāju's subroutine").toBeDefined();
  s = step(s, brk!);
  for (let i = 0; i < 10 && !s.pendingChoice && s.run; i++) {
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass) break;
    s = step(s, pass);
  }
  return s;
}

function choose(s: GameState, part: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(part));
  expect(option, `an option "${part}"`).toBeDefined();
  return step(s, { type: "choose_option", optionId: option!.id });
}

describe("Mirāju: after an encounter where its printed subroutine was broken, the Runner moves to Archives and Mirāju is derezzed (CR 8.1.3)", () => {
  it("the Runner continues: the run goes on against Archives and Mirāju is unrezzed", () => {
    let s = brokenAndEnded();
    s = choose(s, "continue");
    expect(s.run?.attackedServerId).toBe("archives");
    expect(s.cards[MIRAJU]?.zone).toBe("server:hq:ice");
    expect(s.cards[MIRAJU]?.rezzed).toBe(false);
  });

  it("the Runner jacks out: the run ends and Mirāju is unrezzed", () => {
    let s = brokenAndEnded();
    expect(s.run?.attackedServerId).toBe("archives");
    s = choose(s, "jack-out");
    expect(s.run).toBeNull();
    expect(s.cards[MIRAJU]?.zone).toBe("server:hq:ice");
    expect(s.cards[MIRAJU]?.rezzed).toBe(false);
  });
});
