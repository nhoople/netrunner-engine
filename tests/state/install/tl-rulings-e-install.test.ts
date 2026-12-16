/**
 * TL-rulings batch e: Corp installs from cards and identities that change
 * the install. Expected values come from the rules and the printed text
 * only:
 *
 * - CR 8.5.6a: installing an agenda or asset in a remote root, or an
 *   upgrade in any root, the Corp "may first trash any number of other
 *   cards already installed in the root".
 * - CR 8.5.16a: "Place the card into the play area with the same faceup or
 *   facedown status it will have when the installation is complete."
 * - CR 8.5.2: "Corp cards are installed facedown, unrezzed, and remain
 *   inactive until rezzed." CR 10.2.2a: facedown cards in play are hidden.
 * - Greasing the Palm: "Gain 5[credit]. You may install 1 card from HQ. You
 *   may remove 1 tag to place 1 advancement counter on that card."
 * - BANGUN: When Disaster Strikes: "You may install agendas faceup. (This
 *   does not make their abilities active.)"
 * - IP Enforcement: "As an additional cost to play this operation, remove X
 *   tags. Install 1 agenda from the Runner's score area with a printed
 *   agenda point value equal to X. If the Runner is still tagged, place 1
 *   advancement counter on that agenda."
 * - Team Sponsorship: "Whenever you score an agenda, you may install a card
 *   from Archives or HQ, ignoring the install cost."
 * - Restore: "Install and rez 1 card from Archives (paying all costs).
 *   Remove all other copies of that card in Archives from the game."
 * - Hansei Review: "Gain 10[credit]. If there are any cards in HQ, trash 1
 *   of them." (how cards reach Archives for Restore).
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const OTHERS: readonly Viewer[] = ["runner", "spectator"];

function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

/** The first option of the open choice whose label includes `text`. */
function chooseLabelled(s: GameState, text: string): GameState {
  const o = s.pendingChoice?.options.find((x) => x.label?.includes(text));
  if (!o) throw new Error(`no option labelled ${text}`);
  return choose(s, o.id);
}

describe("Greasing the Palm installs an upgrade into a root and may first trash any number of the cards there (CR 8.5.6a)", () => {
  it("the Corp trashes both Red Herrings already in the root, and the new one is installed there", () => {
    let s = newGame({
      hq: ["red-herrings", "red-herrings", "red-herrings", "greasing-the-palm"],
    });
    s = corpInstall(s, "red-herrings-1", "new");
    const remote = serverOf(s, "red-herrings-1");
    s = corpInstall(s, "red-herrings-2", { root: remote });
    s = play(s, "greasing-the-palm-1");
    s = choose(s, "choose-card:red-herrings-3");
    s = choose(s, `install-dest-trash:${remote}`);
    s = choose(s, "choose-card:red-herrings-1");
    s = choose(s, "choose-card:red-herrings-2");
    if (s.pendingChoice?.options.some((o) => o.id === "choose-cards-done"))
      s = choose(s, "choose-cards-done");
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["red-herrings-1", "red-herrings-2"]),
    );
    expect(s.cards["red-herrings-3"]!.zone).toBe(`server:${remote}:root`);
    expect(s.cards["red-herrings-1"]!.zone).not.toContain("server:");
    expect(s.cards["red-herrings-2"]!.zone).not.toContain("server:");
  });
});

