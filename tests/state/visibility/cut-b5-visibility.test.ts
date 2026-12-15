/**
 * Cut B cleanup, visibility (CR audit program, slice Cut B5): the
 * visibility rows area 4, FX-card-id, TL-leftovers-2 and cuts B1, B2 and B4
 * left. Each describe block is one findings row, and each test names what a
 * seat may or may not see, with its rule (CR 1.21, 10.2).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  getCardDef,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { evalEffect } from "../../../src/effects/eval.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import { endLooksAndReveals } from "../../../src/state/visibility/reveal.js";
import { canSeeCard } from "../../../src/state/visibility/seatVisibility.js";
import {
  hostCard,
  newRemote,
  putCard,
  replaceIdentity,
} from "../../helpers/setup.js";
import {
  seatRefs,
  toSeatRefs,
  trackableBy,
} from "../../../src/state/visibility/seatRefs.js";
import { openCardName } from "../../../src/state/visibility/seatVisibility.js";
import { moveCard } from "../../../src/state/zones.js";
import { chooseOption } from "../../../src/actions/chooseOption.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

function run(s: GameState, sourceId: string, effect: Effect): void {
  const r = evalEffect({ state: s, sourceId }, effect);
  expect(r.ok, r.ok ? "" : r.error).toBe(true);
}

const doKind = (action: Record<string, unknown>): Effect =>
  ({ op: "do", action }) as unknown as Effect;

describe("a revealed card is shown, not turned faceup (CR 1.21.3, 1.21.3a)", () => {
  it("an HQ card the Corp reveals is shown to the Runner while the ability resolves, and is never faceup", () => {
    const s = createInitialState();
    const portal = putCard(s, "public-health-portal", "corp:hq");
    const shown = putCard(s, "hedge-fund", "corp:hq");
    run(
      s,
      portal.id,
      doKind({ kind: "reveal_corp_hand_card", cardId: shown.id }),
    );
    expect(s.cards[shown.id]!.faceup).toBe(false);
    expect(s.cards[shown.id]!.revealing).toBe(true);
    expect(canSeeCard(s, shown.id, "runner")).toBe(true);
    endLooksAndReveals(s);
    expect(canSeeCard(s, shown.id, "runner")).toBe(false);
  });

  it("the top of R&D that Public Health Portal reveals stays on top, shown, and never faceup", () => {
    const s = createInitialState();
    const portal = putCard(s, "public-health-portal", "corp:hq");
    const top = putCard(s, "hedge-fund", "corp:rd", { index: 0 });
    run(s, portal.id, doKind({ kind: "reveal_top_of_rd" }));
    expect(s.corp.deck[0]).toBe(top.id);
    expect(s.cards[top.id]!.faceup).toBe(false);
    expect(s.cards[top.id]!.revealing).toBe(true);
  });

  it("the top of R&D that Woman in the Red Dress reveals is shown to both players, not faceup, while the Corp decides whether to draw it", () => {
    const s = createInitialState();
    const dress = putCard(s, "woman-in-the-red-dress", "runner:installed");
    const top = putCard(s, "hedge-fund", "corp:rd", { index: 0 });
    run(s, dress.id, doKind({ kind: "reveal_top_rd_corp_may_draw" }));
    expect(s.pendingChoice).not.toBeNull();
    expect(s.cards[top.id]!.faceup).toBe(false);
    expect(canSeeCard(s, top.id, "spectator")).toBe(true);
  });

  it("the cards Stargate reveals from R&D are not faceup while the Runner picks one to trash", () => {
    const s = createInitialState();
    const stargate = putCard(s, "stargate", "runner:installed");
    const tops = [0, 1, 2].map((i) =>
      putCard(s, "hedge-fund", "corp:rd", { index: i }),
    );
    run(s, stargate.id, doKind({ kind: "reveal_top_n_rd_trash_one", n: 3 }));
    for (const card of tops) expect(s.cards[card.id]!.faceup).toBe(false);
  });

  it("copies Reclamation Order reveals from Archives go to HQ facedown and hidden from the Runner, with the reveal on record", () => {
    const s = createInitialState();
    const order = putCard(s, "reclamation-order", "corp:play-area");
    const copy = putCard(s, "hedge-fund", "corp:archives");
    run(
      s,
      order.id,
      doKind({
        kind: "take_reclamation_copies_to_hq",
        defId: "hedge-fund",
        amount: 1,
      }),
    );
    expect(s.corp.hand).toContain(copy.id);
    expect(s.cards[copy.id]!.faceup).toBe(false);
    expect(canSeeCard(s, copy.id, "runner")).toBe(false);
    expect(s.reveals?.at(-1)?.cards.map((c) => c.title)).toEqual([
      "Hedge Fund",
    ]);
  });
});

describe("a card revealed by a search or a look is shown, not turned faceup (CR 1.21.3a, 1.21.6)", () => {
  it("the top of the stack revealed into the grip is shown to the Corp only while the ability resolves", () => {
    const s = createInitialState();
    const source = putCard(s, "sure-gamble", "runner:play-area");
    const top = putCard(s, "corroder", "runner:stack", { index: 0 });
    run(
      s,
      source.id,
      doKind({ kind: "reveal_runner_stack_top_to_grip", cardId: top.id }),
    );
    expect(s.runner.hand).toContain(top.id);
    expect(canSeeCard(s, top.id, "corp")).toBe(true);
    endLooksAndReveals(s);
    expect(canSeeCard(s, top.id, "corp")).toBe(false);
  });

  it("the operation the Corp searches out of R&D is revealed, then goes on top of R&D facedown", () => {
    const s = createInitialState();
    const source = putCard(s, "hedge-fund", "corp:play-area");
    putCard(s, "ice-wall", "corp:rd", { index: 0 });
    const op = putCard(s, "beanstalk-royalties", "corp:rd", { index: 1 });
    run(s, source.id, doKind({ kind: "search_rd_operation_to_top_rd" }));
    // The Corp searches R&D and picks the operation (CR 8.7.1a).
    const r = chooseOption(s, `choose-card:${op.id}`);
    if (!r.ok) throw new Error(r.error);
    const after = r.state;
    expect(after.corp.deck[0]).toBe(op.id);
    expect(after.cards[op.id]!.faceup).toBe(false);
    expect(canSeeCard(after, op.id, "runner")).toBe(true);
    endLooksAndReveals(after);
    expect(canSeeCard(after, op.id, "runner")).toBe(false);
  });
});

describe("the Runner cannot count the facedown cards the Corp can advance (CR 10.2.2a, 10.2.2b)", () => {
  /** A board with one facedown card in each of `roots`' remotes, and the kind resolving. */
  function placing(roots: string[]): GameState {
    const s = createInitialState();
    const source = putCard(s, "hedge-fund", "corp:play-area", { id: "op" });
    roots.forEach((defId, i) => {
      const remote = newRemote(s);
      putCard(s, defId, `server:${remote}:root`, { id: `root-${i}` });
    });
    run(s, source.id, doKind({ kind: "place_advancements", amount: 1 }));
    return s;
  }
  const runnerSees = (s: GameState) => engineIdView(s, "runner").pendingChoice;

  it("one facedown agenda or two: the Runner sees the same open choice, with its options hidden", () => {
    const one = placing(["hostile-takeover", "pad-campaign"]);
    const two = placing(["hostile-takeover", "project-atlas"]);
    expect(one.pendingChoice?.options.length).toBe(1);
    expect(two.pendingChoice?.options.length).toBe(2);
    expect(runnerSees(one)).toEqual(runnerSees(two));
    expect(runnerSees(one)?.options.map((o) => o.label)).toEqual(["Hidden"]);
  });

  it("no facedown card the Corp can advance, or one: the Runner sees a choice open either way", () => {
    const none = placing(["pad-campaign"]);
    const one = placing(["hostile-takeover"]);
    expect(none.pendingChoice?.options.map((o) => o.id)).toEqual(["adv-none"]);
    expect(runnerSees(none)).toEqual(runnerSees(one));
  });

  it("with every card faceup the count is open, so one card takes the counters with no choice", () => {
    const s = createInitialState();
    const source = putCard(s, "hedge-fund", "corp:play-area", { id: "op" });
    const remote = newRemote(s);
    const agenda = putCard(s, "hostile-takeover", `server:${remote}:root`);
    agenda.faceup = true;
    run(s, source.id, doKind({ kind: "place_advancements", amount: 1 }));
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[agenda.id]!.advancementCounters).toBe(1);
  });
});

