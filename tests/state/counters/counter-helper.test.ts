/**
 * The counter helpers on their own (src/state/counters/counters.ts, CR 1.9),
 * and the card effects that call them where no other test checks the count:
 * what each call changes, the event it records, and what it leaves alone.
 */
import { describe, expect, it } from "vitest";
import {
  createInitialState,
  evalEffect,
  fx,
  getPublicView,
} from "../../../src/index.js";
import type { CardInstance, GameState } from "../../../src/index.js";
import type { Primitive } from "../../../src/effects/ir/primitive.js";
import {
  countersOn,
  hadVirusCounterPlaced,
  moveSetAsideCounters,
  placeCounters,
  removeCounters,
  returnCountersToBank,
} from "../../../src/state/counters/counters.js";
import { spendVirusCounters } from "../../../src/state/cardFlags/cardDeclarations.js";
import { blankAbilitiesUntilCorpTurnEnd } from "../../../src/state/continuous/lingeringEffects.js";
import { fireOnDiscardPhaseEnd } from "../../../src/state/triggers/miscConditionalHooks.js";
import { resolveStoredOrInlineConditionalInstance } from "../../../src/state/triggers/storedTriggers.js";
import {
  resolveMarilynTrash,
  trashCard,
} from "../../../src/state/hostingAndTrash/trash.js";
import { eventsOf, pendingFrom } from "../../helpers/events.js";
import { newRemote, putCard } from "../../helpers/setup.js";

const ROOT = "server:remote-1:root";
const ICE = "server:hq:ice";
const RIG = "runner:installed";

/** A new game with these cards put in play, active. */
function table(...cards: [defId: string, id: string, zone: string][]): {
  s: GameState;
  c: Record<string, CardInstance>;
} {
  const s = createInitialState();
  newRemote(s, "remote-1");
  const c: Record<string, CardInstance> = {};
  for (const [defId, id, zone] of cards) {
    c[id] = putCard(s, defId, zone as never, { id });
    if (zone.startsWith("server:")) c[id].rezzed = true;
  }
  eventsOf(s);
  return { s, c };
}

/** Resolve one instruction from that card, and the events it recorded. */
function resolve(s: GameState, sourceId: string, action: Primitive) {
  const r = evalEffect({ state: s, sourceId }, fx.do(action));
  expect(r.ok).toBe(true);
  return eventsOf(s);
}

const counterEvents = (s: GameState) =>
  eventsOf(s).filter((e) => e.kind.endsWith("_counters"));

describe("removing counters (CR 1.2.4)", () => {
  it("removes as many as the card has at most, and records that number once", () => {
    const { s } = table(["pad-campaign", "pad", ROOT]);
    placeCounters(s, "pad", "power", 2);
    eventsOf(s);
    expect(removeCounters(s, "pad", "power", 5)).toBe(2);
    expect(countersOn(s, "pad", "power")).toBe(0);
    expect(eventsOf(s)).toEqual([
      { kind: "remove_counters", card: "pad", counter: "power", amount: 2 },
    ]);
  });

  it("from a card with none, or from no card, removes 0 and records nothing", () => {
    const { s } = table(["pad-campaign", "pad", ROOT]);
    expect(removeCounters(s, "pad", "power", 1)).toBe(0);
    expect(removeCounters(s, "pad", "power", "all")).toBe(0);
    expect(removeCounters(s, "no-such-card", "power", "all")).toBe(0);
    expect(countersOn(s, "no-such-card", "power")).toBe(0);
    expect(eventsOf(s)).toEqual([]);
  });
});

describe("counters going back to the bank (CR 1.12.1, 10.3.1g)", () => {
  it("records each type once with its number, and none for a type at 0", () => {
    const { s, c } = table(["pad-campaign", "pad", ROOT]);
    placeCounters(s, "pad", "power", 2);
    placeCounters(s, "pad", "credit", 3);
    placeCounters(s, "pad", "advancement", 1);
    removeCounters(s, "pad", "advancement", 1);
    eventsOf(s);
    returnCountersToBank(s, c.pad!);
    expect(eventsOf(s)).toEqual([
      { kind: "remove_counters", card: "pad", counter: "power", amount: 2 },
      { kind: "remove_counters", card: "pad", counter: "credit", amount: 3 },
    ]);
    expect(countersOn(s, "pad", "power")).toBe(0);
    expect(countersOn(s, "pad", "credit")).toBe(0);
  });
});

