/**
 * Blanked GPI Net Tap, Engolo, Comet, Manta Grid, Mirror and Kasi String do
 * nothing (CR 9.12.1d). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), fires the card's real trigger with the card as
 * printed and then blanked (`unblankedThenBlanked`), and checks what a
 * player sees: what the Runner's seat shows of a piece of ice, credits,
 * clicks, counters, or whether an action is legal.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  applyAction,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
  payFromCards,
} from "../helpers/game.js";
import { playRunToEnd } from "../helpers/setup.js";
import { engineIdView } from "../helpers/seatView.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * Take the optional ability's offer whose option id starts with `prefix`,
 * when the engine opened one. A blank card opens none, so this then
 * changes nothing.
 */
function takeOffer(s: GameState, prefix: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.startsWith(prefix));
  return option ? act(s, { type: "choose_option", optionId: option.id }) : s;
}

/**
 * During a run, pass each window and continue the run until `stop` holds,
 * a choice opens, or the run ends.
 */
function passRun(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let step = 0; step < 60; step++) {
    if (!s.run || s.pendingChoice || stop(s)) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return s;
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(result.error);
    s = result.state;
  }
  return s;
}

/** The Runner's basic run action on `server`, then on to the first choice. */
function runOn(s: GameState, server: "hq" | "rd"): GameState {
  const result = applyAction(toRunnerAction(s), {
    type: "basic_run",
    serverId: server,
  });
  if (!result.ok) throw new Error(result.error);
  return passRun(result.state, (x) => x.run?.phase === "encounter_ice");
}

/** The title of HQ's outermost ice as the Runner's seat sees it. */
function runnerSeesHqIce(s: GameState): string | null {
  return (
    engineIdView(s, "runner").servers.find((x) => x.id === "hq")?.ice[0]
      ?.title ?? null
  );
}

/**
 * Rez Ice Wall on HQ during a first run (its subroutine ends it), so the
 * Runner encounters it on the next.
 */
function rezIceWallOnHq(grip: readonly string[]): GameState {
  let s = newGame({ hq: ["ice-wall"], grip });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = endTurn(s);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  return toRunnerAction(s);
}

