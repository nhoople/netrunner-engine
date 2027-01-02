/**
 * An additional cost that trashes an installed card is paid together with the
 * play cost (CR 1.16.10b), and one checkpoint follows both (CR 1.16.3). So the
 * player says which card they trash before anything is paid.
 *
 * Set directly: the credit pools, the tag Subcontract needs, and the
 * installed cards the costs trash.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  CR,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  applyAction,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { hostCard, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });
const optionIds = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

describe("the card trashed as an additional cost is picked before anything is paid (CR 1.16.10b)", () => {
  it.each([
    ["scavenge", 0, ["corroder", "gordian-blade"]],
    ["spec-work", 1, ["corroder", "gordian-blade"]],
    ["trade-in", 1, ["box-e", "akamatsu-mem-chip"]],
  ] as const)(
    "%s (play cost %i): both installed cards are offered, and only the one picked is trashed",
    (event, cost, cards) => {
      let s = toRunnerAction(newGame({ grip: [event] }));
      for (const id of cards) putCard(s, id, "runner:installed", { id });
      s.runner.credits = 10;
      s = play(s, `${event}-1`);
      expect(s.pendingChoice?.prompt).toBe(
        "Choose a card to trash as an additional cost (1 of 1).",
      );
      expect(optionIds(s)).toEqual(cards.map((id) => `cost-card:${id}`));
      expect(s.runner.credits).toBe(10);
      expect(s.runner.hand).toContain(`${event}-1`);
      s = choose(s, `cost-card:${cards[1]}`);
      expect(s.runner.discardPile).toContain(cards[1]);
      expect(s.runner.installed).toEqual([cards[0]]);
      // Trade-In then gives half of Akamatsu Mem Chip's 1 credit, rounded
      // down; Spec Work gives 4 credits.
      expect(s.runner.credits).toBe(
        10 - cost + (event === "spec-work" ? 4 : 0),
      );
    },
  );

  it("Mutate: both rezzed pieces of ice are offered, the unrezzed one is not, and only the one picked is trashed", () => {
    let s = newGame({
      hq: ["mutate", "ice-wall", "enigma", "vanilla"],
      rd: ["wall-of-static"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "vanilla-1", { ice: "archives" });
    s = toCorpAction(toRunnerAction(endTurn(s)));
    s.cards["ice-wall-1"]!.rezzed = true;
    s.cards["enigma-1"]!.rezzed = true;
    s.corp.credits = 10;
    s = play(s, "mutate-1");
    expect(optionIds(s).sort()).toEqual([
      "cost-card:enigma-1",
      "cost-card:ice-wall-1",
    ]);
    expect(s.corp.credits).toBe(10);
    s = choose(s, "cost-card:enigma-1");
    expect(s.corp.credits).toBe(8);
    expect(s.corp.discardPile).toContain("enigma-1");
    expect(s.servers["hq"]!.ice).toEqual(["ice-wall-1"]);
    expect(s.servers["rd"]!.ice).not.toContain("enigma-1");
  });

  it("The Price of Freedom at a play cost of 1 (Rolling Brownout): the last credit and Dadiana Chacon are paid together, so she deals no damage", () => {
    let s = newGame({
      hq: ["rolling-brownout"],
      grip: ["the-price-of-freedom", "sure-gamble", "diesel", "easy-mark"],
    });
    s = toRunnerAction(endTurn(play(s, "rolling-brownout-1")));
    putCard(s, "dadiana-chacon", "runner:installed", { id: "dadiana" });
    putCard(s, "kati-jones", "runner:installed", { id: "kati" });
    s.runner.credits = 1;
    s = play(s, "the-price-of-freedom-1");
    expect(optionIds(s).sort()).toEqual([
      "cost-card:dadiana",
      "cost-card:kati",
    ]);
    expect(s.runner.credits).toBe(1);
    const hand = s.runner.hand.filter((id) => id !== "the-price-of-freedom-1");
    s = choose(s, "cost-card:dadiana");
    expect(s.runner.credits).toBe(0);
    expect(s.runner.discardPile).toContain("dadiana");
    expect(s.runner.hand).toEqual(hand);
    expect(s.runner.installed).toEqual(["kati"]);
  });

  it("Mutate with no rezzed ice cannot be played: its additional cost cannot be paid (CR 1.16.1)", () => {
    let s = newGame({ hq: ["mutate", "ice-wall"] });
    s = toCorpAction(corpInstall(s, "ice-wall-1", { ice: "hq" }));
    s.corp.credits = 10;
    const refused = applyAction(s, {
      type: "play_operation",
      cardId: "mutate-1",
    });
    expect(refused).toMatchObject({
      ok: false,
      error: "The Corp cannot pay all the costs to play this operation.",
    });
    expect(!refused.ok && refused.cites.map((c) => c.number)).toEqual([
      CR.playOperation.number,
    ]);
  });

  it("an event in the heap cannot be played, so nothing is asked about its cost (CR 5.2.7e)", () => {
    const s = toRunnerAction(newGame({}));
    putCard(s, "scavenge", "runner:heap", { id: "scavenge" });
    putCard(s, "mimic", "runner:installed", { id: "mimic" });
    putCard(s, "corroder", "runner:installed", { id: "corroder" });
    // Nor can a card that does not exist.
    for (const cardId of ["scavenge", "no-such-card"]) {
      expect(applyAction(s, { type: "play_event", cardId }).ok).toBe(false);
    }
  });

  it("Isolation hosted on Bling: the resource is picked before anything is paid, as it is from the grip", () => {
    let s = toRunnerAction(newGame({}));
    putCard(s, "bling", "runner:installed", { id: "bling" });
    hostCard(s, "isolation", "bling", { id: "isolation" });
    putCard(s, "daily-casts", "runner:installed", { id: "casts" });
    putCard(s, "kati-jones", "runner:installed", { id: "kati" });
    s.runner.credits = 2;
    s = play(s, "isolation");
    expect(optionIds(s).sort()).toEqual(["cost-card:casts", "cost-card:kati"]);
    expect(s.runner.credits).toBe(2);
    // Isolation is hosted faceup and both resources are public, so the Corp
    // may see what is offered.
    const shown = getPublicView(s, "corp").pendingChoice;
    expect(shown?.options.map((o) => o.label).sort()).toEqual([
      "Daily Casts",
      "Kati Jones",
    ]);
    s = choose(s, "cost-card:casts");
    expect(s.runner.credits).toBe(7);
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["casts", "isolation"]),
    );
    expect(s.runner.installed).toEqual(["bling", "kati"]);
  });

  it("Moshing hosted on Bling: the 3 cards it trashes are picked from the whole grip", () => {
    let s = toRunnerAction(
      newGame({ grip: ["sure-gamble", "diesel", "easy-mark", "corroder"] }),
    );
    putCard(s, "bling", "runner:installed", { id: "bling" });
    hostCard(s, "moshing", "bling", { id: "moshing" });
    s = play(s, "moshing");
    const grip = [...s.runner.hand];
    expect(optionIds(s)).toEqual(grip.map((id) => `cost-card:${id}`));
    for (const id of ["sure-gamble-1", "diesel-1", "easy-mark-1"]) {
      s = choose(s, `cost-card:${id}`);
    }
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["sure-gamble-1", "diesel-1", "easy-mark-1"]),
    );
    expect(s.runner.hand).toContain("corroder-1");
  });

  it("Subcontract plays Mutate: the Corp picks one of its rezzed pieces of ice, by name, and only that one is trashed (CR 1.16.10)", () => {
    let s = newGame({
      hq: ["subcontract", "mutate", "ice-wall", "enigma", "vanilla"],
      rd: ["wall-of-static"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "vanilla-1", { ice: "archives" });
    s = toCorpAction(toRunnerAction(endTurn(s)));
    s.cards["ice-wall-1"]!.rezzed = true;
    s.cards["enigma-1"]!.rezzed = true;
    s.corp.credits = 10;
    s.runner.tags = 1;
    s = play(s, "subcontract-1");
    s = choose(s, "subcontract-play:mutate-1");
    // Nothing is paid until the ice is picked (CR 1.16.10b).
    expect(s.corp.credits).toBe(10);
    expect(s.corp.hand).toContain("mutate-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.prompt).toBe(
      "Choose a card to trash as an additional cost (1 of 1).",
    );
    expect(s.pendingChoice?.options.map((o) => [o.id, o.label])).toEqual([
      ["cost-card:ice-wall-1", "Ice Wall"],
      ["cost-card:enigma-1", "Enigma"],
    ]);
    s = choose(s, "cost-card:enigma-1");
    expect(s.corp.credits).toBe(8);
    expect(s.corp.discardPile).toContain("enigma-1");
    expect(s.servers["hq"]!.ice).toEqual(["ice-wall-1"]);
    expect(s.servers["rd"]!.ice).not.toContain("enigma-1");
  });
});
