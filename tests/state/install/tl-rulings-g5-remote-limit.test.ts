/**
 * TL-rulings batch G5: a limit on the number of remote servers
 * (CR 4.6.8f, 8.5.5, 8.5.14). Expected values come from the rules, the
 * printed text and the official rulings only:
 *
 * - CR 4.6.8f: "While such an ability is active, the Corp cannot create a
 *   new remote server if this would raise the total number of remote
 *   servers above the specified limit. During step 10.3.1e of each
 *   checkpoint, if there are more remote servers than an active limit
 *   allows, the Corp player chooses a number of servers equal to the limit.
 *   The checkpoint then trashes all cards in the root of and protecting each
 *   remote server that was not chosen."
 * - CR 8.5.5: cards an effect installs are installed one at a time, each
 *   through every step of installing.
 * - CR 8.5.14: "If an ability specifies a destination that is invalid or
 *   cannot be identified, no installation can take place."
 * - Earth Station: SEA Headquarters: "Limit 1 remote server."
 * - Employee Strike: "This event is not trashed until another current is
 *   played or an agenda is scored. The Corp's identity loses its printed
 *   abilities."
 * - Paywall Implementation is a current ("This card is not trashed until
 *   another current is played or an agenda is stolen.").
 * - Mitosis: "Install up to 2 cards from HQ, creating a new remote server
 *   each time. Place 2 advancement counters on each of those cards." Ruling
 *   (2022-10-22): "Each card installed with Mitosis must create a new
 *   server."
 *
 * The Corp's credits are set where it installs or plays several cards: how
 * they got there is not what the test is about.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { pick } from "../../rulings/rulings-helpers.js";

const zoneOf = (s: GameState, id: string) => s.cards[id]?.zone;

/** Whether the Corp may install some card from HQ in a new remote now. */
const mayCreateRemote = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "basic_install" && a.destination.kind === "new_remote",
  );

describe("G5-8: Earth Station's remote limit comes back with more remotes than it allows (CR 4.6.8f)", () => {
  /**
   * Earth Station with PAD Campaign in its one remote; the Runner plays
   * Employee Strike (or not); the Corp's next action.
   */
  function strikeThenCorpTurn(strike: boolean) {
    let s = newGame({
      corpIdentity: "earth-station-sea-headquarters",
      hq: [
        "pad-campaign",
        "pad-campaign",
        "pad-campaign",
        "ice-wall",
        "paywall-implementation",
      ],
      grip: ["employee-strike"],
    });
    s.corp.credits = 20;
    s = corpInstall(s, "pad-campaign-1", "new");
    s = toRunnerAction(s);
    if (strike) s = play(s, "employee-strike-1");
    s = toCorpAction(endTurn(s));
    s.corp.credits = 20;
    return s;
  }

  // TL-rulings finding (filed, cut C; CR 4.6.8f, Employee Strike's printed
  // text, CR 1.2.1): while Employee Strike is active Earth Station has lost
  // "Limit 1 remote server", but the engine still offers no install in a new
  // remote. It blocks the G5-8 situation below.
  it.skip("G5-8: while Employee Strike is active, Earth Station's 'Limit 1 remote server' is lost: the Corp may create a second remote (CR 4.6.8f) (filed, cut C)", () => {
    const s = strikeThenCorpTurn(true);
    expect(zoneOf(s, "employee-strike-1")).toBe("runner:play-area");
    expect(mayCreateRemote(s)).toBe(true);
  });

  it("control: without Employee Strike, Earth Station with one remote allows no new remote (CR 4.6.8f)", () => {
    const s = strikeThenCorpTurn(false);
    expect(mayCreateRemote(s)).toBe(false);
  });

  // TL-rulings finding (filed, cut C; CR 4.6.8f): blocked by the finding
  // above. The setup cannot create the 2nd and 3rd remotes while Employee
  // Strike is active, so the checkpoint that should make the Corp keep one
  // remote is never reached. The steps after the first expect have not run
  // on the engine.
  it.skip("G5-8: when Paywall Implementation trashes Employee Strike with 3 remotes, the Corp keeps one; the cards in and protecting the other two go to Archives, rezzed ice faceup, unrezzed cards facedown and hidden from the Runner (CR 4.6.8f, 10.3.1e) (filed, cut C)", () => {
    let s = strikeThenCorpTurn(true);
    expect(mayCreateRemote(s), "a 2nd remote may be created").toBe(true);
    s = corpInstall(s, "pad-campaign-2", "new");
    const r2 = serverOf(s, "pad-campaign-2");
    s = corpInstall(s, "ice-wall-1", { ice: r2 });
    s = corpInstall(s, "pad-campaign-3", "new");
    const r1 = serverOf(s, "pad-campaign-1");
    const r3 = serverOf(s, "pad-campaign-3");
    // The Runner runs the 2nd remote so the Corp can rez Ice Wall.
    s = passRun(startRun(s, r2, "encounter_ice", 0, { rez: ["ice-wall-1"] }));
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    s = toCorpAction(endTurn(s));
    s.corp.credits = 20;

    s = play(s, "paywall-implementation-1");
    expect(zoneOf(s, "employee-strike-1")).toBe("runner:heap");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const servers = (s.pendingChoice?.options ?? []).map((o) =>
      [r1, r2, r3].filter((r) => o.id.includes(r)).join(","),
    );
    expect(servers.sort()).toEqual([r1, r2, r3].sort());
    s = pick(s, r1);

    expect(zoneOf(s, "pad-campaign-1")).toBe(`server:${r1}:root`);
    for (const id of ["pad-campaign-2", "pad-campaign-3", "ice-wall-1"]) {
      expect(zoneOf(s, id), id).toBe("corp:archives");
    }
    expect(s.cards["ice-wall-1"]!.faceup).toBe(true);
    expect(s.cards["pad-campaign-2"]!.faceup).toBe(false);
    expect(s.cards["pad-campaign-3"]!.faceup).toBe(false);
    const runner = engineIdView(s, "runner");
    expect(runner.opponent.discardPileFaceup).toContain("ice-wall-1");
    expect(runner.opponent.discardPileFaceup).not.toContain("pad-campaign-2");
    expect(runner.opponent.discardPileFaceup).not.toContain("pad-campaign-3");
  });
});

