/**
 * Blanked Zamba, TechnoCo and Send a Message do nothing (CR 9.12.1d). Each
 * test sets the game up by legal actions (tests/helpers/game.ts), fires the
 * card's real trigger with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks what a player sees: credits, or
 * whether a piece of ice is rezzed. Wasteland, which this file once named,
 * is covered by blanked-keiko-bling.test.ts.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  score,
  toCorpAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** TechnoCo installed and rezzed in a remote, at the Runner's first action. */
function technoCoRezzed(): GameState {
  let s = newGame({ hq: ["technoco"], grip: ["corroder"] });
  s = corpInstall(s, "technoco-1", "new");
  s = rez(s, "technoco-1");
  return endTurn(s);
}

describe("blanked Zamba, TechnoCo and Send a Message (CR 9.12.1d)", () => {
  it("Zamba: when a Corp card is exposed the Runner may gain 1 credit, and nothing once Zamba is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["pad-campaign"],
          grip: ["zamba", "infiltration"],
        });
        s = corpInstall(s, "pad-campaign-1", "new");
        s = endTurn(s);
        return runnerInstall(s, "zamba-1");
      },
      "zamba-1",
      // Infiltration costs 0: "Gain 2[credit] or expose 1 card." The Runner
      // exposes the facedown PAD Campaign, the only installed Corp card.
      (s) => {
        s = play(s, "infiltration-1");
        s = act(s, { type: "choose_option", optionId: "expose" });
        // The Corp may rez the card before it is exposed; it declines.
        s = act(s, { type: "choose_option", optionId: "decline-rez" });
        if (s.pendingChoice?.sourceId === "zamba-1") {
          s = act(s, { type: "choose_option", optionId: "accept" });
        }
        return s;
      },
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits + 1,
    );
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
    expect(blanked.after.pendingChoice).toBeNull();
  });

  it("TechnoCo: a program costs 1 credit more to install, and its printed cost once TechnoCo is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      technoCoRezzed,
      "technoco-1",
      (s) => runnerInstall(s, "corroder-1"),
    );
    // Corroder's install cost is 2.
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 3,
    );
    expect(blanked.after.runner.credits).toBe(
      blanked.before.runner.credits - 2,
    );
  });

  it("TechnoCo: when the Runner installs a program the Corp may gain 1 credit, and nothing once TechnoCo is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      technoCoRezzed,
      "technoco-1",
      (s) => runnerInstall(s, "corroder-1"),
    );
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits + 1,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
  });

  it("Send a Message: when it is scored the Corp may rez a piece of ice ignoring all costs, and not once Send a Message is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["ice-wall", "send-a-message"] });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = corpInstall(s, "send-a-message-1", "new");
        // Advance Send a Message to its requirement of 5, without scoring it.
        for (let turn = 0; turn < 5; turn++) {
          while (
            (s.cards["send-a-message-1"]!.advancementCounters ?? 0) < 5 &&
            s.corp.clicks > 0
          ) {
            s = advance(s, "send-a-message-1");
          }
          if ((s.cards["send-a-message-1"]!.advancementCounters ?? 0) >= 5) {
            break;
          }
          s = toCorpAction(endTurn(s));
        }
        expect(s.cards["send-a-message-1"]!.advancementCounters).toBe(5);
        expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
        return s;
      },
      "send-a-message-1",
      (s) => {
        s = score(s, "send-a-message-1");
        if (s.pendingChoice?.sourceId === "send-a-message-1") {
          const iceWall = s.pendingChoice.options.find((o) =>
            o.id.includes("ice-wall-1"),
          );
          if (iceWall) {
            s = act(s, { type: "choose_option", optionId: iceWall.id });
          }
        }
        return s;
      },
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.corp.scoreArea).toContain("send-a-message-1");
    }
    expect(unblanked.after.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(unblanked.after.corp.credits).toBe(unblanked.before.corp.credits);
    expect(blanked.after.cards["ice-wall-1"]!.rezzed).toBe(false);
  });
});
