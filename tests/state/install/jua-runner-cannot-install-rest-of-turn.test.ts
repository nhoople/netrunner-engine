/**
 * Jua (row R27): "When the Runner encounters this ice, they cannot install
 * cards for the remainder of the turn."
 *
 * - CR 1.2.2: "If a rule or ability directs something to happen, but
 *   another effect states that it cannot happen, the "cannot" ability takes
 *   precedence."
 *
 * So after the Runner encounters Jua, neither the Runner's install action
 * nor an install by a card ability (Modded: "Install a program or piece of
 * hardware, lowering the install cost by 3.") puts a card into play this
 * turn. Ice the Runner only approaches unrezzed is not encountered
 * (CR 6.9.2c), which is the control. Every game is set up by legal moves
 * (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import {
  corpInstall,
  endTurn,
  newGame,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const JUA = "jua-1";
const CORRODER = "corroder-1";
const MODDED = "modded-1";

const installCorroder: Action = {
  type: "basic_install",
  cardId: CORRODER,
  destination: { kind: "installed" },
};

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(`${action.type} at ${s.timingKey}: ${result.error}`);
  }
  return result.state;
}

function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/**
 * Jua protects HQ; the Runner (Corroder and Modded in the grip) runs HQ,
 * the Corp rezzes Jua on approach when `encounter` (else the Runner passes
 * it unrezzed), and the run is played to its end (Jua's subroutine finds
 * no installed Runner card). Returns at the Runner's next action, with
 * three clicks left.
 */
function afterRunPastJua(encounter: boolean): GameState {
  let s = newGame({ hq: ["jua"], grip: ["corroder", "modded"] });
  // Set directly: credits to rez Jua and to install; not under test.
  s.corp.credits = 10;
  s = corpInstall(s, JUA, { ice: "hq" });
  s = toRunnerAction(s);
  s.runner.credits = 10;
  s = step(s, { type: "basic_run", serverId: "hq" });
  for (let i = 0; i < 80 && s.run; i++) {
    if (s.pendingChoice) {
      const ids = optionIds(s);
      s = step(s, {
        type: "choose_option",
        optionId: ids.find((id) => id === "breach") ?? ids[0]!,
      });
      continue;
    }
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next =
      (encounter
        ? legal.find((a) => a.type === "rez_ice" && a.cardId === JUA)
        : undefined) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  expect(s.cards[JUA]!.rezzed).toBe(encounter);
  return toRunnerAction(s);
}

/** Play Modded and take the install it offers, if any. */
function playModded(s: GameState): GameState {
  const played = applyAction(s, { type: "play_event", cardId: MODDED });
  expect(played.ok, "Modded is played").toBe(true);
  if (!played.ok) return s;
  s = played.state;
  for (let i = 0; i < 5 && s.pendingChoice; i++) {
    const ids = optionIds(s);
    s = step(s, {
      type: "choose_option",
      optionId: ids.find((id) => id.includes(CORRODER)) ?? ids[0]!,
    });
  }
  return s;
}

describe("Jua: the Runner cannot install cards for the remainder of the turn after encountering it (CR 1.2.2)", () => {
  it("the Runner's install action is not offered after encountering Jua (CR 1.2.2)", () => {
    const s = afterRunPastJua(true);
    expect(legalActions(s)).not.toContainEqual(installCorroder);
    expect(applyAction(s, installCorroder).ok).toBe(false);
    expect(s.runner.installed).not.toContain(CORRODER);
  });

  it("an install by a card ability (Modded) installs nothing after encountering Jua (CR 1.2.2)", () => {
    const s = playModded(afterRunPastJua(true));
    expect(s.runner.installed).not.toContain(CORRODER);
  });

  it("control: when the Runner passes Jua unrezzed, without encountering it, the install action is offered", () => {
    const s = afterRunPastJua(false);
    expect(legalActions(s)).toContainEqual(installCorroder);
    expect(step(s, installCorroder).runner.installed).toContain(CORRODER);
  });

  it("control: when the Runner passes Jua unrezzed, Modded installs the program, paying 3 less (Corroder costs 2)", () => {
    const before = afterRunPastJua(false);
    const s = playModded(before);
    expect(s.runner.installed).toContain(CORRODER);
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it('the restriction ends with the turn: on the Runner\'s next turn the install action is offered again (printed text: "for the remainder of the turn")', () => {
    let s = afterRunPastJua(true);
    s = toRunnerAction(endTurn(endTurn(s)));
    expect(legalActions(s)).toContainEqual(installCorroder);
  });
});
