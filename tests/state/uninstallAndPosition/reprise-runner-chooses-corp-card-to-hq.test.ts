/**
 * Reprise adds 1 installed Corp card to HQ, and the Runner chooses which
 * (written from the rules and the printed text alone).
 *
 * Reprise: "Play only if you stole an agenda this turn. Add 1 installed
 * Corp card to HQ. You may run any server."
 *
 * CR 1.14.5: the controller of an ability carries out its effects and makes
 * any choices required, so the Runner, who played Reprise, chooses the card.
 * CR 8.5.1b: "A card or counter is uninstalled when it stops being installed
 * for any reason." CR 1.15.2a: announcing a card as a target does not change
 * "its facedown/faceup status or location", so choosing an unrezzed card
 * does not tell the Runner what it is. CR 1.2.4: "as much of that
 * instruction as possible is carried out", so with no installed Corp card
 * Reprise is still played and its run is still allowed.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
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
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/**
 * The Corp installs `installs` on turn 1 (Ice Wall protecting HQ, PAD
 * Campaign in a new remote), each unrezzed. On the Runner's turn 1 the
 * Runner runs HQ (passing the unrezzed Ice Wall, if any), accesses
 * Priority Requisition and steals it, and is back at their action with
 * Reprise in the grip.
 */
function afterStealFromHq(installs: { iceWall: boolean; pad: boolean }) {
  let s = newGame({
    hq: ["ice-wall", "pad-campaign", "priority-requisition"],
    grip: ["reprise"],
  });
  if (installs.iceWall) s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  if (installs.pad) s = corpInstall(s, "pad-campaign-1", "new");
  s = endTurn(s);
  s = startRun(s, "hq", "breach", null);
  s = accessFromHq(s, "priority-requisition-1");
  s = act(s, { type: "steal_agenda", cardId: "priority-requisition-1" });
  s = toRunnerAction(s);
  expect(s.runner.scoreArea).toEqual(["priority-requisition-1"]);
  expect(s.runner.hand).toContain("reprise-1");
  return s;
}

function remoteRoot(s: GameState, server: string): string[] {
  return s.servers[server as keyof GameState["servers"]]?.root ?? [];
}

describe("Reprise: the Runner chooses which installed Corp card is added to HQ (Reprise, CR 1.14.5, 8.5.1b, 1.15.2a)", () => {
  it("with Ice Wall and PAD Campaign installed unrezzed, the Runner is offered both without either being named, picks PAD Campaign, and only it goes to HQ", () => {
    let s = afterStealFromHq({ iceWall: true, pad: true });
    const remote = serverOf(s, "pad-campaign-1");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(false);
    const before = snapshot(s);

    s = play(s, "reprise-1");

    // The Runner, not the Corp, chooses, between exactly the two installed
    // Corp cards.
    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("runner");
    const options = s.pendingChoice?.options ?? [];
    expect(anyOrder(options.map((o) => o.id))).toEqual(
      anyOrder(["corp-hq:ice-wall-1", "corp-hq:pad-campaign-1"]),
    );
    // Neither card is rezzed: no option tells the Runner what it is.
    const runnerChoice = JSON.stringify(
      getPublicView(s, "runner").pendingChoice,
    );
    for (const name of [
      "Ice Wall",
      "PAD Campaign",
      "ice-wall",
      "pad-campaign",
    ]) {
      expect(runnerChoice).not.toContain(name);
    }
    for (const option of engineIdView(s, "runner").pendingChoice?.options ??
      []) {
      expect(option.label).not.toContain("Ice Wall");
      expect(option.label).not.toContain("PAD Campaign");
    }

    // Setup guard: PAD Campaign is not the first option, so picking it
    // shows the Runner's pick is used, not the first card listed.
    const padOption = "corp-hq:pad-campaign-1";
    expect(options[0]?.id).not.toBe(padOption);
    s = act(s, { type: "choose_option", optionId: padOption });

    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      "cards.pad-campaign-1.zone": {
        from: `server:${remote}:root`,
        to: "corp:hq",
      },
      "runner.credits": -2,
      "runner.clicks": -1,
    });
    expect(s.corp.hand).toContain("pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(false);
    expect(remoteRoot(s, remote)).toEqual([]);
    expect(s.servers.hq.ice).toEqual(["ice-wall-1"]);
    expect(s.cards["ice-wall-1"]!.zone).toBe("server:hq:ice");
    expect(s.corp.hand).not.toContain("ice-wall-1");
    expect(s.runner.discardPile).toContain("reprise-1");
  });

  it("control: with only PAD Campaign installed no choice opens, and PAD Campaign goes to HQ", () => {
    let s = afterStealFromHq({ iceWall: false, pad: true });
    const remote = serverOf(s, "pad-campaign-1");
    const before = snapshot(s);

    s = play(s, "reprise-1");

    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      "cards.pad-campaign-1.zone": {
        from: `server:${remote}:root`,
        to: "corp:hq",
      },
      "runner.credits": -2,
      "runner.clicks": -1,
    });
    expect(s.corp.hand).toContain("pad-campaign-1");
    expect(remoteRoot(s, remote)).toEqual([]);
    expect(s.runner.discardPile).toContain("reprise-1");
  });
});

describe("Reprise with no installed Corp card is still played and its run is allowed (Reprise, CR 1.2.4)", () => {
  it("control: nothing is installed; Reprise costs a click and 2 credits, opens no choice, starts a run on R&D, and ends in the heap", () => {
    let s = afterStealFromHq({ iceWall: false, pad: false });
    expect(
      Object.values(s.servers).flatMap((server) => [
        ...server.ice,
        ...server.root,
      ]),
    ).toEqual([]);
    expect(
      legalActions(s).some(
        (a) =>
          a.type === "play_event" &&
          a.cardId === "reprise-1" &&
          a.serverId === "rd",
      ),
    ).toBe(true);
    const before = snapshot(s);
    const hqBefore = [...s.corp.hand];

    s = act(s, { type: "play_event", cardId: "reprise-1", serverId: "rd" });

    expect(s.pendingChoice).toBeNull();
    expect(s.run?.attackedServerId).toBe("rd");
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "runner.clicks": -1,
    });
    expect(s.corp.hand).toEqual(hqBefore);

    s = passRun(s);
    expect(s.run).toBeNull();
    expect(s.runner.discardPile).toContain("reprise-1");
    expect(s.runner.hand).not.toContain("reprise-1");
  });

  it("nothing is installed and the Runner makes no run: playing Reprise is the whole action, and the window after it opens (CR 5.6.2a)", () => {
    const ready = afterStealFromHq({ iceWall: false, pad: false });
    const s = act(ready, { type: "play_event", cardId: "reprise-1" });
    expect(s.run).toBeNull();
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toContain("reprise-1");
    expect(ready.timingKey).toBe("runner.takeAction");
    expect(s.timingKey).toBe("runner.actionPaw");
  });
});
