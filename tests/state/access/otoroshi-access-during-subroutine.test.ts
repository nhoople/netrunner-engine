/**
 * Otoroshi: "[subroutine] You may place up to 3 advancement counters on 1
 * card installed in the root of a remote server. If you do, the Runner
 * accesses that card unless they pay 3[credit]."
 *
 * The access is part of the subroutine's resolution: it happens while the
 * Runner is encountering Otoroshi, not in a later breach. Accessing is the
 * Corp showing the card to the Runner for potential interaction (CR 7.1.1);
 * during the access the Runner has their mid-access opportunity, before
 * stealing an accessed agenda (CR 7.1.4), and may pay the trash cost of an
 * accessed card to trash it (CR 7.1.5). So when the Runner jacks out after
 * the encounter, before any breach, the card was still accessed: the agenda
 * is already stolen (CR 7.1.6), the asset already trashed.
 *
 * Otoroshi protects HQ; the card it names is in the root of a remote. Every
 * game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const OTOROSHI = "otoroshi-1";

function take(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Test-local: pass every priority window (no other action) until `stop`
 * holds. Throws when a pass is not listed first.
 */
function passUntil(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 40; i++) {
    if (stop(s)) return s;
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass) {
      throw new Error(
        `passUntil: no pass at ${s.timingKey} (${legalActions(s)
          .map((a) => a.type)
          .join(", ")})`,
      );
    }
    s = take(s, pass);
  }
  throw new Error("passUntil: the stop was not reached");
}

const listed = (s: GameState, type: Action["type"]) =>
  legalActions(s).some((a) => a.type === type);

/**
 * The Corp installs Otoroshi protecting HQ and `target` alone in a new
 * remote; on the Runner's turn they run HQ, the Corp rezzes Otoroshi, and
 * the Runner, with no icebreaker, lets its subroutine resolve. The Corp
 * places 3 advancement counters on `target`. Returns the state where the
 * Runner chooses to pay 3 or to access.
 */
function otoroshiFires(target: string): { s: GameState; remote: string } {
  let s = newGame({ hq: ["otoroshi", target] });
  const targetId = `${target}-1`;
  s = corpInstall(s, OTOROSHI, { ice: "hq" });
  s = corpInstall(s, targetId, "new");
  const remote = serverOf(s, targetId);
  s = endTurn(s);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [OTOROSHI] });
  s = passRun(s);
  // The Corp's choice: place 3 counters on the card in the remote's root.
  expect(s.pendingChoice?.chooser).toBe("corp");
  s = act(s, {
    type: "choose_option",
    optionId: `otoroshi:${targetId}:3`,
  });
  expect(s.pendingChoice?.chooser).toBe("runner");
  return { s, remote };
}

/** From the Runner's pay-or-access choice, choose to be accessed. */
function chooseAccess(s: GameState): GameState {
  const access = s.pendingChoice?.options.find((o) => o.id === "access-card");
  if (!access) throw new Error("no access option on Otoroshi's choice");
  return take(s, { type: "choose_option", optionId: access.id });
}

/** Pass on to the jack out point after Otoroshi and jack out (CR 6.9.4c). */
function jackOut(s: GameState): GameState {
  s = passUntil(s, (x) => listed(x, "jack_out"));
  s = take(s, { type: "jack_out" });
  return passUntil(s, (x) => !x.run);
}

describe("Otoroshi's access happens while its subroutine resolves (CR 7.1.1, 7.1.4)", () => {
  it("the Runner steals the agenda Otoroshi names during the encounter, and it stays stolen when they jack out before any breach (CR 7.1.4, 7.1.6)", () => {
    let { s } = otoroshiFires("hostile-takeover");
    s = chooseAccess(s);
    // Still encountering Otoroshi: the steal is offered now, not in a breach.
    expect(getPublicView(s, "runner").run?.attackedServerId).toBe("hq");
    expect(
      legalActions(s).some(
        (a) => a.type === "steal_agenda" && a.cardId === "hostile-takeover-1",
      ),
    ).toBe(true);
    s = take(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
    const before = snapshot(s);
    s = jackOut(s);
    expect(getPublicView(s, "runner").run).toBeNull();
    expect(s.runner.scoreArea).toEqual(before.runner.scoreArea);
    expect(s.cards["hostile-takeover-1"]!.zone).toBe("runner:score");
  });

  it("the Runner may pay the trash cost of the asset Otoroshi names during the encounter, and it stays trashed when they jack out (CR 7.1.4, 7.1.5)", () => {
    let { s } = otoroshiFires("pad-campaign");
    s = chooseAccess(s);
    expect(
      legalActions(s).some(
        (a) => a.type === "trash_accessed" && a.cardId === "pad-campaign-1",
      ),
    ).toBe(true);
    const before = snapshot(s);
    s = take(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    s = jackOut(s);
    // PAD Campaign's printed trash cost is 4.
    expectStateDelta(before, s, {
      "runner.credits": -4,
      "cards.pad-campaign-1.zone": { to: "corp:archives" },
    });
  });

  it("control: the Runner pays 3 instead, and the agenda is not accessed (Otoroshi's printed text)", () => {
    const { s: start, remote } = otoroshiFires("hostile-takeover");
    let s = start;
    const before = snapshot(s);
    s = take(s, { type: "choose_option", optionId: "pay-avoid-access" });
    s = jackOut(s);
    expectStateDelta(before, s, { "runner.credits": -3 });
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.cards["hostile-takeover-1"]!.zone).toBe(`server:${remote}:root`);
    expect(s.cards["hostile-takeover-1"]!.advancementCounters).toBe(3);
  });
});
