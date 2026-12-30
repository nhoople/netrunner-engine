/**
 * Attitude Adjustment: after drawing 2, the Corp reveals up to 2 agendas
 * from HQ and/or Archives, gains 2 for each and shuffles them into R&D
 * (written from the rules and the printed text alone).
 *
 * Attitude Adjustment (play cost 2): "Draw 2 cards. Reveal up to 2 agendas
 * in HQ and/or Archives. Gain 2[credit] for each agenda revealed, then
 * shuffle those agendas into R&D."
 *
 * CR 1.21.3: "To reveal a card is to show its front face to all players,
 * then return it to its previous state." CR 10.2.2a: cards in HQ are
 * hidden information, so the Runner does not learn which HQ cards the
 * Corp may pick before one is revealed.
 *
 * HQ after the draws is exactly Hedge Fund, Hostile Takeover, Priority
 * Requisition and Project Atlas; Archives is empty; R&D below the 2 drawn
 * cards is Ice Wall, Enigma, PAD Campaign.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, seedRng } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  declineOffer,
  endTurn,
  newGame,
  play,
  runnerInstall,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const AGENDAS = ["Hostile Takeover", "Priority Requisition", "Project Atlas"];
const BELOW = ["ice-wall-1", "enigma-1", "pad-campaign-1"];

/** The Corp's turn 1, Attitude Adjustment played: its 2 draws are done. */
function played(): { before: GameState; s: GameState } {
  let s = newGame({
    hq: ["hedge-fund", "attitude-adjustment"],
    rd: [
      "hostile-takeover",
      "priority-requisition",
      "project-atlas",
      "ice-wall",
      "enigma",
      "pad-campaign",
    ],
  });
  // The Corp drew Hostile Takeover at the turn's start. HQ and R&D are
  // exactly the cards the case needs; the new game's placeholders leave.
  setZone(s, "corp:hq", [
    "hedge-fund-1",
    "hostile-takeover-1",
    "attitude-adjustment-1",
  ]);
  setZone(s, "corp:rd", [
    "priority-requisition-1",
    "project-atlas-1",
    ...BELOW,
  ]);
  const before = snapshot(s);
  s = play(s, "attitude-adjustment-1");
  expect(anyOrder(s.corp.hand)).toEqual(
    anyOrder([
      "hedge-fund-1",
      "hostile-takeover-1",
      "priority-requisition-1",
      "project-atlas-1",
    ]),
  );
  expect(s.corp.deck).toEqual(BELOW);
  return { before, s };
}

function reveals(s: GameState, seat: "corp" | "runner") {
  return getPublicView(s, seat)
    .reveals.filter((r) => r.sourceTitle === "Attitude Adjustment")
    .flatMap((r) => r.cards.map((c) => c.title));
}

/** The agendas the "Reveal …" options name, and how many other options there are. */
function offer(s: GameState) {
  const options = s.pendingChoice?.options ?? [];
  const named = options.filter((o) => AGENDAS.some((t) => o.label.includes(t)));
  return {
    agendas: anyOrder(
      named.map((o) => AGENDAS.find((t) => o.label.includes(t))!),
    ),
    others: options.length - named.length,
  };
}

function optionNaming(s: GameState, title: string): string {
  const option = s.pendingChoice?.options.find((o) => o.label.includes(title));
  if (!option) throw new Error(`no option names ${title}`);
  return option.id;
}

