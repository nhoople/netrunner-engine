/**
 * Each part a cost can be made of, checked by itself: the player can pay it, or
 * lacks what it takes (CR 1.16.1); and which instructions at the start of an
 * option are what its chooser pays (CR 1.16.11a, 1.16.11b).
 */
import { describe, expect, it } from "vitest";
import type { Effect } from "../../../src/effects/ir/effect.js";
import type { Primitive } from "../../../src/effects/ir/primitive.js";
import { paidOption } from "../../../src/effects/keywordsAndCredits/paidOptions.js";
import { evalEffect } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  abilityCost,
  effectHasKind,
  payCost,
} from "../../../src/state/keywordsAndCredits/costs.js";
import {
  canPayAll,
  canPayCost,
} from "../../../src/state/keywordsAndCredits/payability.js";
import { eventsOf } from "../../helpers/events.js";
import {
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

const SOURCE = "aumakua-1";

/** The Runner's action with Aumakua installed, its counters gone, and nothing else to pay with. */
function bare(): GameState {
  let s = toRunnerAction(newGame({ grip: ["aumakua", "easy-mark"] }));
  s = toRunnerAction(runnerInstall(s, SOURCE));
  setZone(s, "runner:grip", []);
  setZone(s, "runner:stack", []);
  s.runner.credits = 0;
  s.runner.clicks = 0;
  s.corp.credits = 0;
  s.corp.clicks = 0;
  s.cards[SOURCE]!.virusCounters = 0;
  return s;
}

function payable(
  s: GameState,
  payer: "corp" | "runner",
  ...actions: Primitive[]
): boolean {
  return canPayAll(
    s,
    payer,
    actions.map((action) => ({
      effect: { op: "do", action },
      sourceId: SOURCE,
    })),
  );
}

describe("What one part of a cost takes (CR 1.16.1)", () => {
  it("trashing cards from the grip needs that many cards", () => {
    const s = bare();
    const cost: Primitive = { kind: "trash_n_from_grip", amount: 1 };
    expect(payable(s, "runner", cost)).toBe(false);
    putCard(s, "easy-mark", "runner:grip", { id: "easy-mark-9" });
    expect(payable(s, "runner", cost)).toBe(true);
  });

  it("trashing an installed Corp card needs one installed", () => {
    const s = bare();
    const cost: Primitive = { kind: "trash_must_installed" };
    expect(payable(s, "runner", cost)).toBe(false);
    putCard(s, "ice-wall", "server:hq:ice", { id: "ice-wall-9" });
    expect(payable(s, "runner", cost)).toBe(true);
  });

  it("trashing an installed Runner card needs one besides the card that asks", () => {
    let s = bare();
    const cost: Primitive = { kind: "trash_installed_runner", pick: "choose" };
    expect(payable(s, "runner", cost)).toBe(false);
    s = toRunnerAction(
      newGame({ grip: ["aumakua", "corroder"], stack: ["easy-mark"] }),
    );
    s = toRunnerAction(runnerInstall(s, SOURCE));
    s = toRunnerAction(runnerInstall(s, "corroder-1"));
    expect(payable(s, "runner", cost)).toBe(true);
  });

  it("trashing the top card of R&D or of the stack needs a card there, one for each part", () => {
    const s = bare();
    setZone(s, "corp:rd", []);
    const rd: Primitive = { kind: "trash_top_of_rd" };
    const stack: Primitive = { kind: "trash_top_of_stack" };
    expect(payable(s, "corp", rd)).toBe(false);
    expect(payable(s, "runner", stack)).toBe(false);
    putCard(s, "easy-mark", "runner:stack", { id: "easy-mark-9" });
    expect(payable(s, "runner", stack)).toBe(true);
    expect(payable(s, "runner", stack, stack)).toBe(false);
    // A card in the stack does not stand in for one in R&D.
    expect(payable(s, "corp", rd)).toBe(false);
  });

  it("trashing from the grip, or moving hosted cards to HQ, needs the cards", () => {
    const s = bare();
    const self = s.cards[SOURCE]!;
    expect(canPayCost(s, "runner", { trashFromGrip: 1 }, self)).toBe(false);
    expect(canPayCost(s, "corp", { addHostedCardsToHq: 1 }, self)).toBe(false);
    expect(canPayCost(s, "corp", { addHostedCardsToHq: 1 })).toBe(false);
    putCard(s, "easy-mark", "runner:grip", { id: "easy-mark-9" });
    expect(canPayCost(s, "runner", { trashFromGrip: 1 }, self)).toBe(true);
  });

  it("an agenda forfeits itself only from the score area (CR 8.2.5)", () => {
    const s = bare();
    const forfeits = (id: string) =>
      canPayAll(s, "corp", [
        {
          effect: { op: "do", action: { kind: "forfeit_self" } },
          sourceId: id,
        },
      ]);
    putCard(s, "false-lead", "corp:hq", { id: "false-lead-8" });
    putCard(s, "false-lead", "corp:score", { id: "false-lead-9" });
    expect(forfeits("false-lead-8")).toBe(false);
    expect(forfeits("false-lead-9")).toBe(true);
    // With no card named, no agenda can forfeit itself.
    expect(canPayCost(s, "corp", { forfeitSelf: true })).toBe(false);
  });

  it("an installed card that adds itself to the score area always can", () => {
    const cost: Primitive = {
      kind: "add_to_corp_score_as_agenda",
      agendaPoints: 1,
    };
    expect(payable(bare(), "corp", cost)).toBe(true);
  });

  it("a tag that would be prevented pays nothing, but one that cannot be avoided does (CR 1.16.1b)", () => {
    const s = startRun(
      toRunnerAction(
        newGame({
          runnerIdentity: "jesminder-sareen-girl-behind-the-curtain",
        }),
      ),
      "hq",
      "breach",
      null,
    );
    expect(payable(s, "runner", { kind: "give_tags", amount: 1 })).toBe(false);
    expect(
      payable(s, "runner", {
        kind: "give_tags",
        amount: 1,
        cannotBeAvoided: true,
      }),
    ).toBe(true);
  });

  it("jacking out needs a run that has not ended (CR 6.1.4)", () => {
    const s = bare();
    const cost: Primitive = { kind: "jack_out" };
    expect(payable(s, "runner", cost)).toBe(false);
    s.runner.clicks = 1;
    const running = startRun(s, "hq", "breach", null);
    expect(payable(running, "runner", cost)).toBe(true);
    evalEffect(
      { state: running, sourceId: SOURCE },
      { op: "do", action: { kind: "end_the_run" } },
    );
    expect(running.run?.endedTheRun).toBe(true);
    expect(payable(running, "runner", cost)).toBe(false);
  });

  it("an instruction that is no cost cannot be paid", () => {
    const gain: Primitive = { kind: "gain_credits", side: "runner", amount: 1 };
    expect(payable(bare(), "runner", gain)).toBe(false);
  });

  it("trashing a program from the grip needs a program there", () => {
    const s = bare();
    const cost = { trashProgramFromGrip: true } as const;
    putCard(s, "easy-mark", "runner:grip", { id: "easy-mark-9" });
    expect(canPayCost(s, "runner", cost)).toBe(false);
    const other = toRunnerAction(newGame({ grip: ["corroder"] }));
    setZone(other, "runner:grip", ["corroder-1"]);
    expect(canPayCost(other, "runner", cost)).toBe(true);
  });

  it("Trash an installed program needs one installed, whether or not a card asks", () => {
    const cost = {
      trashInstalledProgramUnlessOwnInstalledTrashedThisTurn: true,
    } as const;
    const s = bare();
    expect(canPayCost(s, "runner", cost)).toBe(true);
    setZone(s, "runner:installed", []);
    expect(canPayCost(s, "runner", cost)).toBe(false);
  });

  it("a tag as a trigger cost cannot be paid when Jesminder Sareen would prevent it (CR 1.16.1b)", () => {
    const running = (runnerIdentity?: string): GameState =>
      startRun(
        toRunnerAction(newGame(runnerIdentity ? { runnerIdentity } : {})),
        "hq",
        "breach",
        null,
      );
    expect(canPayCost(running(), "runner", { tags: 1 })).toBe(true);
    expect(
      canPayCost(
        running("jesminder-sareen-girl-behind-the-curtain"),
        "runner",
        { tags: 1 },
      ),
    ).toBe(false);
  });

  it("net damage paid as a cost cannot be prevented by Net Shield; the same damage from an effect can (CR 1.16.1a)", () => {
    for (const asCost of [true, false]) {
      let s = toRunnerAction(
        newGame({ grip: ["net-shield", "easy-mark", "easy-mark"] }),
      );
      s = toRunnerAction(runnerInstall(s, "net-shield-1"));
      setZone(s, "runner:grip", ["easy-mark-1", "easy-mark-2"]);
      s.runner.credits = 5;
      const done = evalEffect(
        { state: s, sourceId: s.runner.identityId },
        {
          op: "do",
          action: {
            kind: "net_damage",
            amount: 1,
            ...(asCost ? { asCost: true } : {}),
          },
        },
      );
      expect(done).toEqual({ ok: true });
      expect(s.pendingDamage === null).toBe(asCost);
      expect(s.runner.hand).toHaveLength(asCost ? 1 : 2);
    }
  });

  it("net damage paid as a cost is suffered as net damage (CR 10.4.1)", () => {
    const s = bare();
    putCard(s, "easy-mark", "runner:grip", { id: "easy-mark-9" });
    payCost(s, "runner", { netDamage: 1 }, "test", s.cards[SOURCE]!);
    expect(eventsOf(s)).toContainEqual(
      expect.objectContaining({
        kind: "suffer_damage",
        damage: "net",
        amount: 1,
      }),
    );
  });
});

describe("Shattered Remains's payment (CR 1.16.11a)", () => {
  it("with 0 credits the ability ends with nothing asked; with 1 the Corp is asked", () => {
    for (const credits of [0, 1]) {
      const s = bare();
      s.corp.credits = credits;
      const card = putCard(s, "shattered-remains", "corp:hq");
      card.advancementCounters = 1;
      const done = evalEffect(
        { state: s, sourceId: card.id },
        { op: "do", action: { kind: "shattered_remains_access" } },
      );
      expect(done).toEqual({ ok: true });
      expect(s.pendingChoice?.sourceId).toBe(
        credits === 0 ? undefined : card.id,
      );
    }
  });
});

describe("What the chooser of an option pays (CR 1.16.11a, 1.16.11b)", () => {
  const GAIN: Primitive = { kind: "gain_credits", side: "runner", amount: 1 };

  function optionPayable(
    s: GameState,
    chooser: "corp" | "runner",
    ...actions: Primitive[]
  ): boolean {
    const effect: Effect = {
      op: "seq",
      effects: actions.map((action) => ({ op: "do", action })),
    };
    return paidOption(
      { state: s, sourceId: SOURCE },
      effect,
      chooser,
      () => true,
    ).payable;
  }

  it.each<[string, Primitive]>([
    ["credits", { kind: "lose_credits", side: "runner", amount: 1 }],
    ["clicks", { kind: "lose_clicks", side: "runner", amount: 1 }],
    ["the top card of the stack", { kind: "trash_top_of_stack" }],
    ["a power counter", { kind: "remove_power_counter", amount: 1 }],
    ["an agenda counter", { kind: "remove_agenda_counters", amount: 1 }],
    ["a virus counter", { kind: "remove_virus_counters", amount: 1 }],
    ["the agenda itself", { kind: "forfeit_self" }],
  ])("with none to pay with, %s cannot be the price of a gain", (_, cost) => {
    expect(optionPayable(bare(), "runner", cost, GAIN)).toBe(false);
  });

  it.each<[string, Primitive]>([
    ["loses credits", { kind: "lose_credits", side: "runner", amount: 1 }],
    ["loses clicks", { kind: "lose_clicks", side: "runner", amount: 1 }],
    ["trashes a card of the stack", { kind: "trash_top_of_stack" }],
  ])(
    "an option of the Corp's in which the Runner %s costs the Corp nothing",
    (_, part) => {
      expect(optionPayable(bare(), "corp", part, GAIN)).toBe(true);
    },
  );

  it("clicks the Corp chooses to lose are a price the Corp needs to have (CR 1.16.11a)", () => {
    const s = bare();
    const loss: Primitive = { kind: "lose_clicks", side: "corp", amount: 1 };
    s.corp.clicks = 0;
    expect(optionPayable(s, "corp", loss, GAIN)).toBe(false);
    s.corp.clicks = 1;
    expect(optionPayable(s, "corp", loss, GAIN)).toBe(true);
  });

  it("losing up to 2 credits for a gain each is not a price: with none, the option is open (CR 1.2.4)", () => {
    const loss: Primitive = {
      kind: "lose_credits",
      side: "runner",
      amount: 2,
      gainPerCreditLost: { side: "runner", per: 1 },
    };
    expect(optionPayable(bare(), "runner", loss, GAIN)).toBe(true);
  });

  it("an option that opens with a gain costs nothing, whatever follows", () => {
    const loss: Primitive = { kind: "lose_clicks", side: "runner", amount: 1 };
    expect(optionPayable(bare(), "runner", GAIN, loss)).toBe(true);
  });

  it("an option that opens with instructions of its own costs nothing", () => {
    const inner: Effect = {
      op: "seq",
      effects: [{ op: "do", action: GAIN }],
    };
    const effect: Effect = {
      op: "seq",
      effects: [inner, { op: "do", action: GAIN }],
    };
    const ctx = { state: bare(), sourceId: SOURCE };
    expect(paidOption(ctx, effect, "runner", () => true).payable).toBe(true);
  });

  it("an option that is a price from end to end needs all of it (CR 1.16.10b)", () => {
    const s = bare();
    const parts: Primitive[] = [
      { kind: "lose_clicks", side: "runner", amount: 1 },
      { kind: "remove_virus_counters", amount: 1 },
    ];
    s.runner.clicks = 1;
    expect(optionPayable(s, "runner", ...parts)).toBe(false);
    s.cards[SOURCE]!.virusCounters = 1;
    expect(optionPayable(s, "runner", ...parts)).toBe(true);
  });
});

describe("A card trashed by a run effect (CR 1.14.5)", () => {
  it("cards the Corp trashes from HQ at random are trashed by the Corp", () => {
    const s = toRunnerAction(newGame({ hq: ["pad-campaign"] }));
    setZone(s, "corp:hq", ["pad-campaign-1"]);
    evalEffect(
      { state: s, sourceId: "pad-campaign-1" },
      { op: "do", action: { kind: "reveal_trash_random_from_hq", amount: 1 } },
    );
    expect(eventsOf(s)).toContainEqual(
      expect.objectContaining({
        kind: "trash_card",
        card: "pad-campaign-1",
        by: "corp",
      }),
    );
  });
});

describe("A cost counted from the encounter (CR 1.16.1, 1.16.2b)", () => {
  it("Baklan Bochkin's counters cannot be paid while no ice is encountered, however many he has", () => {
    const s = bare();
    const baklan = putCard(s, "baklan-bochkin", "runner:installed");
    baklan.powerCounters = 9;
    const cost = abilityCost(baklan.paidAbilities![0]!, s, baklan);
    expect(canPayCost(s, "runner", cost, baklan)).toBe(false);
  });
});

describe("What an ability does is read wherever its instructions hold it", () => {
  const kinds = new Set(["gain_credits"]);
  const gain = { op: "do", action: { kind: "gain_credits", amount: 1 } };

  it.each([
    ["the instruction itself", gain],
    ["an effect it wraps", { op: "prevent", effect: gain }],
    ["the then half of a condition", { op: "if", then: gain }],
    ["the else half of a condition", { op: "if", else: gain }],
    ["one step of several", { op: "seq", effects: [{ op: "noop" }, gain] }],
  ])("finds the kind in %s", (_where, effect) => {
    expect(effectHasKind(effect, kinds)).toBe(true);
    expect(effectHasKind(effect, new Set(["draw_cards"]))).toBe(false);
  });
});