describe("what an ice gains for each advancement counter on it is right at once (CR 9.4.1)", () => {
  it("Woodcutter has one subroutine for each counter after each is placed, removed or returned", () => {
    const { s, c } = table(["woodcutter", "wood", ICE]);
    const subs = () => c.wood!.subroutines?.length ?? 0;
    placeCounters(s, "wood", "advancement", 2);
    expect(subs()).toBe(2);
    removeCounters(s, "wood", "advancement", 1);
    expect(subs()).toBe(1);
    returnCountersToBank(s, c.wood!);
    expect(subs()).toBe(0);
  });

  it.each([
    ["Woodcutter (one for each advancement counter)", "woodcutter", "power"],
    ["Envelopment (one for each power counter)", "envelopment", "advancement"],
  ] as const)(
    "%s keeps a subroutine another card gave it when a counter of another type is placed or removed",
    (_name, defId, type) => {
      const { s, c } = table([defId, "ice", ICE]);
      const own = defId === "woodcutter" ? "advancement" : "power";
      placeCounters(s, "ice", own, 1);
      c.ice!.subroutines!.push({
        id: "given",
        text: "End the run.",
        effect: fx.do({ kind: "end_the_run" }),
      });
      const before = c.ice!.subroutines!.map((sub) => sub.id);
      placeCounters(s, "ice", type, 2);
      expect(c.ice!.subroutines!.map((sub) => sub.id)).toEqual(before);
      removeCounters(s, "ice", type, "all");
      expect(c.ice!.subroutines!.map((sub) => sub.id)).toEqual(before);
    },
  );
});

describe("a virus counter placed on a program this turn (Surge)", () => {
  it("only a virus counter counts as one", () => {
    const { s, c } = table(["imp", "imp", RIG]);
    placeCounters(s, "imp", "power", 1);
    expect(hadVirusCounterPlaced(s, c.imp!)).toBe(false);
    placeCounters(s, "imp", "virus", 1);
    expect(hadVirusCounterPlaced(s, c.imp!)).toBe(true);
  });
});

describe("the first advancement counter of the turn in a root (NeoTokyo Grid)", () => {
  it("the grid's ability becomes pending once, for the Corp, and no other card's does", () => {
    const { s } = table(
      ["pad-campaign", "pad", ROOT],
      ["neotokyo-grid", "grid", ROOT],
    );
    placeCounters(s, "pad", "advancement", 1);
    expect(s.turn.storedConditionalPending).toEqual([
      expect.objectContaining({ cardId: "grid", controller: "corp" }),
    ]);
    placeCounters(s, "pad", "advancement", 1);
    expect(pendingFrom(s, "grid")).toBe(1);
    expect(pendingFrom(s, "pad")).toBe(0);
  });

  it("an unrezzed grid, or one that lost its abilities, does nothing (CR 9.1.8)", () => {
    const unrezzed = table(["neotokyo-grid", "grid", ROOT]);
    unrezzed.c.grid!.rezzed = false;
    const blank = table(["neotokyo-grid", "grid", ROOT]);
    blankAbilitiesUntilCorpTurnEnd(blank.s, {
      createdBy: blank.s.corp.identityId,
      cardId: "grid",
    });
    for (const { s } of [unrezzed, blank]) {
      placeCounters(s, "grid", "advancement", 1);
      expect(s.turn.storedConditionalPending).toEqual([]);
    }
  });
});