describe("BANGUN: an agenda installed faceup is faceup in the play area while its install completes (CR 8.5.16a)", () => {
  /** PAD Campaign in a remote; Hostile Takeover installed into its root, which trashes PAD (CR 8.5.6a). */
  function installOverPad(faceup: boolean): GameState {
    let s = newGame({
      hq: ["pad-campaign", "hostile-takeover"],
      corpIdentity: "bangun-when-disaster-strikes",
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    // The install action offers to trash the cards in the root first
    // (CR 8.5.6a); BANGUN lists it once more with the agenda faceup.
    const action: Action = {
      type: "basic_install",
      cardId: "hostile-takeover-1",
      destination: { kind: "remote_root", serverId: remote },
      trashFirst: true,
      ...(faceup ? { faceup: true } : {}),
    };
    return act(s, action);
  }

  /** The Corp's play area as `viewer` sees it (a spectator's `self` is the Corp). */
  function playAreaTitles(s: GameState, viewer: Viewer) {
    const v = getPublicView(s, viewer);
    const area = viewer === "runner" ? v.opponent.playArea : v.self.playArea;
    return area.map((c) => [c.title, c.faceup]);
  }

  it("installed faceup: while PAD Campaign is trashed, Hostile Takeover is faceup in the play area and every seat sees its title (CR 8.5.16a, 10.2.3a)", () => {
    const s = installOverPad(true);
    expect(s.cards["hostile-takeover-1"]!.zone).toBe("corp:play-area");
    expect(s.cards["hostile-takeover-1"]!.faceup).toBe(true);
    for (const viewer of OTHERS)
      expect(playAreaTitles(s, viewer)).toContainEqual([
        "Hostile Takeover",
        true,
      ]);
  });

  it("control: installed facedown, Hostile Takeover is facedown in the play area and the Runner and spectator see no title (CR 8.5.2, 8.5.16a, 10.2.2a)", () => {
    const s = installOverPad(false);
    expect(s.cards["hostile-takeover-1"]!.zone).toBe("corp:play-area");
    expect(s.cards["hostile-takeover-1"]!.faceup).toBe(false);
    for (const viewer of OTHERS) {
      expect(playAreaTitles(s, viewer)).toContainEqual([null, false]);
      expect(JSON.stringify(getPublicView(s, viewer))).not.toContain(
        "Hostile Takeover",
      );
    }
  });
});

describe("IP Enforcement installs the agenda from the Runner's score area facedown (CR 8.5.2, 10.2.2a)", () => {
  it("with X = 1, the Runner's 1 tag is removed, Hostile Takeover is installed facedown in a new remote with no advancement counter, and only the Corp sees its title", () => {
    let s = newGame({ hq: ["hostile-takeover", "ip-enforcement"] });
    s = corpInstall(s, "hostile-takeover-1", "new");
    const remote = serverOf(s, "hostile-takeover-1");
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "basic_run", serverId: remote });
    s = passRun(s);
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
    s = toCorpAction(endTurn(s));
    // How the Runner got the tag is not what this test is about.
    s.runner.tags = 1;
    s = play(s, "ip-enforcement-1");
    s = choose(s, "play-cost-x:1");
    const card = s.cards["hostile-takeover-1"]!;
    expect(card.zone).toMatch(/^server:remote-\d+:root$/);
    expect(card.faceup).toBe(false);
    expect(card.advancementCounters ?? 0).toBe(0);
    expect(s.runner.tags).toBe(0);
    const root = (viewer: Viewer) =>
      getPublicView(s, viewer)
        .servers.flatMap((x) => x.root)
        .find((c) => c.title === "Hostile Takeover" || c.title === null);
    expect(getPublicView(s, "corp").servers.flatMap((x) => x.root)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ title: "Hostile Takeover" }),
      ]),
    );
    for (const viewer of OTHERS) {
      expect(root(viewer)?.title).toBeNull();
      expect(JSON.stringify(getPublicView(s, viewer).servers)).not.toContain(
        "Hostile Takeover",
      );
    }
  });
});

describe("Team Sponsorship installs a card from HQ ignoring its install cost when the Corp scores (printed text)", () => {
  it("after scoring Hostile Takeover, Enigma goes from HQ to protect HQ outside Ice Wall, and the Corp pays nothing for the second ice position", () => {
    let s = newGame({
      hq: ["team-sponsorship", "hostile-takeover", "ice-wall", "enigma"],
    });
    s = corpInstall(s, "team-sponsorship-1", "new");
    s = rez(s, "team-sponsorship-1");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = installAndScore(s, "hostile-takeover-1");
    if (!s.pendingChoice?.options.some((o) => o.id.startsWith("choose-card:")))
      s = chooseLabelled(s, "Team Sponsorship");
    const before = snapshot(s);
    s = choose(s, "choose-card:enigma-1");
    s = choose(s, "install-dest:hq");
    expectStateDelta(before, s, {
      "cards.enigma-1.zone": { from: "corp:hq", to: "server:hq:ice" },
    });
    expect(s.corp.credits).toBe(before.corp.credits);
  });
});

describe("Restore installs and rezzes a card from Archives, paying all costs, and removes the other copies from the game (printed text)", () => {
  it("both Melange Mining Corp. copies in Archives: one is installed and rezzed in a new remote for 1 credit, the other leaves Archives", () => {
    let s = newGame({
      hq: [
        "hansei-review",
        "hansei-review",
        "restore",
        "melange-mining-corp",
        "melange-mining-corp",
      ],
    });
    s = play(s, "hansei-review-1");
    s = choose(s, "choose-card:melange-mining-corp-1");
    s = play(s, "hansei-review-2");
    s = choose(s, "choose-card:melange-mining-corp-2");
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining([
        "melange-mining-corp-1",
        "melange-mining-corp-2",
      ]),
    );
    const credits = s.corp.credits;
    s = play(s, "restore-1");
    s = choose(s, "choose-card:melange-mining-corp-1");
    s = choose(s, "install-dest:__new_remote__");
    const card = s.cards["melange-mining-corp-1"]!;
    expect(card.zone).toMatch(/^server:remote-\d+:root$/);
    expect(card.rezzed).toBe(true);
    // Restore costs 1; Melange Mining Corp.'s rez cost is 1 (paying all costs).
    expect(s.corp.credits).toBe(credits - 2);
    expect(s.corp.discardPile).not.toContain("melange-mining-corp-2");
    expect(s.cards["melange-mining-corp-2"]!.zone).toBe("removed-from-game");
  });
});
