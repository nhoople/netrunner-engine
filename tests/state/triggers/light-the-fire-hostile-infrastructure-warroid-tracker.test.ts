/**
 * Light the Fire! trashes both cards in the root of the attacked server:
 * Hostile Infrastructure sees each trashed Corp card and does 1 net damage
 * for each, with nothing for the Corp to decline, and no Warroid Tracker
 * traces: the one in the attacked root has no abilities during the run, and
 * nothing left the other one's server. Expected values come from the printed
 * text and the Comprehensive Rules (v26.03) alone.
 *
 * - Light the Fire!: "[click], [trash], suffer 1 core damage: Run a remote
 *   server. During that run, cards in the root of the attacked server lose
 *   all abilities. When that run is successful, trash all cards in the root
 *   of the attacked server."
 * - Hostile Infrastructure: "Whenever the Runner trashes a Corp card
 *   (including Hostile Infrastructure), do 1 net damage."
 * - Warroid Tracker: "Whenever the Runner trashes at least 1 card from this
 *   server, from its root, or protecting it, Trace[4]. If successful, the
 *   Runner trashes 2 of their installed cards."
 * - CR 9.12.2a, example: Singularity trashing a Warroid Tracker and a
 *   Hostile Infrastructure together: "Hostile Infrastructure ... sees both
 *   trashed cards and becomes pending twice."
 * - CR 9.6.4b: "If the trigger condition of an ability is met more than once
 *   between consecutive checkpoints, multiple instances of that ability
 *   become pending in the next reaction window."
 * - CR 9.1.8g: an ability whose trigger condition is met by its card moving
 *   to a zone where it is inactive stays active until its instances resolve.
 * - CR 1.14.5a: an effect that does not say who trashes is carried out by
 *   the ability's controller, so the Runner trashes the root cards here.
 *
 * Set up by legal actions: the Corp installs and rezzes PAD Campaign and
 * Warroid Tracker in the root of Server 1, a Warroid Tracker in Server 2
 * and, on its next turn, Hostile Infrastructure in Server 3. The Runner
 * installs Light the Fire!, Corroder and Datasucker (so a Warroid trace
 * that succeeded would have cards to trash) and, on their next turn with 5
 * cards in the grip and no credits, uses Light the Fire! on Server 1.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";

const PAD = "pad-campaign-1";
const WARROID_1 = "warroid-tracker-1";
const WARROID_2 = "warroid-tracker-2";
const HOSTILE = "hostile-infrastructure-1";
const LTF = "light-the-fire-1";
const CORRODER = "corroder-1";
const DATASUCKER = "datasucker-1";

/** The Runner's first action of their second turn. */
function board(): { s: GameState; server1: ServerId; server2: ServerId } {
  let s = newGame({
    hq: [
      "pad-campaign",
      "warroid-tracker",
      "warroid-tracker",
      "hostile-infrastructure",
    ],
    grip: [
      "light-the-fire",
      "corroder",
      "datasucker",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ],
  });
  // Enough credits for every rez: set, not earned.
  s.corp.credits = 20;
  s = corpInstall(s, PAD, "new");
  const server1 = serverOf(s, PAD);
  s = rez(s, PAD);
  s = corpInstall(s, WARROID_1, { root: server1 });
  s = rez(s, WARROID_1);
  s = corpInstall(s, WARROID_2, "new");
  const server2 = serverOf(s, WARROID_2);
  s = rez(s, WARROID_2);
  s = endTurn(s);
  s = runnerInstall(s, LTF);
  s = runnerInstall(s, CORRODER);
  s = runnerInstall(s, DATASUCKER);
  s = toCorpAction(s);
  s = corpInstall(s, HOSTILE, "new");
  s = rez(s, HOSTILE);
  s = toRunnerAction(s);
  expect(s.runner.hand).toHaveLength(5);
  for (const id of [PAD, WARROID_1, WARROID_2, HOSTILE]) {
    expect(s.cards[id]!.rezzed).toBe(true);
  }
  // No credits to boost link with, so a Trace[4] against 0 link would
  // succeed: set, not spent.
  s.runner.credits = 0;
  return { s, server1, server2 };
}

describe("Light the Fire! trashing two root cards: Hostile Infrastructure does 1 net damage for each, and no Warroid Tracker traces (CR 9.12.2a, 9.6.4b, 9.1.8g)", () => {
  it("the Runner suffers exactly 2 net damage from Hostile Infrastructure, the Corp is offered no choice, and no trace begins", () => {
    const start = board();
    let s = start.s;
    const { server1, server2 } = start;
    s = act(s, {
      type: "use_paid_ability",
      cardId: LTF,
      abilityId: "ltf-run",
      serverId: server1,
    });
    expect(s.runner.coreDamage).toBe(1);
    expect(s.runner.hand).toHaveLength(4);
    const corpCredits = s.corp.credits;

    const netFromHostile: number[] = [];
    const choices: string[] = [];
    let traced = false;
    for (
      let step = 0;
      step < 80 && !(s.timingKey === "runner.takeAction" && !s.run);
      step++
    ) {
      if (getPublicView(s, "runner").trace) traced = true;
      if (s.pendingChoice) {
        choices.push(
          `${s.pendingChoice.chooser}: ${s.pendingChoice.options.map((o) => o.id).join(", ")}`,
        );
        break;
      }
      const legal = legalActions(s);
      const next: Action | undefined =
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) throw new Error(`stuck at ${s.timingKey}`);
      const result = applyAction(s, next);
      if (!result.ok) throw new Error(`${next.type}: ${result.error}`);
      for (const e of result.events) {
        if (e.kind === "suffer_damage" && e.source === HOSTILE) {
          expect(e.damage).toBe("net");
          netFromHostile.push(e.amount);
        }
      }
      s = result.state;
    }

    expect(choices, "no choice opens").toEqual([]);
    expect(traced, "no trace begins").toBe(false);
    expect(s.run).toBeNull();
    expect(netFromHostile).toEqual([1, 1]);
    expect(s.runner.hand).toHaveLength(2);
    // Light the Fire!, 1 card from core damage, 2 from net damage.
    expect(s.runner.discardPile).toHaveLength(4);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder([CORRODER, DATASUCKER]),
    );
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.cards[WARROID_1]!.zone).toBe("corp:archives");
    expect(s.cards[WARROID_2]!.zone).toBe(`server:${server2}:root`);
    expect(s.cards[HOSTILE]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.corp.credits).toBe(corpCredits);
  });
});
