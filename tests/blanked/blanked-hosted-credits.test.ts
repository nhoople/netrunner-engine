/**
 * Blanked Ghost Runner, Trickster Taka, Cybersand Harvester and Debbie
 * "Downtown" Moreira do nothing with hosted credits (CR 9.12.1d). Each test
 * sets the game up by legal actions (tests/helpers/game.ts), fires the
 * card's real trigger with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks what a player sees: the credits on
 * the card, the cards trashed or installed, or whether a payment is made.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Take `action` if it is legal now; otherwise return `s` unchanged. */
function tryAction(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  return result.ok ? result.state : s;
}

describe("blanked Runner hosted credits (CR 9.12.1d)", () => {
  it("Ghost Runner: its credits can be spent during a run, and not once Ghost Runner is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["net-analytics"], grip: ["ghost-runner"] });
        s = corpInstall(s, "net-analytics-1", "new");
        s = endTurn(s);
        // "Place 3[credit] on Ghost Runner when it is installed."
        s = runnerInstall(s, "ghost-runner-1");
        // The Runner has no credits of their own: how they spent them is
        // not what this test is about.
        s.runner.credits = 0;
        return s;
      },
      "ghost-runner-1",
      // The Runner accesses Net Analytics (trash cost 3) and trashes it if
      // they can pay.
      (s) => {
        s = startRun(s, serverOf(s, "net-analytics-1"), "breach", null);
        s = act(s, { type: "access_card", cardId: "net-analytics-1" });
        return tryAction(s, {
          type: "trash_accessed",
          cardId: "net-analytics-1",
        });
      },
    );
    expect(unblanked.after.corp.discardPile).toContain("net-analytics-1");
    // "When there are no credits left on Ghost Runner, trash it."
    expect(unblanked.after.runner.discardPile).toContain("ghost-runner-1");
    expect(blanked.after.corp.discardPile).not.toContain("net-analytics-1");
    expect(blanked.after.cards["ghost-runner-1"]!.hostedCredits).toBe(3);
  });

  it("Trickster Taka: its hosted credits can be spent to use programs during runs, and not once Taka is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["ice-wall"],
          grip: ["trickster-taka", "corroder"],
        });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        s = runnerInstall(s, "trickster-taka-1");
        s = runnerInstall(s, "corroder-1");
        // "When your turn begins ... place 1[credit] on this resource."
        s = toRunnerAction(endTurn(toCorpAction(s)));
        expect(s.cards["trickster-taka-1"]!.hostedCredits).toBe(1);
        // The Runner has no credits of their own: how they spent them is
        // not what this test is about.
        s.runner.credits = 0;
        return startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      },
      "trickster-taka-1",
      // Corroder: "1[credit]: Break 1 barrier subroutine." Ice Wall has
      // strength 1, Corroder 2.
      (s) =>
        tryAction(s, {
          type: "break_subroutine",
          breakerId: "corroder-1",
          subIndex: 0,
        }),
    );
    expect(unblanked.after.cards["trickster-taka-1"]!.hostedCredits).toBe(0);
    expect(unblanked.after.run).not.toBeNull();
    expect(blanked.after.cards["trickster-taka-1"]!.hostedCredits).toBe(1);
  });

  it('Debbie "Downtown" Moreira: playing a run event places 1 credit on her, and nothing once Debbie is blank (CR 9.12.1d)', () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ grip: ["debbie-downtown-moreira", "jailbreak"] });
        s = endTurn(s);
        s = runnerInstall(s, "debbie-downtown-moreira-1");
        return toRunnerAction(s);
      },
      "debbie-downtown-moreira-1",
      // Jailbreak, a run event: "Run HQ or R&D." It costs 0.
      (s) =>
        act(s, { type: "play_event", cardId: "jailbreak-1", serverId: "rd" }),
    );
    const hosted = (s: GameState) =>
      s.cards["debbie-downtown-moreira-1"]!.hostedCredits ?? 0;
    // Jailbreak was played: its run has begun.
    for (const { after } of [unblanked, blanked]) {
      expect(after.runner.hand).not.toContain("jailbreak-1");
      expect(after.run).not.toBeNull();
    }
    expect(hosted(unblanked.after)).toBe(hosted(unblanked.before) + 1);
    expect(hosted(blanked.after)).toBe(hosted(blanked.before));
  });
});

describe("blanked Corp hosted credits (CR 9.12.1d)", () => {
  it("Cybersand Harvester: its hosted credits can pay install costs, and not once the Harvester is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["cybersand-harvester", "ice-wall", "enigma"] });
        s = corpInstall(s, "cybersand-harvester-1", "new");
        s = rez(s, "cybersand-harvester-1");
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        // "Whenever you rez a piece of ice, place 2[credit] on this asset."
        s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
        s = toCorpAction(s);
        expect(s.cards["cybersand-harvester-1"]!.hostedCredits).toBe(2);
        // The Corp has no credits of its own: how it spent them is not what
        // this test is about.
        s.corp.credits = 0;
        return s;
      },
      "cybersand-harvester-1",
      // Enigma is the second ice protecting HQ: its install cost is 1.
      (s) =>
        tryAction(s, {
          type: "basic_install",
          cardId: "enigma-1",
          destination: { kind: "protect", serverId: "hq" },
        }),
    );
    expect(unblanked.after.servers.hq.ice).toContain("enigma-1");
    expect(unblanked.after.cards["cybersand-harvester-1"]!.hostedCredits).toBe(
      1,
    );
    expect(blanked.after.corp.hand).toContain("enigma-1");
    expect(blanked.after.cards["cybersand-harvester-1"]!.hostedCredits).toBe(2);
  });
});
