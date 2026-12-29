/**
 * Who each of these cards asks, and the words of every option they are
 * offered: the choices the shared tag procedures open or sit beside. The
 * field check (`docs/field-check.md`) found that no test read them.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The open question: who is asked, and each option's words in order. */
function question(s: GameState) {
  expect(s.pendingChoice).toBeTruthy();
  return {
    chooser: s.pendingChoice!.chooser,
    labels: s.pendingChoice!.options.map((o) => o.label).sort(),
  };
}

const answer = (s: GameState, label: string): GameState =>
  act(s, {
    type: "choose_option",
    optionId: s.pendingChoice!.options.find((o) => o.label === label)!.id,
  });

/** The Corp's second turn, with `rig` installed and `tags` tags on the Runner. */
function corpTurn(hq: string[], rig: string[], tags: number): GameState {
  let s = toRunnerAction(endTurn(newGame({ hq, grip: rig })));
  // Set directly: how the Runner paid and was tagged is not the subject.
  s.runner.credits = 20;
  for (const id of rig) s = runnerInstall(s, `${id}-1`);
  s = toCorpAction(endTurn(s));
  s.corp.credits = 10;
  s.runner.tags = tags;
  return s;
}

describe("the Corp's operations that need a tagged Runner", () => {
  it("Best Defense asks the Corp for 1 installed card with an install cost of at most the Runner's tags", () => {
    // Decoy costs 1, Kati Jones 2 and Daily Casts 3.
    const s = play(
      corpTurn(["best-defense"], ["decoy", "kati-jones", "daily-casts"], 2),
      "best-defense-1",
    );
    expect(question(s)).toEqual({
      chooser: "corp",
      labels: ["Trash Decoy", "Trash Kati Jones"],
    });
  });

  it("Freelancer names each installed resource and nothing else, then asks for a second", () => {
    let s = play(
      corpTurn(["freelancer"], ["kati-jones", "daily-casts", "corroder"], 1),
      "freelancer-1",
    );
    expect(question(s)).toEqual({
      chooser: "corp",
      labels: [
        "Decline further trashes",
        "Trash Daily Casts",
        "Trash Kati Jones",
      ],
    });
    s = answer(s, "Trash Daily Casts");
    expect(question(s)).toEqual({
      chooser: "corp",
      labels: ["Decline further trashes", "Trash Kati Jones"],
    });
  });

  it("Greasing the Palm asks the Corp whether to remove 1 tag to advance the card it installed", () => {
    let s = play(
      corpTurn(["greasing-the-palm", "pad-campaign"], [], 1),
      "greasing-the-palm-1",
    );
    s = act(s, {
      type: "choose_option",
      optionId: "choose-card:pad-campaign-1",
    });
    if (s.pendingChoice?.options.some((o) => o.id.startsWith("install-dest"))) {
      const dest = s.pendingChoice.options.find((o) =>
        o.id.startsWith("install-dest"),
      )!;
      s = act(s, { type: "choose_option", optionId: dest.id });
    }
    expect(question(s)).toEqual({
      chooser: "corp",
      labels: ["Decline", "Remove 1 tag, place 1 advancement on PAD Campaign"],
    });
  });

  it("Snatch and Grab asks the Runner whether to take 1 tag to keep the connection", () => {
    let s = play(
      corpTurn(["snatch-and-grab"], ["kati-jones"], 0),
      "snatch-and-grab-1",
    );
    s = walk(s, (x) => x.pendingChoice?.chooser === "runner", {
      answer: (x) =>
        x.pendingChoice?.options.find((o) => o.id.startsWith("snatch-pick"))
          ?.id,
    });
    expect(question(s)).toEqual({
      chooser: "runner",
      labels: ["Allow trash of Kati Jones", "Take 1 tag to prevent trash"],
    });
  });
});

describe("the Runner's choice of a server", () => {
  it("Security Testing asks the Runner as their turn begins, and they may choose none", () => {
    let s = toRunnerAction(
      endTurn(
        corpInstall(
          newGame({ hq: ["pad-campaign"], grip: ["security-testing"] }),
          "pad-campaign-1",
          "new",
        ),
      ),
    );
    s = runnerInstall(s, "security-testing-1");
    s = toTurnBeginChoice(s, "runner");
    expect(question(s)).toEqual({
      chooser: "runner",
      labels: [
        "Choose archives",
        "Choose hq",
        "Choose rd",
        "Choose remote-1",
        "Do not choose a server",
      ],
    });
  });

  it("Omar Keung asks the Runner for HQ or R&D, with no other answer", () => {
    let s = toRunnerAction(
      endTurn(newGame({ runnerIdentity: "omar-keung-conspiracy-theorist" })),
    );
    // Applied as a paid ability: the listed identity ability starts no run
    // yet (filed, area 11; rulings-2-identity-1.test.ts).
    s = step(s, {
      type: "use_paid_ability",
      cardId: s.runner.identityId!,
      abilityId: "omar-archives",
      serverId: "archives",
    });
    s = walk(s, (x) => !!x.pendingChoice);
    expect(question(s)).toEqual({
      chooser: "runner",
      labels: ["Change attacked server to HQ", "Change attacked server to R&D"],
    });
  });
});