/** The refs `viewer` gets for `ids`, in the order a list would carry them by ref. */
function inRefOrder(
  s: GameState,
  viewer: "corp" | "runner" | "spectator",
  ids: string[],
): string[] {
  const refs = seatRefs(s, viewer);
  return [...ids].sort((a, b) =>
    refs.byId.get(a)! < refs.byId.get(b)! ? -1 : 1,
  );
}

/**
 * The Runner's card `defId` where it is active: an identity as the Runner's
 * identity (CR 1.6.1), any other card installed. Returns its id.
 */
function runnerSource(s: GameState, defId: string): string {
  if (getCardDef(defId).type !== "identity") {
    return putCard(s, defId, "runner:installed").id;
  }
  const { id } = putCard(s, defId, "runner:identity");
  replaceIdentity(s, "runner", id);
  return id;
}

/** Four cards hosted facedown on Bookmark, not installed (CR 1.13.7d). */
function bookmarkGroup(): { s: GameState; bookmark: string; hosted: string[] } {
  const s = createInitialState();
  const bookmark = putCard(s, "bookmark", "runner:installed").id;
  const hosted = ["sure-gamble", "dirty-laundry", "easy-mark", "diesel"].map(
    (defId) => hostCard(s, defId, bookmark, { faceup: false }).id,
  );
  return { s, bookmark, hosted };
}