describe("G5-9: Mitosis under Earth Station's remote limit (CR 8.5.5, 4.6.8f, 8.5.14)", () => {
  function mitosis(remotesFirst: number) {
    let s = newGame({
      corpIdentity: "earth-station-sea-headquarters",
      hq: ["mitosis", "pad-campaign", "pad-campaign", "pad-campaign"],
    });
    s.corp.credits = 20;
    if (remotesFirst > 0) {
      s = toCorpAction(corpInstall(s, "pad-campaign-3", "new"));
    }
    return play(s, "mitosis-1");
  }

  it("G5-9: with no remote, Mitosis installs one card in a new remote with 2 advancement counters; the second may not create another remote and stays in HQ (CR 8.5.5, 4.6.8f)", () => {
    let s = mitosis(0);
    s = pick(s, "pad-campaign-1");
    // The one destination Mitosis allows: a new remote.
    s = pick(s, "new_remote");
    const r1 = serverOf(s, "pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.advancementCounters).toBe(2);
    const offered = (s.pendingChoice?.options ?? []).filter((o) =>
      s.corp.hand.some((id) => o.id.includes(id)),
    );
    expect(
      offered.map((o) => o.id),
      "no 2nd card may be installed",
    ).toEqual([]);
    while (s.pendingChoice) s = pick(s, "done");
    s = toCorpAction(s);
    expect(zoneOf(s, "pad-campaign-1")).toBe(`server:${r1}:root`);
    expect(zoneOf(s, "pad-campaign-2")).toBe("corp:hq");
    expect(zoneOf(s, "mitosis-1")).toBe("corp:archives");
  });

  it("G5-9: with one remote already, Mitosis installs neither card (CR 4.6.8f, 8.5.14)", () => {
    let s = mitosis(1);
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      const card = s.pendingChoice.options.find((o) =>
        ["pad-campaign-1", "pad-campaign-2"].some((id) => o.id.includes(id)),
      );
      // Should a card be offered, take it: the rules say it cannot be installed.
      s = act(s, {
        type: "choose_option",
        optionId: (card ?? s.pendingChoice.options[0]!).id,
      });
    }
    s = toCorpAction(s);
    expect(zoneOf(s, "pad-campaign-1")).toBe("corp:hq");
    expect(zoneOf(s, "pad-campaign-2")).toBe("corp:hq");
  });
});