describe("a card that loses its abilities", () => {
  it("does not resolve an ability that is still pending (CR 9.6.10)", () => {
    for (const blanked of [false, true]) {
      const { s } = table(
        ["pad-campaign", "pad", ROOT],
        ["neotokyo-grid", "grid", ROOT],
      );
      placeCounters(s, "pad", "advancement", 1);
      const due = s.turn.storedConditionalPending.shift()!;
      if (blanked) {
        blankAbilitiesUntilCorpTurnEnd(s, {
          createdBy: s.corp.identityId,
          cardId: "grid",
        });
      }
      s.pendingAbilities = [
        {
          id: "due",
          abilityKey: due.abilityKey,
          sourceId: "grid",
          controller: due.controller,
          mandatory: due.mandatory,
          status: "pending",
          independentOfSource: false,
          windowId: null,
          payload: { kind: "stored_conditional", effectKey: due.effectKey },
        },
      ];
      const credits = s.corp.credits;
      resolveStoredOrInlineConditionalInstance(s, "due");
      expect(s.corp.credits).toBe(credits + (blanked ? 0 : 1));
    }
  });

  it("at the end of a discard phase, meets no condition (CR 9.12.1d)", () => {
    const { s } = table(["nihilo-agent", "nihilo", ROOT]);
    blankAbilitiesUntilCorpTurnEnd(s, {
      createdBy: s.corp.identityId,
      cardId: "nihilo",
    });
    fireOnDiscardPhaseEnd(s, ["nihilo"]);
    expect(pendingFrom(s, "nihilo")).toBe(0);
    expect(s.pendingChoice).toBeNull();
    expect(eventsOf(s)).toEqual([]);
  });
});

describe("where the counters go", () => {
  it("Hivemind pays the virus counters that the card itself does not have", () => {
    const { s, c } = table(["imp", "imp", RIG], ["hivemind", "hive", RIG]);
    placeCounters(s, "imp", "virus", 1);
    placeCounters(s, "hive", "virus", 2);
    spendVirusCounters(s, c.imp!, 2);
    expect(countersOn(s, "imp", "virus")).toBe(0);
    expect(countersOn(s, "hive", "virus")).toBe(1);
  });

  it("Marilyn Campaign shuffled into R&D has no credits on it (CR 1.12.1)", () => {
    const { s } = table(["marilyn-campaign", "mc", ROOT]);
    placeCounters(s, "mc", "credit", 6);
    trashCard(s, "mc", { by: "runner" });
    resolveMarilynTrash(s, "marilyn-rd:mc");
    expect(s.corp.deck).toContain("mc");
    expect(countersOn(s, "mc", "credit")).toBe(0);
  });

  it("an agenda returned from the Runner's score area to HQ has no counters (CR 1.12.1)", () => {
    const { s } = table(["nisei-mk-ii", "nisei", "runner:score"]);
    placeCounters(s, "nisei", "agenda", 1);
    resolve(s, s.corp.identityId, {
      kind: "return_stolen_agenda_to_hq",
      cardId: "nisei",
    });
    expect(s.corp.hand).toContain("nisei");
    expect(countersOn(s, "nisei", "agenda")).toBe(0);
  });

  it("a card added to HQ from a score area has no counters (CR 1.12.1)", () => {
    const { s } = table(["nisei-mk-ii", "nisei", "corp:score"]);
    placeCounters(s, "nisei", "agenda", 1);
    resolve(s, s.corp.identityId, { kind: "move_to_hq", cardId: "nisei" });
    expect(s.corp.hand).toContain("nisei");
    expect(countersOn(s, "nisei", "agenda")).toBe(0);
  });
});