describe("the Corp cannot tell what the Runner looked at from whether they are asked (CR 1.21.2, 10.2.2b)", () => {
  /** MuslihaT looks at the top of the stack, with `top` there. */
  function looking(top: string): GameState {
    const s = createInitialState();
    const id = runnerSource(s, "muslihat-multifarious-marketeer");
    putCard(s, top, "runner:stack", { id: "top", index: 0 });
    run(
      s,
      id,
      doKind({ kind: "look_top_stack_may_reveal_breaker_or_run_event" }),
    );
    return s;
  }

  it("MuslihaT finds an icebreaker or not: the Corp and a spectator see the same open choice", () => {
    const breaker = looking("corroder");
    const other = looking("sure-gamble");
    expect(anyOrder(breaker.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["decline", "reveal-top:top"]),
    );
    expect(other.pendingChoice?.options.map((o) => o.id)).toEqual(["decline"]);
    for (const viewer of ["corp", "spectator"] as const) {
      expect(engineIdView(breaker, viewer).pendingChoice).toEqual(
        engineIdView(other, viewer).pendingChoice,
      );
    }
  });
});

describe("the other seat cannot tell which hidden grip or HQ cards an effect can use (CR 10.2.2a, 10.2.2b)", () => {
  /** The Runner resolves `source`'s `action` with `grip` in the grip. */
  function asked(
    source: string,
    action: Record<string, unknown>,
    grip: string[],
  ): GameState {
    const s = createInitialState();
    s.runner.credits = 20;
    for (const card of [...s.runner.hand]) moveCard(s, card, "runner:heap");
    const id = runnerSource(s, source);
    grip.forEach((defId, i) =>
      putCard(s, defId, "runner:grip", { id: `grip-${i}` }),
    );
    run(s, id, doKind(action));
    return s;
  }
  const topan = {
    kind: "install_from_grip_discount",
    types: ["program", "hardware", "resource"],
    discount: 2,
  };
  const paules = { kind: "may_host_one_program_or_hardware_from_grip_faceup" };

  it("Topan with a card it can install or with none: the Corp and a spectator see the same open choice", () => {
    const can = asked("topan-ormas-leader", topan, ["corroder", "sure-gamble"]);
    const cannot = asked("topan-ormas-leader", topan, [
      "sure-gamble",
      "diesel",
    ]);
    expect(can.pendingChoice?.options.map((o) => o.id)).toEqual([
      "install-grip-0",
    ]);
    expect(cannot.pendingChoice?.options.map((o) => o.id)).toEqual([
      "install-none",
    ]);
    for (const viewer of ["corp", "spectator"] as const) {
      expect(engineIdView(can, viewer).pendingChoice).toEqual(
        engineIdView(cannot, viewer).pendingChoice,
      );
    }
  });

  it("Arissana and DaVinci with a card they can install or with none: the Corp sees the same open choice", () => {
    const arissana = { kind: "install_program_from_grip_paying_cost" };
    const davinci = { kind: "install_from_grip_ignore_cost" };
    for (const [source, action] of [
      ["arissana-rocha-nahu-street-artist", arissana],
      ["davinci", davinci],
    ] as const) {
      const can = asked(source, action, ["corroder", "sure-gamble"]);
      if (source === "davinci") {
        // DaVinci installs a card costing up to its power counters.
        expect(can.pendingChoice?.options.map((o) => o.id)).toEqual([
          "install-none",
        ]);
      }
      const cannot = asked(source, action, ["sure-gamble", "diesel"]);
      expect(cannot.pendingChoice?.options.map((o) => o.id)).toEqual([
        "install-none",
      ]);
      for (const viewer of ["corp", "spectator"] as const) {
        expect(engineIdView(can, viewer).pendingChoice, source).toEqual(
          engineIdView(cannot, viewer).pendingChoice,
        );
      }
    }
  });

  it("Chatterjee University removes its power counter when no program is installed (CR 1.2.4)", () => {
    const chatterjee = { kind: "install_chatterjee_program_discount" };
    const counters = (s: GameState) =>
      Object.values(s.cards).find((c) => c.defId === "chatterjee-university")!
        .powerCounters;
    const withCounters = (grip: string[]) => {
      const s = asked(
        "chatterjee-university",
        { kind: "gain_credits", side: "runner", amount: 0 },
        grip,
      );
      const card = Object.values(s.cards).find(
        (c) => c.defId === "chatterjee-university",
      )!;
      card.powerCounters = 2;
      run(s, card.id, doKind(chatterjee));
      return s;
    };
    const none = withCounters(["sure-gamble"]);
    expect(none.pendingChoice?.options.map((o) => o.id)).toEqual([
      "install-none",
    ]);
    const r = chooseOption(none, "install-none");
    expect(r.ok).toBe(true);
    expect(counters(r.ok ? r.state : none)).toBe(1);
    expect(counters(withCounters([]))).toBe(1);
  });

  it("Paule's Café with no, one or three programs and hardware in the grip: the Corp sees the same open choice", () => {
    const boards = [
      ["sure-gamble", "diesel", "easy-mark"],
      ["corroder", "diesel", "easy-mark"],
      ["corroder", "gordian-blade", "t400-memory-diamond"],
    ].map((grip) => asked("paules-cafe", paules, grip));
    expect(boards.map((b) => b.pendingChoice?.options.length)).toEqual([
      1, 2, 4,
    ]);
    for (const viewer of ["corp", "spectator"] as const) {
      const views = boards.map((b) => engineIdView(b, viewer).pendingChoice);
      expect(views[1]).toEqual(views[0]);
      expect(views[2]).toEqual(views[0]);
    }
  });

  it("Humanoid Resources and Sudden Commandment with an operation in HQ or none: the Runner and a spectator see the same open choice", () => {
    const corpAsked = (kind: string, hq: string[]): GameState => {
      const s = createInitialState();
      for (const card of [...s.corp.hand]) moveCard(s, card, "corp:archives");
      const source = putCard(s, "hedge-fund", "corp:play-area").id;
      hq.forEach((defId, i) => putCard(s, defId, "corp:hq", { id: `hq-${i}` }));
      run(s, source, doKind({ kind }));
      return s;
    };
    for (const kind of [
      "may_play_operation_from_hq",
      "may_play_nonterminal_operation_from_hq",
    ]) {
      const can = corpAsked(kind, ["hedge-fund", "ice-wall"]);
      const cannot = corpAsked(kind, ["pad-campaign", "ice-wall"]);
      expect(anyOrder(can.pendingChoice?.options.map((o) => o.id))).toEqual(
        anyOrder(["play:hq-0", "decline"]),
      );
      expect(cannot.pendingChoice?.options.map((o) => o.id)).toEqual([
        "decline",
      ]);
      for (const viewer of ["runner", "spectator"] as const) {
        expect(engineIdView(can, viewer).pendingChoice, kind).toEqual(
          engineIdView(cannot, viewer).pendingChoice,
        );
      }
      // An empty HQ is open (CR 10.2.3a): nothing is asked.
      expect(corpAsked(kind, []).pendingChoice ?? null).toBeNull();
    }
  });

  it("Kingmaking with an agenda in HQ or none: the Runner sees the same open choice", () => {
    const corpAsked = (hq: string[]): GameState => {
      const s = createInitialState();
      for (const card of [...s.corp.hand]) moveCard(s, card, "corp:archives");
      const source = putCard(s, "hedge-fund", "corp:play-area").id;
      hq.forEach((defId, i) => putCard(s, defId, "corp:hq", { id: `hq-${i}` }));
      run(
        s,
        source,
        doKind({
          kind: "may_add_hq_agenda_ap_lte_to_score",
          maxAgendaPoints: 2,
        }),
      );
      return s;
    };
    const can = corpAsked(["hostile-takeover", "ice-wall"]);
    const cannot = corpAsked(["pad-campaign", "ice-wall"]);
    expect(can.pendingChoice?.options).toHaveLength(2);
    expect(cannot.pendingChoice?.options.map((o) => o.id)).toEqual(["decline"]);
    for (const viewer of ["runner", "spectator"] as const) {
      expect(engineIdView(can, viewer).pendingChoice).toEqual(
        engineIdView(cannot, viewer).pendingChoice,
      );
    }
  });

  it("Methuselah and Personal Workshop with hardware or a program in the grip or none: the Corp sees the same open choice", () => {
    for (const [source, action] of [
      [
        "methuselah",
        {
          kind: "may_trash_hardware_from_grip_place_hosted_credits",
          amount: 2,
        },
      ],
      [
        "personal-workshop",
        { kind: "host_grip_program_or_hardware_with_power_equal_install_cost" },
      ],
    ] as const) {
      const can = asked(source, action, ["t400-memory-diamond", "sure-gamble"]);
      const cannot = asked(source, action, ["sure-gamble", "diesel"]);
      expect(can.pendingChoice, source).toBeTruthy();
      expect(cannot.pendingChoice, source).toBeTruthy();
      for (const viewer of ["corp", "spectator"] as const) {
        expect(engineIdView(can, viewer).pendingChoice, source).toEqual(
          engineIdView(cannot, viewer).pendingChoice,
        );
      }
    }
  });

  it("a Corp choice over some HQ cards shows the Runner one hidden entry however many it offers, all of HQ included", () => {
    const offering = (n: number): GameState => {
      const s = createInitialState();
      for (const card of [...s.corp.hand]) moveCard(s, card, "corp:archives");
      const source = putCard(s, "hedge-fund", "corp:play-area").id;
      const hq = ["ice-wall", "enigma", "pad-campaign"].map(
        (defId, i) => putCard(s, defId, "corp:hq", { id: `hq-${i}` }).id,
      );
      run(s, source, {
        op: "choose",
        chooser: "corp",
        options: hq.slice(0, n).map((id) => ({
          id: `pick:${id}`,
          label: `Trash ${s.cards[id]!.title}`,
          effect: doKind({ kind: "trash_card", cardId: id }),
        })),
      } as Effect);
      return s;
    };
    const one = engineIdView(offering(1), "runner").pendingChoice;
    const two = engineIdView(offering(2), "runner").pendingChoice;
    expect(one?.options).toHaveLength(1);
    expect(two).toEqual(one);
    // Every HQ card looks the same too, or the Runner would learn that all
    // of HQ qualifies (Humanoid Resources over an HQ of operations).
    expect(engineIdView(offering(3), "runner").pendingChoice).toEqual(one);
  });
});

