/**
 * Kitsune: "[subroutine] You may choose 1 card in HQ. If you do, the Runner
 * breaches HQ. During this breach, the Runner cannot access cards in the
 * root of HQ, and the first card they access must be the chosen card. When
 * the breach ends, trash this ice."
 *
 * The breach is a normal breach of HQ (CR 7.3.1) except as printed: the
 * random access limit is set before the first access, 1 by default
 * (CR 7.3.5, 7.3.5a), raised by an "access additional cards" ability
 * (7.3.5b). The chosen card is taken from the Corp's hand, so it counts
 * toward that limit (7.3.5). Once the chosen card is accessed, any further
 * card from HQ is a random candidate as usual (7.3.4a).
 *
 * Kitsune protects R&D; HQ holds only Hostile Takeovers, so each card
 * accessed from HQ is stolen (CR 7.1.6) and the Runner's score area shows
 * which ones were accessed. Every game is set up by legal actions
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

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const KITSUNE = "kitsune-1";

function take(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * HQ holds `agendas` Hostile Takeovers and nothing else when Kitsune's
 * subroutine resolves: the Corp installs Kitsune on R&D and its drawn card
 * in a remote. With `docklands`, the Runner installs Docklands Pass ("The
 * first time each turn you breach HQ, access 1 additional card.") first.
 * The Runner runs R&D, the Corp rezzes Kitsune and, its subroutine
 * unbroken, chooses `chosen`. Returns the state at the breach's first
 * access.
 */
function kitsuneChooses(
  agendas: number,
  chosen: string,
  docklands = false,
): GameState {
  let s = newGame({
    hq: ["kitsune", ...Array<string>(agendas).fill("hostile-takeover")],
    grip: docklands ? ["docklands-pass"] : [],
  });
  s = corpInstall(s, KITSUNE, { ice: "rd" });
  s = corpInstall(s, "corp-asset-1", "new");
  s = endTurn(s);
  if (docklands) s = runnerInstall(s, "docklands-pass-1");
  s = toRunnerAction(s);
  expect(s.corp.hand).toHaveLength(agendas);
  s = startRun(s, "rd", "encounter_ice", 0, { rez: [KITSUNE] });
  s = passRun(s);
  expect(s.pendingChoice?.chooser).toBe("corp");
  return act(s, { type: "choose_option", optionId: `kitsune:${chosen}` });
}

/** Take the next access from HQ the breach offers and steal the agenda; returns the state and the agenda accessed. */
function accessNext(s: GameState): { s: GameState; accessed: string } {
  const access = legalActions(s).find((a) => a.type === "access_card");
  if (!access) {
    throw new Error(`no access offered at ${s.timingKey}`);
  }
  s = take(s, access);
  const steal = legalActions(s).find((a) => a.type === "steal_agenda");
  if (!steal || steal.type !== "steal_agenda") {
    throw new Error(`no agenda to steal at ${s.timingKey}`);
  }
  return { s: take(s, steal), accessed: steal.cardId };
}

describe("Kitsune's breach of HQ starts with the chosen card (CR 7.3, 7.3.5)", () => {
  for (const chosen of ["hostile-takeover-1", "hostile-takeover-2"]) {
    it(`the first card the Runner accesses is the one the Corp chose (${chosen}), and with the default access limit it is the only one (CR 7.3.5a)`, () => {
      let s = kitsuneChooses(2, chosen);
      const first = accessNext(s);
      s = first.s;
      expect(first.accessed).toBe(chosen);
      expect(legalActions(s).some((a) => a.type === "access_card")).toBe(false);
      s = passRun(s);
      expect(s.runner.scoreArea).toEqual([chosen]);
      expect(s.corp.hand).toHaveLength(1);
      // "When the breach ends, trash this ice."
      expect(s.cards[KITSUNE]!.zone).toBe("corp:archives");
    });
  }

  it("with Docklands Pass the limit is 2: the chosen card first, then 1 more card from HQ (CR 7.3.4a, 7.3.5b)", () => {
    let s = kitsuneChooses(3, "hostile-takeover-2", true);
    const first = accessNext(s);
    expect(first.accessed).toBe("hostile-takeover-2");
    const second = accessNext(first.s);
    expect(["hostile-takeover-1", "hostile-takeover-3"]).toContain(
      second.accessed,
    );
    s = second.s;
    expect(legalActions(s).some((a) => a.type === "access_card")).toBe(false);
    s = passRun(s);
    expect(s.runner.scoreArea).toHaveLength(2);
    expect(s.corp.hand).toHaveLength(1);
    expect(s.cards[KITSUNE]!.zone).toBe("corp:archives");
  });
});