describe("how many counters an instruction places or moves", () => {
  it("as many advancement counters as it says", () => {
    const { s } = table(["ice-wall", "wall", ICE]);
    resolve(s, "wall", {
      kind: "place_advancement_on_card",
      cardId: "wall",
      amount: 2,
    });
    expect(countersOn(s, "wall", "advancement")).toBe(2);
  });

  it("a trashed card whose counters are set aside gives away only what is left of them (CR 9.5.5)", () => {
    const { s } = table(
      ["reconstruction-contract", "rc", "corp:archives"],
      ["ice-wall", "wall", ICE],
    );
    s.resolvingSetAsideAdvancements = { sourceId: "rc", count: 3 };
    for (const total of [2, 3]) {
      resolve(s, "rc", {
        kind: "move_advancements_resolve",
        destId: "wall",
        amount: 2,
      });
      expect(countersOn(s, "wall", "advancement")).toBe(total);
    }
  });

  it("counters set aside come off what is set aside as they are placed, and only for the card they came from (CR 9.5.5, 1.9.2b)", () => {
    const { s } = table(
      ["incubator", "inc", "runner:heap"],
      ["cache", "cache", RIG],
      ["imp", "imp", RIG],
    );
    expect(
      moveSetAsideCounters(s, "inc", "imp", "virus", 2),
      "nothing is set aside",
    ).toBe(0);
    s.resolvingSetAsideVirus = { sourceId: "inc", count: 3 };
    expect(moveSetAsideCounters(s, "cache", "imp", "virus", 2)).toBe(0);
    expect(moveSetAsideCounters(s, "inc", "no-card", "virus", 2)).toBe(0);
    expect(countersOn(s, "imp", "virus"), "from another card").toBe(0);
    expect(counterEvents(s)).toEqual([]);
    expect(moveSetAsideCounters(s, "inc", "imp", "virus", 2)).toBe(2);
    expect(countersOn(s, "imp", "virus")).toBe(2);
    expect(counterEvents(s)).toEqual([
      {
        kind: "place_counters",
        card: "imp",
        counter: "virus",
        amount: 2,
        from: "inc",
      },
    ]);
    expect(getPublicView(s, "corp").countersSetAside).toMatchObject([
      { type: "virus", count: 1 },
    ]);
    expect(
      moveSetAsideCounters(s, "inc", "imp", "virus", 5),
      "no more than are set aside",
    ).toBe(1);
    expect(countersOn(s, "imp", "virus")).toBe(3);
    expect(getPublicView(s, "corp").countersSetAside).toEqual([]);
  });

  it("Audacity: 1 on the first card, then a choice for the second", () => {
    const { s } = table(
      ["audacity", "aud", "corp:archives"],
      ["ice-wall", "wall", ICE],
    );
    resolve(s, "aud", { kind: "place_one_then_choose", cardId: "wall" });
    expect(countersOn(s, "wall", "advancement")).toBe(1);
    expect(s.pendingChoice?.options.map((o) => o.label)).toEqual([
      "Place 1 advancement on Ice Wall",
    ]);
  });

  it("Net Mercur: 1 credit on itself", () => {
    const { s } = table(["net-mercur", "nm", RIG]);
    resolve(s, "nm", { kind: "net_mercur_place_credit" });
    expect(countersOn(s, "nm", "credit")).toBe(1);
  });

  it("Voting Machine Initiative with no counter left: the Runner keeps the click", () => {
    const { s } = table(["voting-machine-initiative", "vmi", "corp:score"]);
    s.runner.clicks = 4;
    resolve(s, "vmi", { kind: "spend_voting_machine_lose_click" });
    expect(s.runner.clicks).toBe(4);
  });

  it("Red Planet Couriers offers the total of every installed card, and moves each other card's counters once", () => {
    const { s } = table(
      ["red-planet-couriers", "rpc", "corp:archives"],
      ["ice-wall", "wall", ICE],
      ["ice-wall", "wall-2", ICE],
    );
    placeCounters(s, "wall", "advancement", 2);
    placeCounters(s, "wall-2", "advancement", 1);
    resolve(s, "rpc", { kind: "move_all_advancements" });
    expect(s.pendingChoice?.options.map((o) => o.label)).toEqual([
      "Move 3 advancements onto Ice Wall",
      "Move 3 advancements onto Ice Wall",
    ]);
    const onto = s.pendingChoice!.options.find((o) => o.id === "move:wall")!;
    const r = evalEffect({ state: s, sourceId: "rpc" }, onto.effect);
    expect(r.ok).toBe(true);
    expect(countersOn(s, "wall", "advancement")).toBe(3);
    // The counters already on Ice Wall stay where they are.
    expect(counterEvents(s)).toEqual([
      {
        kind: "remove_counters",
        card: "wall-2",
        counter: "advancement",
        amount: 1,
      },
      {
        kind: "place_counters",
        card: "wall",
        counter: "advancement",
        amount: 1,
        from: "wall-2",
      },
    ]);
  });
});