describe("cards hosted facedown without being installed are listed in no order a seat can follow (CR 1.13.7d, 10.2.2a)", () => {
  it("the Runner's view lists Glenn Station's facedown cards in the order of their refs, not the order they were hosted", () => {
    const s = createInitialState();
    const remote = newRemote(s);
    const glenn = putCard(s, "glenn-station", `server:${remote}:root`);
    const hosted = ["hedge-fund", "ice-wall", "pad-campaign", "enigma"].map(
      (defId) => hostCard(s, defId, glenn.id, { faceup: false }).id,
    );
    const rows = (viewer: "runner" | "corp") =>
      engineIdView(s, viewer)
        .servers.find((server) => server.id === remote)!
        .root.find((row) => row.id === glenn.id)!
        .hostedCards.map((row) => row.id);
    expect(rows("runner")).toEqual(inRefOrder(s, "runner", hosted));
    expect(inRefOrder(s, "runner", hosted)).not.toEqual(hosted);
    // The Corp controls the group and keeps its order (CR 1.13.7d).
    expect(rows("corp")).toEqual(hosted);
  });

  it("the Runner, who controls the group, keeps the order they hosted the cards in", () => {
    const { s, hosted } = bookmarkGroup();
    const refs = seatRefs(s, "runner");
    expect(toSeatRefs(hosted, refs)).toEqual(
      hosted.map((id) => refs.byId.get(id)),
    );
  });

  it("a facedown card on Bookmark is numbered for the Corp by its ref, so the number does not follow the card from one action to the next", () => {
    const { s, bookmark, hosted } = bookmarkGroup();
    const order = inRefOrder(s, "corp", hosted);
    for (const id of hosted) {
      expect(openCardName(s, id, "corp")).toBe(
        `facedown card ${order.indexOf(id) + 1} hosted on Bookmark`,
      );
    }
    void bookmark;
  });
});

