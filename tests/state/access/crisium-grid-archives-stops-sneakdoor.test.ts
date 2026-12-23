/**
 * Crisium Grid in the root of Archives and Sneakdoor Beta (CR 9.9.3d,
 * 6.9.5a, 6.1.2d).
 *
 * - Crisium Grid: "Runs against this server cannot be declared successful."
 * - Sneakdoor Beta: "[click]: Run Archives. If that run would be declared
 *   successful, change the attacked server to HQ for the remainder of that
 *   run."
 * - CR 9.9.3d: an interrupt is relevant when "It has a trigger condition
 *   using the word "would" that is met by the imminent instruction's
 *   expected effects."
 * - Crisium Grid ruling (2022-04-24): "If Crisium Grid is active in the root
 *   of Archives and the Runner uses Sneakdoor Beta ... The Runner breaches
 *   Archives and the run is not declared successful. ... declaring the run
 *   successful is never part of the expected effects of step 6.9.5a of the
 *   run, so the trigger condition of Sneakdoor Beta's delayed conditional
 *   ability is never met and the ability never resolves."
 *
 * HQ holds only agendas, so a breach of HQ would steal one. Every game is
 * set up by legal actions (tests/helpers/game.ts).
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
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const CRISIUM = "crisium-grid-1";
const SNEAKDOOR = "sneakdoor-beta-1";

interface Walked {
  s: GameState;
  events: GameEvent[];
}

/**
 * Take the passive step (access the first card offered, steal, finish,
 * continue, pass; the lone "breach" step) until the run ends, keeping each
 * step's events. Test-local: no shared helper keeps a run's events and
 * answers its breach step.
 */
function walkRun(s: GameState): Walked {
  const events: GameEvent[] = [];
  const take = (action: Action) => {
    const result = applyAction(s, action);
    if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
    events.push(...result.events);
    s = result.state;
  };
  for (let i = 0; i < 60 && s.run; i++) {
    if (s.pendingChoice) {
      const ids = s.pendingChoice.options.map((o) => o.id);
      if (ids.join() !== "breach") {
        throw new Error(`a choice opened: ${ids.join(", ")}`);
      }
      take({ type: "choose_option", optionId: "breach" });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    take(next);
  }
  if (s.run) throw new Error("the run did not end");
  return { s, events };
}

/**
 * The Corp installs and rezzes Crisium Grid in the root of Archives (or, as
 * the control, does not); HQ holds two Breaking News. The Runner installs
 * Sneakdoor Beta and uses it to run Archives, which no ice protects.
 */
function sneakdoorRun(withCrisium: boolean): Walked {
  let s = newGame({
    hq: withCrisium ? ["crisium-grid", "breaking-news"] : ["breaking-news"],
    rd: ["breaking-news"],
    grip: ["sneakdoor-beta"],
  });
  if (withCrisium) {
    s = corpInstall(s, CRISIUM, { root: "archives" });
    s = rez(s, CRISIUM);
  }
  s = endTurn(s);
  s = runnerInstall(s, SNEAKDOOR);
  s = toRunnerAction(s);
  const ability = legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === SNEAKDOOR,
  );
  if (!ability) throw new Error("Sneakdoor Beta's ability is not listed");
  s = act(s, ability);
  expect(s.run?.attackedServerId).toBe("archives");
  return walkRun(s);
}

const breached = (events: GameEvent[]) =>
  events.flatMap((e) => (e.kind === "breach_server" ? [e.server] : []));

describe("Crisium Grid in Archives stops Sneakdoor Beta's change to HQ (CR 9.9.3d, 6.9.5a)", () => {
  it("with Crisium Grid rezzed in the root of Archives, the Sneakdoor Beta run is not declared successful and the Runner breaches Archives, not HQ (CR 9.9.3d)", () => {
    const { s, events } = sneakdoorRun(true);
    expect(breached(events)).toEqual(["archives"]);
    expect(events.some((e) => e.kind === "declare_run_successful")).toBe(false);
    // Nothing was stolen from HQ, which holds only agendas.
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.corp.hand).toHaveLength(2);
  });

  it("control: without Crisium Grid, the Sneakdoor Beta run on Archives becomes a breach of HQ and the Runner steals an agenda there (CR 6.1.2d)", () => {
    const { s, events } = sneakdoorRun(false);
    expect(breached(events)).toEqual(["hq"]);
    expect(s.runner.scoreArea).toHaveLength(1);
    expect(s.cards[s.runner.scoreArea[0]!]!.defId).toBe("breaking-news");
    expect(s.corp.hand).toHaveLength(1);
  });
});
