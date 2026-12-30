/**
 * Ganked!: when the Runner accesses it, the Corp may trash it to choose a
 * rezzed piece of ice protecting its server, and the Runner encounters that
 * ice; unrezzed ice is not a valid choice. Expected values come from the
 * printed text and the Comprehensive Rules (v26.03) alone.
 *
 * - Ganked!: "When the Runner accesses this upgrade, you may trash it to
 *   choose a rezzed piece of ice protecting this server. The Runner
 *   encounters that ice."
 * - Enigma: "[subroutine] The Runner loses [click]. [subroutine] End the
 *   run." Ice Wall: "[subroutine] End the run."
 * - CR 1.14.5: "Unless otherwise noted, the controller of an ability carries
 *   out its effects and makes any choices required."
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction."
 *
 * Set up by legal actions: the Corp installs Ganked! in a new remote (Server
 * 1), then an Ice Wall and Enigma protecting it. The Runner installs
 * Corroder and Gordian Blade and runs Server 1; the Corp rezzes Enigma on
 * approach and it ends the run. The Corp installs a second Ice Wall
 * (outermost), which it rezzes on the Runner's next run, ending that run.
 * On the Runner's third turn they run Server 1, breaking each rezzed
 * subroutine, pass the unrezzed Ice Wall and access Ganked!.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  actWithEvents,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { ofKind } from "../../helpers/events.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";

const GANKED = "ganked-1";
const INNER_ICE_WALL = "ice-wall-1";
const ENIGMA = "enigma-1";
const OUTER_ICE_WALL = "ice-wall-2";
const BREAKERS = ["corroder-1", "gordian-blade-1"];

/**
 * The Runner accessing Ganked! on their third turn, with Enigma rezzed or
 * not (the outer Ice Wall is rezzed either way, the inner one never).
 */
function accessGanked(enigmaRezzed: boolean): {
  s: GameState;
  server1: ServerId;
} {
  let s = newGame({
    hq: ["ganked", "ice-wall", "enigma", "ice-wall"],
    grip: ["corroder", "gordian-blade"],
  });
  s = corpInstall(s, GANKED, "new");
  const server1 = serverOf(s, GANKED);
  s = corpInstall(s, INNER_ICE_WALL, { ice: server1 });
  s = corpInstall(s, ENIGMA, { ice: server1 });
  s = endTurn(s);
  // Enough credits for both breakers and every break: set, not earned.
  s.runner.credits = 10;
  for (const id of BREAKERS) s = runnerInstall(s, id);
  if (enigmaRezzed) {
    s = startRun(s, server1, "encounter_ice", 0, { rez: [ENIGMA] });
    s = passRun(s);
  }
  s = toCorpAction(s);
  // Enough credits for the rezzes: set, not earned.
  s.corp.credits = 10;
  s = corpInstall(s, OUTER_ICE_WALL, { ice: server1 });
  s = startRun(s, server1, "encounter_ice", 0, { rez: [OUTER_ICE_WALL] });
  s = passRun(s);
  s = toRunnerAction(toCorpAction(s));
  expect(s.servers[server1]!.ice).toEqual([
    OUTER_ICE_WALL,
    ENIGMA,
    INNER_ICE_WALL,
  ]);
  expect(s.cards[ENIGMA]!.rezzed).toBe(enigmaRezzed);
  expect(s.cards[INNER_ICE_WALL]!.rezzed).toBe(false);

  s = act(s, { type: "basic_run", serverId: server1 });
  for (let step = 0; step < 60 && s.run && !s.run.breaching; step++) {
    const legal = legalActions(s);
    const next =
      legal.find(
        (a) => a.type === "break_subroutine" && BREAKERS.includes(a.breakerId),
      ) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  expect(s.run?.breaching).toBeTruthy();
  s = act(s, { type: "access_card", cardId: GANKED });
  expect(s.pendingChoice?.chooser, "the Corp may trash Ganked!").toBe("corp");
  return { s, server1 };
}

/** The ice the Runner sees themself encountering, if any. */
const encountered = (s: GameState) => {
  let view = engineIdView(s, "runner");
  for (let i = 0; i < 6 && view.run && !view.run.encounter; i++) {
    s = act(s, { type: "pass_window" });
    view = engineIdView(s, "runner");
  }
  return { s, iceId: view.run?.encounter?.iceId ?? null };
};

describe(
  "Ganked!: the Corp chooses which rezzed ice protecting the server the Runner encounters (card text, CR 1.14.5, 1.15.2b)",
  { timeout: 60_000 },
  () => {
    it("trashing Ganked!, the Corp is offered exactly the rezzed Ice Wall and Enigma, not the unrezzed Ice Wall; choosing Enigma, the Runner encounters Enigma and, breaking nothing, loses a click as the run ends", () => {
      let { s } = accessGanked(true);
      const trashing = actWithEvents(s, {
        type: "choose_option",
        optionId: "trash-encounter",
      });
      s = trashing.state;
      // "You may trash it to ...": the Corp trashes it, as a cost (CR 1.16).
      expect(ofKind(trashing.events, "trash_card")).toEqual([
        { kind: "trash_card", card: GANKED, by: "corp", cause: "cost" },
      ]);
      expect(s.cards[GANKED]!.zone).toBe("corp:archives");
      expect(s.pendingChoice?.chooser).toBe("corp");
      const options = s.pendingChoice!.options;
      const ids = options.map((o) => o.id);
      expect(ids).toHaveLength(2);
      expect(ids.some((id) => id.includes(OUTER_ICE_WALL))).toBe(true);
      expect(ids.some((id) => id.includes(ENIGMA))).toBe(true);
      expect(ids.join(" ")).not.toContain(INNER_ICE_WALL);
      expect(anyOrder(options.map((o) => o.label))).toEqual(
        anyOrder(["Runner encounters Ice Wall", "Runner encounters Enigma"]),
      );
      s = act(s, {
        type: "choose_option",
        optionId: ids.find((id) => id.includes(ENIGMA))!,
      });
      const seen = encountered(s);
      expect(seen.iceId).toBe(ENIGMA);
      s = seen.s;
      const clicks = s.runner.clicks;
      for (let i = 0; i < 10 && s.run; i++) {
        s = act(s, { type: "pass_window" });
      }
      expect(s.run).toBeNull();
      expect(s.runner.clicks).toBe(clicks - 1);
    });

    it("control: with only the outer Ice Wall rezzed, trashing Ganked! opens no choice of ice and the Runner encounters that Ice Wall", () => {
      let { s } = accessGanked(false);
      s = act(s, { type: "choose_option", optionId: "trash-encounter" });
      expect(s.cards[GANKED]!.zone).toBe("corp:archives");
      expect(s.pendingChoice).toBeNull();
      expect(encountered(s).iceId).toBe(OUTER_ICE_WALL);
    });
  },
);
