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
import type { Primitive } from "../../../src/effects/ir/primitive.js";
import { dealDamage } from "../../../src/state/damageAndPrevention/damage.js";
import { installRunnerCardEffect } from "../../../src/effects/install/runnerInstallFromGripKinds.js";
import { endTurn, newGame, toRunnerAction } from "../../helpers/game.js";
import { step } from "../../helpers/walk.js";
import { eventsOf, ofKind } from "../../helpers/events.js";
import { putCard, setZone, startRunAt } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HARISHCHANDRA = "harishchandra-ent-where-youre-the-star";

/** The Runner's action phase: `source` installed, and only `grip` in the grip. */
function board(
  source: string,
  grip: string[],
  corpIdentity?: string,
): GameState {
  const s = toRunnerAction(
    endTurn(
      newGame({
        hq: ["pad-campaign"],
        grip,
        stack: ["diesel", "diesel"],
        ...(corpIdentity ? { corpIdentity } : {}),
      }),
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

const run = (s: GameState, source: string, action: Primitive) =>
  evalEffect({ state: s, sourceId: `${source}-src` }, { op: "do", action });
const labels = (s: GameState) => s.pendingChoice?.options.map((o) => o.label);
const trashes = (s: GameState) =>
  ofKind(eventsOf(s), "trash_card").map(({ card, by, cause }) => ({
    card,
    by,
    cause,
  }));

describe("a card from the grip is offered, with a way to decline (CR 1.15.2, 10.2.2a)", () => {
  it.each<[string, string, string[], Primitive, string[], string[]?]>([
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
      ["Install Corroder", "Done installing"],
    ],
    [
      "hosting 1 faceup",
      "personal-workshop",
      ["corroder", "diesel"],
      { kind: "may_host_one_program_or_hardware_from_grip_faceup" },
      ["Host Corroder faceup", "Decline"],
      ["host-grip-faceup:corroder-1", "decline"],
    ],
    [
      "Personal Workshop with nothing to host",
      "personal-workshop",
      ["diesel"],
      { kind: "host_grip_program_or_hardware_with_power_equal_install_cost" },
      ["No card can be hosted"],
      ["host-none"],
    ],
  ])("%s", (_name, source, grip, action, expected, ids) => {
    const s = board(source, grip);
    run(s, source, action);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(labels(s)!.map((l) => l.replace(/ for \d+¢.*$/, ""))).toEqual(
      expected,
    );
    if (ids) expect(s.pendingChoice!.options.map((o) => o.id)).toEqual(ids);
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

describe("Patchwork: 'you may trash 1 card from your grip to lower the install cost by 2' (CR 8.5.16d)", () => {
  const install = (s: GameState) =>
    evalEffect(
      { state: s, sourceId: "patchwork-src" },
      installRunnerCardEffect("corroder-1", { from: "grip" }),
    );

  it("each other card in the grip may pay, or Patchwork is not used, and the Corp does not see which (CR 10.2.2a)", () => {
    const s = board("patchwork", ["corroder", "diesel", "sure-gamble"]);
    expect(install(s).ok).toBe(true);
    expect(s.pendingChoice?.prompt).toBe(
      "Patchwork: trash a card from your grip to install Corroder paying 2¢ less.",
    );
    expect(
      s.pendingChoice?.options.map(({ id, label }) => [id, label]),
    ).toEqual([
      ["patchwork-decline", "Do not use Patchwork"],
      ["patchwork-grip:diesel-1", "Trash Diesel from the grip (2¢ less)"],
      [
        "patchwork-grip:sure-gamble-1",
        "Trash Sure Gamble from the grip (2¢ less)",
      ],
    ]);
    expect(s.pendingChoice?.hiddenFromOpponent).toBe(true);
  });

  it("with the grip revealed the Corp sees them too (CR 10.2.3b)", () => {
    const s = board("patchwork", ["corroder", "diesel"], HARISHCHANDRA);
    s.runner.tags = 1; // "While the Runner is tagged, they play with their grip revealed"
    expect(install(s).ok).toBe(true);
    expect(s.pendingChoice?.hiddenFromOpponent).toBeFalsy();
  });
});

describe("Monolith: 'install up to 2 programs from your grip' (CR 1.15.2)", () => {
  it("a second program is offered after the first, and no third", () => {
    let s = board("monolith", ["corroder", "corroder", "corroder"]);
    run(s, "monolith", {
      kind: "install_up_to_n_programs_from_grip_discount",
      remaining: 2,
      discount: 4,
    });
    for (const id of ["corroder-1", "corroder-2"]) {
      s = step(s, { type: "choose_option", optionId: `monolith:${id}` });
      // Before the second install the Runner may trash an installed program (CR 8.5.16c).
      if (s.pendingChoice?.options.some((o) => o.id === "choose-cards-done")) {
        s = step(s, { type: "choose_option", optionId: "choose-cards-done" });
      }
      expect(s.cards[id]!.zone).toBe("runner:installed");
    }
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toEqual(["corroder-3"]);
  });
});

describe("No One Home prevents what its interrupt answered: all tags, or all net damage (CR 9.9.5)", () => {
  it("net damage: none is done", () => {
    const s = board("no-one-home", ["diesel", "sure-gamble"]);
    putCard(s, "net-shield", "runner:installed", { id: "net-shield-1" });
    dealDamage(s, "net", 1, "pad-campaign-1");
    expect(s.pendingDamage?.remaining).toBe(1);
    run(s, "no-one-home", {
      kind: "prevent_all_tags_or_net_damage",
      mode: "net",
    } as unknown as Primitive);
    expect(s.pendingDamage).toBeNull();
    expect(s.runner.hand).toHaveLength(2);
  });
});