describe("the facedown cards in Archives are listed in no order a seat can follow (CR 4.4.2, 10.2.2a)", () => {
  it("a list of facedown Archives cards sent to the Runner is in ref order, and the refs change every action", () => {
    const s = createInitialState();
    const ids = ["hedge-fund", "ice-wall", "pad-campaign", "enigma"].map(
      (defId) => putCard(s, defId, "corp:archives").id,
    );
    const runner = seatRefs(s, "runner");
    for (const id of ids)
      expect(trackableBy(s.cards[id]!, "runner")).toBe(false);
    expect(toSeatRefs(ids, runner)).toEqual(
      inRefOrder(s, "runner", ids).map((id) => runner.byId.get(id)),
    );
    // The Corp sees its own Archives and keeps the order.
    const corp = seatRefs(s, "corp");
    expect(toSeatRefs(ids, corp)).toEqual(ids.map((id) => corp.byId.get(id)));
  });

  it("legal intents and view rows naming those cards are reordered with them; other items keep their places", () => {
    const s = createInitialState();
    const ids = ["hedge-fund", "ice-wall", "pad-campaign", "enigma"].map(
      (defId) => putCard(s, defId, "corp:archives").id,
    );
    const runner = seatRefs(s, "runner");
    const legal = [
      { actor: "runner", action: { type: "pass_window" } },
      ...ids.map((cardId) => ({
        actor: "runner",
        action: { type: "access_card", cardId },
      })),
    ];
    const sent = toSeatRefs(legal, runner) as typeof legal;
    expect(sent[0]).toEqual(legal[0]);
    expect(
      sent.slice(1).map((e) => (e.action as { cardId: string }).cardId),
    ).toEqual(inRefOrder(s, "runner", ids).map((id) => runner.byId.get(id)));
  });
});

