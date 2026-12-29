/**
 * What a Runner is asked when a card lets them use a card from the grip
 * (the count is hidden from the Corp, CR 10.2.2a, and they may decline), and
 * which player a trash belongs to (CR 1.14.5).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { evalEffect } from "../../../src/effects/eval.js";
import type { EffectAction } from "../../../src/effects/ir/types.js";
import { endTurn, newGame, toRunnerAction } from "../../helpers/game.js";
import { eventsOf, ofKind } from "../../helpers/events.js";
import { putCard, setZone, startRunAt } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The Runner's action phase: `source` installed, and only `grip` in the grip. */
function board(source: string, grip: string[]): GameState {
  const s = toRunnerAction(
    endTurn(
      newGame({ hq: ["pad-campaign"], grip, stack: ["diesel", "diesel"] }),
    ),
  );
  setZone(
    s,
    "runner:grip",
    grip.map(
      (defId, i) =>
        `${defId}-${grip.slice(0, i + 1).filter((g) => g === defId).length}`,
    ),
  );
  putCard(s, source, "runner:installed", { id: `${source}-src` });
  s.runner.credits = 20; // paying is not the subject
  eventsOf(s); // only what follows is of interest
  return s;
}

const run = (s: GameState, source: string, action: EffectAction) =>
  evalEffect({ state: s, sourceId: `${source}-src` }, { op: "do", action });
const labels = (s: GameState) => s.pendingChoice?.options.map((o) => o.label);
const trashes = (s: GameState) =>
  ofKind(eventsOf(s), "trash_card").map(({ card, by, cause }) => ({
    card,
    by,
    cause,
  }));

describe("a card from the grip is offered, with a way to decline (CR 1.15.2, 10.2.2a)", () => {
  it.each<[string, string, string[], EffectAction, string[]]>([
    [
      "Methuselah",
      "methuselah",
      ["dyson-mem-chip", "diesel"],
      { kind: "may_trash_hardware_from_grip_place_hosted_credits", amount: 4 },
      ["Trash Dyson Mem Chip; place 4¢ on Methuselah", "Decline"],
    ],
    [
      "London Library",
      "london-library",
      ["corroder", "diesel"],
      { kind: "host_non_virus_program_ignore_cost" },
      ["Install Corroder on London Library", "Decline"],
    ],
    [
      "Diana's Hunt",
      "daily-casts",
      ["corroder", "diesel"],
      { kind: "may_install_diana_program_from_grip_ignoring_costs" },
      ["Install Corroder, ignoring all costs", "Decline"],
    ],
    [
      "Monolith",
      "monolith",
      ["corroder", "diesel"],
      {
        kind: "install_up_to_n_programs_from_grip_discount",
        remaining: 2,
        discount: 4,
      },
      ["Install Corroder, ignoring all costs", "Done installing"],
    ],
    [
      "hosting 1 faceup",
      "personal-workshop",
      ["corroder", "diesel"],
      { kind: "may_host_one_program_or_hardware_from_grip_faceup" },
      ["Host Corroder faceup", "Decline"],
    ],
    [
      "Personal Workshop with nothing to host",
      "personal-workshop",
      ["diesel"],
      { kind: "host_grip_program_or_hardware_with_power_equal_install_cost" },
      ["No card can be hosted"],
    ],
  ])("%s", (_name, source, grip, action, expected) => {
    const s = board(source, grip);
    run(s, source, action);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(labels(s)!.map((l) => l.replace(/ for \d+¢.*$/, ""))).toEqual(
      expected,
    );
  });
});

describe("whose trash it is (CR 1.14.5)", () => {
  it("cards trashed from the grip as a cost are trashed by the Runner (CR 1.16.1)", () => {
    const s = board("daily-casts", ["diesel", "corroder"]);
    run(s, "daily-casts", { kind: "trash_n_from_grip", amount: 2 });
    expect(trashes(s)).toEqual(
      expect.arrayContaining([
        { card: "diesel-1", by: "runner", cause: "cost" },
        { card: "corroder-1", by: "runner", cause: "cost" },
      ]),
    );
  });

  it("The Price's controller trashes the top of the stack", () => {
    const s = board("daily-casts", ["diesel"]);
    const top = s.runner.deck.slice(0, 2);
    run(s, "daily-casts", {
      kind: "trash_top_n_may_install_discount",
      count: 2,
      discount: 3,
    });
    expect(trashes(s).map(({ card, by }) => ({ card, by }))).toEqual(
      top.map((card) => ({ card, by: "runner" })),
    );
  });

  it("Wake Up Call: the Runner trashes the card", () => {
    const s = board("daily-casts", ["diesel"]);
    putCard(s, "dyson-mem-chip", "runner:installed", { id: "chip" });
    run(s, "daily-casts", { kind: "trash_wake_up_call", cardId: "chip" });
    expect(trashes(s)).toMatchObject([{ card: "chip", by: "runner" }]);
  });

  it("Sacrificial Clone: its controller trashes the cards, and only the Runner loses credits", () => {
    const s = board("sacrificial-clone", ["diesel"]);
    putCard(s, "dyson-mem-chip", "runner:installed", { id: "chip" });
    const corp = s.corp.credits;
    run(s, "sacrificial-clone", { kind: "prevent_all_damage" });
    expect(trashes(s).map(({ card, by }) => ({ card, by }))).toEqual(
      expect.arrayContaining([
        { card: "chip", by: "runner" },
        { card: "diesel-1", by: "runner" },
      ]),
    );
    expect(s.runner.credits).toBe(0);
    expect(s.corp.credits).toBe(corp);
  });
});

describe("a tag taken to pay for something cannot be avoided (CR 1.16.1b)", () => {
  it("Snatch and Grab: Decoy gets no window", () => {
    const s = board("daily-casts", ["diesel"]);
    putCard(s, "decoy", "runner:installed", { id: "decoy-1" });
    run(s, "daily-casts", { kind: "prevent_with_tag" });
    expect(s.pendingTags ?? null).toBeNull();
    expect(s.runner.tags).toBe(1);
  });
});

describe("Fear the Masses: the Runner says which copies to reveal (CR 1.15.2)", () => {
  it("the question names the grip", () => {
    const s = startRunAt(
      board("daily-casts", ["fear-the-masses"]),
      "rd",
      "initiation",
      null,
    );
    run(s, "daily-casts", { kind: "reveal_copies_trash_rd" });
    expect(s.pendingChoice?.prompt).toMatch(/reveal from the grip/);
  });
});
