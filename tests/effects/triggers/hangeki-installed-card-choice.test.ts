/**
 * Hangeki: the Corp chooses 1 of its installed cards, written from the CR
 * and the printed text alone.
 *
 * Hangeki: "Play only if the Runner trashed a Corp card during their last
 * turn and you have at least 1 installed card. Choose 1 of your installed
 * cards. The Runner may access that card. If they do, remove this
 * operation from the game; otherwise, add this operation to the Runner's
 * score area as an agenda worth -1 agenda point."
 *
 * Film Critic: "Whenever you access an agenda, you may host that agenda on
 * Film Critic (the agenda is no longer being accessed and is
 * uninstalled)."
 *
 * - CR 1.14.5: Hangeki is the Corp's operation and "Choose" names no
 *   player, so the Corp chooses; "The Runner may access" names the Runner
 *   for the access.
 * - CR 8.5.1a: "Cards and counters can also be installed onto other
 *   cards ... The relationship created this way is called hosting and is
 *   discussed in section 1.13." Parasite installed on Ice Wall is the
 *   Runner's installed card, not one of the Corp's. CR 8.5.1b: "A card or
 *   counter is uninstalled when it stops being installed for any reason":
 *   the agenda hosted on Film Critic is not installed.
 * - CR 1.15.2b: only valid targets may be chosen.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive } from "../../rulings/rulings-helpers.js";

/**
 * - Corp turn 1: Ice Wall protecting HQ, PAD Campaign and Hostile Takeover
 *   each in a new remote.
 * - Runner turn 1: Film Critic installed; the Runner runs Hostile Takeover's
 *   remote, accesses it and hosts it on Film Critic.
 * - Corp turn 2: a second PAD Campaign in a new remote.
 * - Runner turn 2: the Runner runs HQ, the Corp rezzes Ice Wall on approach
 *   and it ends the run; the Runner installs Parasite on Ice Wall, runs the
 *   second PAD Campaign's remote and pays to trash it.
 * - Corp turn 3, first action: Hangeki is playable.
 */
function hangekiPlayable(): GameState {
  let s = newGame({
    hq: [
      "ice-wall",
      "pad-campaign",
      "hostile-takeover",
      "pad-campaign",
      "hangeki",
    ],
    grip: ["film-critic", "parasite"],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = endTurn(s);

  s = runnerInstall(s, "film-critic-1");
  s = act(s, {
    type: "basic_run",
    serverId: serverOf(s, "hostile-takeover-1"),
  });
  s = drive(s, (x) =>
    legalActions(x).some((a) => a.type === "access_host_agenda_on_film_critic"),
  );
  s = act(s, {
    type: "access_host_agenda_on_film_critic",
    cardId: "hostile-takeover-1",
    hostId: "film-critic-1",
  });
  s = toCorpAction(endTurn(s));

  s = corpInstall(s, "pad-campaign-2", "new");
  s = endTurn(s);
  // The Runner's credits for Parasite and the trash cost: how they got
  // there is not under test.
  s.runner.credits = 10;
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = passRun(s);
  s = toRunnerAction(s);
  s = act(s, {
    type: "basic_install",
    cardId: "parasite-1",
    destination: { kind: "host_ice", iceId: "ice-wall-1" },
  });
  s = act(s, { type: "basic_run", serverId: serverOf(s, "pad-campaign-2") });
  s = drive(s, (x) => legalActions(x).some((a) => a.type === "trash_accessed"));
  s = act(s, { type: "trash_accessed", cardId: "pad-campaign-2" });
  s = toCorpAction(endTurn(toRunnerAction(s)));

  // The board the case is about.
  expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
  expect(s.cards["parasite-1"]!.hostId).toBe("ice-wall-1");
  expect(s.cards["hostile-takeover-1"]!.hostId).toBe("film-critic-1");
  expect(s.corp.discardPile).toContain("pad-campaign-2");
  return s;
}

const CORP_INSTALLED = ["ice-wall-1", "pad-campaign-1"];

describe("Hangeki: the Corp chooses 1 of its own installed cards (CR 1.14.5, 8.5.1a)", () => {
  it("the Corp chooses, and the options are exactly Ice Wall and PAD Campaign: not Parasite, not the agenda on Film Critic (CR 1.15.2b, 8.5.1a, 8.5.1b)", () => {
    const s = play(hangekiPlayable(), "hangeki-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const options = s.pendingChoice?.options ?? [];
    expect(options).toHaveLength(2);
    for (const other of ["parasite-1", "hostile-takeover-1", "film-critic-1"])
      expect(options.some((o) => o.id.includes(other))).toBe(false);
    const named = options.map((o) =>
      CORP_INSTALLED.find((id) => o.id.includes(id)),
    );
    expect(anyOrder(named as string[])).toEqual(anyOrder(CORP_INSTALLED));
  });

  it("the Corp picks the card listed second, and the Runner is offered access to that card (CR 1.14.5)", () => {
    let s = play(hangekiPlayable(), "hangeki-1");
    const second = s.pendingChoice!.options[1]!;
    const chosen = CORP_INSTALLED.find((id) => second.id.includes(id))!;
    expect(chosen).toBeDefined();
    s = act(s, { type: "choose_option", optionId: second.id });

    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options).toHaveLength(2);
    const decline = s.pendingChoice!.options.find((o) =>
      /decline/i.test(o.label),
    );
    const access = s.pendingChoice!.options.find((o) => o !== decline);
    expect(decline).toBeDefined();
    s = act(s, { type: "choose_option", optionId: access!.id });
    expect(engineIdView(s, "runner").run?.accessingCardId).toBe(chosen);
  });
});