describe("cards set aside facedown are a group the other seat cannot tell apart (CR 4.8.7, 10.2.2b)", () => {
  it("a card the Corp sets aside facedown gets a new ref for the Runner every action, and keeps its ref for the Corp", () => {
    const s = createInitialState();
    const card = putCard(s, "hedge-fund", "corp:hq");
    moveCard(s, card.id, "corp:set-aside");
    s.cards[card.id]!.faceup = false;
    expect(trackableBy(s.cards[card.id]!, "runner")).toBe(false);
    expect(trackableBy(s.cards[card.id]!, "spectator")).toBe(false);
    expect(trackableBy(s.cards[card.id]!, "corp")).toBe(true);
  });
});

describe("a seat sees where a card on offer is when the offer follows open information (CR 4.6.2, 10.2.3a, 10.2.3b)", () => {
  function hermesBoard(chooser: "corp" | "runner"): GameState {
    const s = createInitialState();
    const remote = newRemote(s);
    putCard(s, "pad-campaign", `server:${remote}:root`, { id: "pad" });
    const source =
      chooser === "runner"
        ? putCard(s, "hermes", "runner:installed")
        : putCard(s, "replanting", "corp:play-area");
    run(
      s,
      source.id,
      doKind({
        kind: "add_installed_to_hq",
        ...(chooser === "runner" ? { chooser: "runner", unrezzed: true } : {}),
      }),
    );
    return s;
  }

  it("a spectator sees Hermes' option by where the facedown card is, as the Runner does", () => {
    const s = hermesBoard("runner");
    const labels = engineIdView(s, "spectator").pendingChoice?.options.map(
      (o) => o.label,
    );
    expect(labels).toEqual([
      "Add the facedown card in the root of Remote 1 to HQ",
    ]);
  });

  it("the Runner sees Replanting's option by where the card is; the Corp sees its title", () => {
    const s = hermesBoard("corp");
    expect(
      engineIdView(s, "corp").pendingChoice?.options.map((o) => o.label),
    ).toEqual(["Add PAD Campaign to HQ"]);
    const runnerView = engineIdView(s, "runner").pendingChoice;
    expect(runnerView?.options.map((o) => o.label)).toEqual([
      "Add the facedown card in the root of Remote 1 to HQ",
    ]);
    expect(JSON.stringify(runnerView)).not.toContain("PAD Campaign");
    expect(runnerView?.options[0]?.id).toBe("hq:pad");
  });
});