describe("Attitude Adjustment reveals up to 2 agendas from HQ, 2 credits each, and shuffles them into R&D (Attitude Adjustment, CR 1.21.3, 10.2.2a)", () => {
  it("the Corp is offered Done and the 3 agendas only; Priority Requisition is shown to both seats; then Done and the other 2 agendas; after Hostile Takeover no third offer, 4 credits at once, both in R&D", () => {
    const start = played();
    let s = start.s;

    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(offer(s)).toEqual({ agendas: anyOrder(AGENDAS), others: 1 });
    expect(
      s.pendingChoice?.options.some((o) => o.label.includes("Hedge Fund")),
    ).toBe(false);
    // The Runner's view names no HQ card (CR 10.2.2a).
    const runnerChoice = JSON.stringify(
      getPublicView(s, "runner").pendingChoice,
    );
    for (const title of [...AGENDAS, "Hedge Fund"]) {
      expect(runnerChoice).not.toContain(title);
    }

    let before = snapshot(s);
    s = act(s, {
      type: "choose_option",
      optionId: optionNaming(s, "Priority Requisition"),
    });
    expect(reveals(s, "corp")).toEqual(["Priority Requisition"]);
    expect(reveals(s, "runner")).toEqual(["Priority Requisition"]);
    // The credits come in the next sentence, for all the agendas together.
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(offer(s)).toEqual({
      agendas: anyOrder(["Hostile Takeover", "Project Atlas"]),
      others: 1,
    });

    before = snapshot(s);
    s = act(s, {
      type: "choose_option",
      optionId: optionNaming(s, "Hostile Takeover"),
    });
    // Up to 2: no third offer.
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, { "corp.credits": 4 });
    for (const seat of ["corp", "runner"] as const) {
      expect(anyOrder(reveals(s, seat))).toEqual(
        anyOrder(["Priority Requisition", "Hostile Takeover"]),
      );
    }
    // Play cost 2, then 2 for each of the 2 agendas.
    expectStateDelta(start.before, s, { "corp.credits": -2 + 4 });
    expect(anyOrder(s.corp.hand)).toEqual(
      anyOrder(["hedge-fund-1", "project-atlas-1"]),
    );
    expect(anyOrder(s.corp.deck)).toEqual(
      anyOrder([...BELOW, "priority-requisition-1", "hostile-takeover-1"]),
    );
  });

  it("R&D is shuffled: over 20 seeds the 5 cards are not always in the same order (printed text)", () => {
    let base = played().s;
    base = act(base, {
      type: "choose_option",
      optionId: optionNaming(base, "Priority Requisition"),
    });
    const pick = optionNaming(base, "Hostile Takeover");
    const orders = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const s = structuredClone(base);
      seedRng(s, seed);
      const after = act(s, { type: "choose_option", optionId: pick });
      expect(after.corp.deck).toHaveLength(5);
      orders.add(after.corp.deck.join(","));
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it("control: Done at once: no credits beyond the play cost, nothing revealed, R&D below the drawn cards unchanged", () => {
    const start = played();
    let s = start.s;
    const done = s.pendingChoice?.options.find(
      (o) => !AGENDAS.some((t) => o.label.includes(t)),
    );
    s = act(s, { type: "choose_option", optionId: done!.id });
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(start.before, s, { "corp.credits": -2 });
    expect(s.corp.deck).toEqual(BELOW);
    expect(reveals(s, "runner")).toEqual([]);
    expect(s.corp.hand).toHaveLength(4);
  });
});

it("Attitude Adjustment: Hyoubu Institute's credit for the reveal, and PAD Tap's offer for it, come before the 4 credits (CR 9.11.3, 10.3.5)", () => {
  let s = newGame({
    corpIdentity: "hyoubu-institute-absolute-clarity",
    hq: ["attitude-adjustment", "project-atlas", "hostile-takeover"],
    rd: Array<string>(8).fill("ice-wall"),
    grip: ["pad-tap"],
  });
  s = runnerInstall(toRunnerAction(s), "pad-tap-1");
  s = toCorpAction(endTurn(s));
  s = play(s, "attitude-adjustment-1");
  const before = s.corp.credits;
  s = takeOffer(s, "Reveal Project Atlas");
  // Both reveals are one instruction: nothing resolves between them.
  expect(s.corp.credits).toBe(before);
  s = takeOffer(s, "Reveal Hostile Takeover");
  expect(s.pendingChoice?.sourceId).toBe("pad-tap-1");
  expect(s.corp.credits).toBe(before + 1);
  expect(s.corp.hand).toContain("project-atlas-1");
  s = declineOffer(s);
  expect(s.corp.credits).toBe(before + 5);
  expect(s.corp.deck).toContain("project-atlas-1");
  expect(s.corp.deck).toContain("hostile-takeover-1");
});