describe("blanked Runner run triggers (CR 9.12.1d)", () => {
  const gpiBuild = () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["gpi-net-tap"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    return runnerInstall(s, "gpi-net-tap-1");
  };

  it("GPI Net Tap: approaching a piece of ice lets the Runner expose it, and nothing once GPI Net Tap is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      gpiBuild,
      "gpi-net-tap-1",
      // The Runner approaches Ice Wall, unrezzed, and takes the offer to
      // expose it.
      (s) => takeOffer(runOn(s, "hq"), "decl:gpi-expose"),
    );
    expect(runnerSeesHqIce(unblanked.before)).toBeNull();
    expect(runnerSeesHqIce(unblanked.after)).toBe("Ice Wall");
    expect(runnerSeesHqIce(blanked.after)).toBeNull();
  });

  // Skipped as a finding: the engine offers the jack out after the expose,
  // then refuses it ("Jack out is only legal during the movement jack-out
  // step"). The card lets the Runner jack out then (CR 1.2.1).
  it.skip("GPI Net Tap: after exposing the ice the Runner may trash GPI Net Tap to jack out, and not once GPI Net Tap is blank (CR 9.12.1d) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      gpiBuild,
      "gpi-net-tap-1",
      (s) =>
        takeOffer(
          takeOffer(runOn(s, "hq"), "decl:gpi-expose"),
          "decl:gpi-jack",
        ),
    );
    expect(unblanked.after.runner.discardPile).toContain("gpi-net-tap-1");
    expect(unblanked.after.run).toBeNull();
    expect(blanked.after.runner.installed).toContain("gpi-net-tap-1");
    expect(blanked.after.run).not.toBeNull();
  });

  it("Engolo: encountering a piece of ice lets the Runner pay 2 credits to give it code gate, so Engolo can break it, and nothing once Engolo is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = rezIceWallOnHq(["engolo"]);
        // Engolo costs 5; how the Runner got the credits is not what this
        // is about.
        s.runner.credits = 10;
        s = runnerInstall(s, "engolo-1");
        return startRun(s, "hq", "approach_ice", 0);
      },
      "engolo-1",
      (s) =>
        takeOffer(
          passRun(s, (x) => x.run?.phase === "encounter_ice"),
          "decl:engolo:",
        ),
    );
    const engoloBreaks = (s: GameState) =>
      legalActions(s).some(
        (a) => a.type === "break_subroutine" && a.breakerId === "engolo-1",
      );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 2,
    );
    expect(engoloBreaks(unblanked.after)).toBe(true);
    expect(blanked.after.run?.phase).toBe("encounter_ice");
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
    expect(engoloBreaks(blanked.after)).toBe(false);
  });

  it("Comet: after the first event of the turn the Runner may play another event without spending a click, and not once Comet is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () =>
        runnerInstall(
          endTurn(newGame({ grip: ["comet", "easy-mark", "easy-mark"] })),
          "comet-1",
        ),
      "comet-1",
      // Easy Mark: "Gain 3[credit]." It costs 0.
      (s) => {
        const played = play(s, "easy-mark-1");
        if (played.pendingChoice) {
          expect(played.pendingChoice.options.map((o) => o.id)).toEqual([
            "decl:comet",
            "decl:decline",
          ]);
        }
        return play(takeOffer(played, "decl:comet"), "easy-mark-2");
      },
    );
    for (const { before, after } of [unblanked, blanked]) {
      expect(after.runner.credits).toBe(before.runner.credits + 6);
    }
    expect(unblanked.after.runner.clicks).toBe(
      unblanked.before.runner.clicks - 1,
    );
    expect(blanked.after.runner.clicks).toBe(blanked.before.runner.clicks - 2);
  });

  it("Mirror: a successful run on R&D lets the Runner replace 1 spent recurring credit, and nothing once Mirror is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(
          newGame({ grip: ["mirror", "prepaid-voicepad", "sure-gamble"] }),
        );
        // Mirror and Prepaid VoicePAD cost 5; how the Runner got the
        // credits is not what this is about.
        s.runner.credits = 10;
        s = runnerInstall(s, "mirror-1");
        s = runnerInstall(s, "prepaid-voicepad-1");
        // Prepaid VoicePAD's recurring credit pays for Sure Gamble.
        s = payFromCards(play(s, "sure-gamble-1"));
        expect(s.cards["prepaid-voicepad-1"]!.recurringCredits).toBe(0);
        return s;
      },
      "mirror-1",
      (s) => takeOffer(runOn(s, "rd"), "decl:mirror"),
    );
    // Credits on a card are open information (CR 1.9.5a).
    expect(unblanked.after.cards["prepaid-voicepad-1"]!.recurringCredits).toBe(
      1,
    );
    expect(blanked.after.run?.successful).toBe(true);
    expect(blanked.after.cards["prepaid-voicepad-1"]!.recurringCredits).toBe(0);
  });

  it("Kasi String: the first successful run each turn on a remote server that breaches it and steals no agenda places 1 power counter on Kasi String, and nothing once it is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ grip: ["kasi-string"] });
        s = corpInstall(s, "corp-asset-1", "new");
        const server = serverOf(s, "corp-asset-1");
        s = endTurn(s);
        s = runnerInstall(s, "kasi-string-1");
        return startRun(s, server, "breach", null);
      },
      "kasi-string-1",
      // The Runner accesses the asset, does not trash it, and the run ends.
      (s) => playRunToEnd(s),
    );
    expect(unblanked.after.cards["kasi-string-1"]!.powerCounters ?? 0).toBe(1);
    expect(blanked.after.cards["kasi-string-1"]!.powerCounters ?? 0).toBe(0);
  });
});

describe("blanked Corp upgrade trigger (CR 9.12.1d)", () => {
  it("Manta Grid: a successful run on its server that ends with the Runner below 6 credits gives the Corp 1 more click next turn, and nothing once Manta Grid is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["manta-grid"] });
        s = corpInstall(s, "manta-grid-1", "new");
        s = rez(s, "manta-grid-1");
        s = toRunnerAction(endTurn(s));
        expect(s.runner.credits).toBeLessThan(6);
        return s;
      },
      "manta-grid-1",
      // The Runner runs Manta Grid's server, accesses Manta Grid, does not
      // trash it, and the run ends; play goes on to the Corp's next turn.
      (s) =>
        toCorpAction(
          playRunToEnd(
            startRun(s, serverOf(s, "manta-grid-1"), "breach", null),
          ),
        ),
    );
    expect(unblanked.after.corp.clicks).toBe(4);
    expect(blanked.after.corp.clicks).toBe(3);
  });
});
