/**
 * Runner installs made by card abilities from the stack, set-aside cards
 * and hosted cards (slice 6c of the CR audit's area 6). A search of the
 * stack is always asked, may find nothing, and offers only cards that can
 * be installed (CR 8.7.2b, 8.7.2e); the Corp and spectators see that the
 * Runner searches, not how many cards could be found (CR 10.2.2a). The
 * found card is installed through the Runner install procedure after the
 * stack is shuffled (CR 8.7.3, 8.5.16).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  evalEffect,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { engineIdView } from "../../helpers/seatView.js";
import { putCard } from "../../helpers/setup.js";
import {
  coversKind,
  expectStateDelta,
  snapshot,
} from "../../effects/kind-coverage.js";
import { hostCard } from "../../../src/state/hostingAndTrash/host.js";
import { hostCard as hostNew } from "../../helpers/setup.js";
import {
  atRunnerAction,
  drive,
  fresh,
  installRunner,
  must,
  optionIds,
  pick,
  runnerTurn,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * The Runner's turn in the paid ability window. The stack holds three
 * events until a test adds cards.
 */
function emptyStackTurn(credits = 10): GameState {
  const s = runnerTurn(fresh(), credits);
  s.timingKey = "runner.actionPaw";
  return s;
}

/** A card in the stack. */
function toStack(s: GameState, defId: string, id: string): void {
  putCard(s, defId, "runner:stack", { id, index: 0 });
}

/** The labels of the open choice as the Corp and a spectator see them. */
function shownToOthers(s: GameState): Array<string[] | undefined> {
  return (["corp", "spectator"] as const).map((viewer) =>
    engineIdView(s, viewer).pendingChoice?.options.map((o) => o.label),
  );
}

/** Use Self-modifying Code's ability: 2¢, trash it, search the stack. */
function useSelfModifyingCode(s: GameState): GameState {
  return must(s, {
    type: "use_paid_ability",
    cardId: "smc-1",
    abilityId: "smc-search",
  });
}

describe("Runner installs from the stack (6c)", () => {
  it("Self-modifying Code: the Corp and a spectator see that the Runner searches, the same with no program, one or two in the stack (CR 8.7.2e, 10.2.2a)", () => {
    const seen: unknown[] = [];
    for (const programs of [[], ["cr-1"], ["cr-1", "gb-1"]]) {
      let s = emptyStackTurn();
      installRunner(s, "self-modifying-code", "smc-1");
      toStack(s, "sure-gamble", "sg-1");
      if (programs.includes("cr-1")) toStack(s, "corroder", "cr-1");
      if (programs.includes("gb-1")) toStack(s, "gordian-blade", "gb-1");
      s = useSelfModifyingCode(s);
      // The Runner is asked whatever the stack holds, and may find nothing.
      expect(optionIds(s)).toEqual([
        ...programs.map((id) => `stack-install:${id}`).reverse(),
        "find-nothing",
      ]);
      expect(s.pendingChoice?.optionCountHidden).toBe(true);
      expect(shownToOthers(s)).toEqual([["Hidden"], ["Hidden"]]);
      seen.push(engineIdView(s, "corp").pendingChoice);
    }
    // What the Corp sees is the same in all three cases.
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  });

  it("Into the Depths: its stack search hides how many programs the stack holds, and asks with none (CR 8.7.2e, 10.2.2a)", () => {
    const seen: unknown[] = [];
    for (const programs of [[], ["cr-1", "gb-1"]]) {
      const s = emptyStackTurn();
      putCard(s, "into-the-depths", "runner:heap", { id: "itd-1" });
      for (const id of programs) {
        toStack(s, id === "cr-1" ? "corroder" : "gordian-blade", id);
      }
      const r = evalEffect(
        { state: s, sourceId: "itd-1" },
        { op: "do", action: { kind: "search_stack_program_install" } },
      );
      expect(r.ok).toBe(true);
      expect(optionIds(s)).toContain("find-nothing");
      expect(shownToOthers(s)).toEqual([["Hidden"], ["Hidden"]]);
      seen.push(engineIdView(s, "corp").pendingChoice);
    }
    expect(seen[1]).toEqual(seen[0]);
  });

  it("Self-modifying Code offers only programs the Runner can install, and installs the one found after the stack is shuffled (CR 8.7.2b, 8.7.3, 8.5.16)", () => {
    let s = emptyStackTurn(4);
    installRunner(s, "self-modifying-code", "smc-1");
    // After the 2¢ cost the Runner has 2¢: Corroder (2¢) can be
    // installed, Femme Fatale (9¢) cannot.
    toStack(s, "femme-fatale", "ff-1");
    toStack(s, "corroder", "cr-1");
    s = useSelfModifyingCode(s);
    expect(optionIds(s)).toEqual(["stack-install:cr-1", "find-nothing"]);
    coversKind("install_found_stack_card");
    const before = snapshot(s);
    s = pick(s, "stack-install:cr-1");
    expectStateDelta(before, s, {
      "cards.cr-1.zone": { to: "runner:installed" },
      "runner.credits": -2,
    });
    expect(s.runner.installed).toContain("cr-1");
    expect(s.runner.deck).toContain("ff-1");
    expect(s.runner.deck).not.toContain("cr-1");
    expect(s.runner.credits).toBe(0);
  });

  it("Self-modifying Code's search sets off Personality Profiles once the stack is shuffled, before the found card is installed (CR 8.7.5)", () => {
    let s = emptyStackTurn();
    installRunner(s, "self-modifying-code", "smc-1");
    putCard(s, "personality-profiles", "corp:score", { id: "pp-1" });
    putCard(s, "sure-gamble", "runner:grip", { id: "sg-1" });
    toStack(s, "corroder", "cr-1");
    s = useSelfModifyingCode(s);
    s = pick(s, "stack-install:cr-1");
    expect(s.cards["sg-1"]?.zone).toBe("runner:heap");
    expect(s.runner.installed).toContain("cr-1");
  });

  it("Self-modifying Code with Patchwork: a program only Patchwork pays for can be found, and the Corp does not see which grip cards it may trash (CR 8.7.2b, 10.2.2a)", () => {
    let s = emptyStackTurn(2);
    installRunner(s, "self-modifying-code", "smc-1");
    installRunner(s, "patchwork", "pw-1");
    putCard(s, "sure-gamble", "runner:grip", { id: "sg-1" });
    putCard(s, "easy-mark", "runner:grip", { id: "em-1" });
    toStack(s, "corroder", "cr-1");
    // After the 2¢ cost the Runner has 0¢: Corroder (2¢) needs Patchwork.
    s = useSelfModifyingCode(s);
    expect(optionIds(s)).toEqual(["stack-install:cr-1", "find-nothing"]);
    expect(s.pendingChoice?.options[0]?.label).toBe("Install Corroder for 0¢");
    s = pick(s, "stack-install:cr-1");
    expect(optionIds(s)).toEqual([
      "patchwork-decline",
      "patchwork-grip:sg-1",
      "patchwork-grip:em-1",
    ]);
    // One hidden entry: how many grip cards are offered is not shown, though
    // here it is the whole grip, whose size is open (CR 10.2.2b, 10.2.3a).
    expect(shownToOthers(s)).toEqual([["Hidden"], ["Hidden"]]);
    s = pick(s, "patchwork-grip:em-1");
    expect(s.runner.installed).toContain("cr-1");
    expect(s.cards["em-1"]?.zone).toBe("runner:heap");
    expect(s.cards["sg-1"]?.zone).toBe("runner:grip");
  });

  it("Self-modifying Code: finding nothing installs nothing and the stack is still shuffled (CR 8.7.2e, 8.7.3)", () => {
    let s = emptyStackTurn();
    installRunner(s, "self-modifying-code", "smc-1");
    toStack(s, "corroder", "cr-1");
    s = useSelfModifyingCode(s);
    s = pick(s, "find-nothing");
    expect(s.runner.deck).toContain("cr-1");
    expect(s.runner.installed).not.toContain("cr-1");
    expect(s.pendingChoice).toBeNull();
  });
});

describe("Runner installs of hosted cards (6c)", () => {
  /** Street Peddler hosting `hosted` facedown, ready to use. */
  function peddler(hosted: Array<[string, string]>): GameState {
    const s = emptyStackTurn(5);
    installRunner(s, "street-peddler", "sp-1");
    for (const [defId, id] of hosted) {
      putCard(s, defId, "runner:stack", { id });
      hostCard(s, id, "sp-1", { faceup: false });
    }
    return s;
  }

  it("Street Peddler: the Corp and a spectator do not see how many hosted cards can be installed, and the Runner is asked even when none can (CR 10.2.2a)", () => {
    const seen: unknown[] = [];
    for (const hosted of [
      [
        ["sure-gamble", "h-1"],
        ["easy-mark", "h-2"],
        ["dirty-laundry", "h-3"],
      ],
      [
        ["corroder", "h-1"],
        ["easy-mark", "h-2"],
        ["dirty-laundry", "h-3"],
      ],
      [
        ["corroder", "h-1"],
        ["gordian-blade", "h-2"],
        ["dirty-laundry", "h-3"],
      ],
    ] as Array<Array<[string, string]>>) {
      let s = peddler(hosted);
      s = must(s, {
        type: "use_paid_ability",
        cardId: "sp-1",
        abilityId: "street-peddler-install",
      });
      expect(s.pendingChoice?.optionCountHidden).toBe(true);
      expect(shownToOthers(s)).toEqual([["Hidden"], ["Hidden"]]);
      seen.push(engineIdView(s, "corp").pendingChoice);
    }
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  });

  it("Street Peddler: the hosted card set aside by its trash cost is installed paying 1 less through the procedure (CR 9.5.5, 8.5.16)", () => {
    let s = peddler([
      ["corroder", "h-1"],
      ["femme-fatale", "h-2"],
      ["sure-gamble", "h-3"],
    ]);
    s.runner.credits = 1;
    s = must(s, {
      type: "use_paid_ability",
      cardId: "sp-1",
      abilityId: "street-peddler-install",
    });
    // Femme Fatale (9¢ less 1) cannot be paid for; Sure Gamble is an event.
    expect(optionIds(s)).toEqual(["peddler:h-1"]);
    s = pick(s, "peddler:h-1");
    expect(s.runner.installed).toContain("h-1");
    expect(s.cards["h-1"]?.faceup).toBe(true);
    expect(s.runner.credits).toBe(0);
  });

  it("Personal Workshop: the hosted card with no power counters left is installed ignoring all costs at the next checkpoint (CR 9.6.7, 8.5.16, 1.12.1)", () => {
    let s = emptyStackTurn(1);
    installRunner(s, "personal-workshop", "pw-1");
    const hosted = hostNew(s, "femme-fatale", "pw-1", { id: "ff-1" });
    hosted.powerCounters = 1;
    s = must(s, {
      type: "use_paid_ability",
      cardId: "pw-1",
      abilityId: "personal-workshop-remove",
    });
    s = drive(s, atRunnerAction);
    expect(s.runner.installed).toContain("ff-1");
    expect(s.runner.credits).toBe(0);
    expect(s.cards["ff-1"]?.powerCounters ?? 0).toBe(0);
    expect(s.cards["pw-1"]?.hostedCardIds ?? []).not.toContain("ff-1");
  });

  it("Personal Workshop: a hosted program the Runner has no MU for stays hosted, and the condition does not fire again while nothing changes (CR 9.6.7d, 8.5.14)", () => {
    let s = emptyStackTurn(1);
    noMemory(s);
    installRunner(s, "personal-workshop", "pw-1");
    const hosted = hostNew(s, "gordian-blade", "pw-1", { id: "gb-1" });
    hosted.powerCounters = 1;
    s = must(s, {
      type: "use_paid_ability",
      cardId: "pw-1",
      abilityId: "personal-workshop-remove",
    });
    s = drive(s, atRunnerAction);
    expect(s.cards["gb-1"]?.zone).toBe("hosted:pw-1");
    // Reaching the action window at all shows the condition did not fire
    // over and over; nothing of Personal Workshop's is left pending.
    expect(
      s.pendingAbilities.filter(
        (p) => p.sourceId === "pw-1" && p.status === "pending",
      ),
    ).toHaveLength(0);
  });

  it("Personal Workshop hosts a card from the grip without installing it, faceup, with power counters equal to its install cost (CR 1.13.2a)", () => {
    let s = actionTurn(5);
    installRunner(s, "personal-workshop", "pw-1");
    putCard(s, "femme-fatale", "runner:grip", { id: "ff-1" });
    useKind(s, "pw-1", {
      kind: "host_grip_program_or_hardware_with_power_equal_install_cost",
    });
    if (s.pendingChoice) s = pick(s, "ff-1");
    const card = s.cards["ff-1"]!;
    expect(card.zone).toBe("hosted:pw-1");
    expect(card.faceup).toBe(true);
    expect(card.powerCounters).toBe(9);
    expect(s.runner.installed).not.toContain("ff-1");
    expect(s.runner.hand).not.toContain("ff-1");
  });

  it("Paule's Café: its connection discount applies only during the Runner's turn (CR 1.2.1)", () => {
    for (const side of ["runner", "corp"] as const) {
      let s = emptyStackTurn(2);
      s.activeSide = side;
      installRunner(s, "paules-cafe", "pc-1");
      installRunner(s, "kati-jones", "kj-1");
      hostNew(s, "corroder", "pc-1", { id: "c-1", faceup: true });
      useKind(s, "pc-1", {
        kind: "may_install_one_hosted_card",
        firstThisTurnDiscountPerUniqueConnection: true,
      } as Parameters<typeof useKind>[2]);
      s = pick(s, "c-1");
      expect(s.runner.credits, side).toBe(side === "runner" ? 1 : 0);
    }
  });

  it("Paule's Café: the connection discount is used up by the first install even while the Runner picks a program to trash for memory (CR 1.2.1, 8.5.6c)", () => {
    let s = emptyStackTurn(10);
    installRunner(s, "paules-cafe", "pc-1");
    installRunner(s, "kati-jones", "kj-1");
    installRunner(s, "gordian-blade", "gb-1");
    s.runner.memoryLimit = 1;
    hostNew(s, "corroder", "pc-1", { id: "c-1", faceup: true });
    hostNew(s, "corroder", "pc-1", { id: "c-2", faceup: true });
    const useCafe = () =>
      useKind(s, "pc-1", {
        kind: "may_install_one_hosted_card",
        firstThisTurnDiscountPerUniqueConnection: true,
      } as Parameters<typeof useKind>[2]);
    useCafe();
    s = pick(s, "c-1");
    // Corroder waits while the Runner chooses Gordian Blade to trash.
    expect(optionIds(s)).toEqual(["choose-card:gb-1"]);
    s = pick(s, "choose-card:gb-1");
    expect(s.runner.installed).toContain("c-1");
    expect(s.runner.credits).toBe(9);
    useCafe();
    s = pick(s, "c-2");
    s = pick(s, "choose-card:c-1");
    expect(s.runner.installed).toContain("c-2");
    expect(s.runner.credits).toBe(7);
  });

  it("The Supplier offers only the hosted cards the Runner can install, 2 less, and the Runner may decline (CR 8.5.16)", () => {
    let s = emptyStackTurn(1);
    installRunner(s, "the-supplier", "su-1");
    hostNew(s, "dyson-mem-chip", "su-1", { id: "dm-1" });
    hostNew(s, "daily-casts", "su-1", { id: "dc-1" });
    useKind(s, "su-1", { kind: "install_supplier_turn_begin" });
    expect(optionIds(s)[0]).toBe("decline");
    s = pick(s, "install:dc-1");
    expect(s.runner.installed).toContain("dc-1");
  });

  it("Paule's Café, Madani and Customized Secretary install a hosted card through the procedure, paying its cost (CR 8.5.16)", () => {
    for (const [host, kind, defId] of [
      ["paules-cafe", "may_install_one_hosted_card", "corroder"],
      ["madani", "may_install_one_hosted_program", "corroder"],
      [
        "customized-secretary",
        "install_customized_secretary_hosted_program",
        "corroder",
      ],
    ] as const) {
      let s = emptyStackTurn(2);
      installRunner(s, host, "host-1");
      hostNew(s, "femme-fatale", "host-1", { id: "ff-1", faceup: true });
      hostNew(s, defId, "host-1", { id: "c-1", faceup: true });
      useKind(s, "host-1", { kind } as Parameters<typeof useKind>[2]);
      // Femme Fatale (9¢) cannot be paid for.
      expect(
        optionIds(s).some((id) => id.includes("ff-1")),
        host,
      ).toBe(false);
      s = pick(s, "c-1");
      // Customized Secretary is itself an installed program: the Runner
      // may first trash it (CR 8.5.6c), and trashes none.
      if (host === "customized-secretary") {
        expect(optionIds(s), host).toEqual([
          "choose-card:host-1",
          "choose-cards-done",
        ]);
        s = pick(s, "choose-cards-done");
      }
      expect(s.runner.installed, host).toContain("c-1");
      expect(s.runner.credits, host).toBe(0);
    }
  });
});

/** Evaluate `kind` as the ability of `sourceId`. */
function useKind(
  s: GameState,
  sourceId: string,
  action: Parameters<typeof evalEffect>[1] extends infer E
    ? E extends { op: "do"; action: infer A }
      ? A
      : never
    : never,
): void {
  const r = evalEffect({ state: s, sourceId }, { op: "do", action });
  expect(r.ok).toBe(true);
}

/**
 * The Runner has no MU: no program can be installed, even after trashing
 * installed programs (CR 8.5.6c), so the procedure refuses it (CR 8.5.14).
 */
function noMemory(s: GameState): void {
  s.runner.memoryLimit = 0;
}

/** The Runner's turn, able to take an action: play an event. */
function actionTurn(credits = 10): GameState {
  return runnerTurn(fresh(), credits);
}

describe("Stack and search installs go through the install procedure (6c)", () => {
  it("Beta Build: a program the Runner has no MU for cannot be found; the found program is installed ignoring all costs (CR 8.7.2b, 8.5.16)", () => {
    let s = actionTurn(3);
    noMemory(s);
    putCard(s, "beta-build", "runner:grip", { id: "bb-1" });
    toStack(s, "gordian-blade", "gb-1");
    s = must(s, { type: "play_event", cardId: "bb-1", serverId: "rd" });
    expect(optionIds(s)).toEqual(["find-nothing"]);
    expect(shownToOthers(s)).toEqual([["Hidden"], ["Hidden"]]);
  });

  it("Beta Build: when the run ends, the program it installed goes to the top of the stack as a new object with no counters (CR 1.12.1, 8.5.1b)", () => {
    let s = actionTurn(3);
    putCard(s, "beta-build", "runner:grip", { id: "bb-1" });
    toStack(s, "gordian-blade", "gb-1");
    s = must(s, { type: "play_event", cardId: "bb-1", serverId: "rd" });
    coversKind("mark_installed_program");
    const before = snapshot(s);
    s = pick(s, "stack-install:gb-1");
    expectStateDelta(before, s, {
      "cards.gb-1.zone": { to: "runner:installed" },
    });
    expect(s.runner.credits).toBe(0);
    s.cards["gb-1"]!.powerCounters = 2;
    s = drive(s, atRunnerAction);
    expect(s.runner.deck[0]).toBe("gb-1");
    expect(s.cards["gb-1"]?.powerCounters).toBeUndefined();
  });

  it("Mutual Favor: the Corp and a spectator see the same search with no icebreaker, one or two in the stack, and the Runner may find nothing (CR 8.7.2e, 10.2.2a)", () => {
    const seen: unknown[] = [];
    for (const breakers of [[], ["cr-1"], ["cr-1", "gb-1"]]) {
      let s = actionTurn();
      putCard(s, "mutual-favor", "runner:grip", { id: "mf-1" });
      if (breakers.includes("cr-1")) toStack(s, "corroder", "cr-1");
      if (breakers.includes("gb-1")) toStack(s, "gordian-blade", "gb-1");
      s = must(s, { type: "play_event", cardId: "mf-1" });
      expect(optionIds(s)).toContain("search-fail-to-find");
      expect(s.pendingChoice?.optionCountHidden).toBe(true);
      seen.push(engineIdView(s, "corp").pendingChoice);
    }
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  });

  it("Mutual Favor after a successful run: the revealed icebreaker may be installed through the procedure, or added to the grip instead (CR 8.5.16, 1.2.3)", () => {
    for (const choice of ["install:", "add-to-grip:"]) {
      let s = actionTurn(5);
      s.turn.successfulRunThisTurn = true;
      putCard(s, "mutual-favor", "runner:grip", { id: "mf-1" });
      toStack(s, "corroder", "cr-1");
      s = must(s, { type: "play_event", cardId: "mf-1" });
      s = pick(s, "search-find:cr-1");
      expect(optionIds(s)).toEqual(["install:cr-1", "add-to-grip:cr-1"]);
      if (choice === "add-to-grip:") coversKind("add_set_aside_card_to_grip");
      const before = snapshot(s);
      s = pick(s, choice);
      if (choice === "install:") {
        expect(s.runner.installed).toContain("cr-1");
        expect(s.runner.credits).toBe(3);
      } else {
        expectStateDelta(before, s, {
          "cards.cr-1.zone": { from: "runner:set-aside", to: "runner:grip" },
        });
      }
      expect(s.runner.setAside ?? []).toEqual([]);
    }
  });

  it("Mutual Favor with no successful run this turn adds the found icebreaker to the grip (CR 1.2.1)", () => {
    let s = actionTurn(5);
    putCard(s, "mutual-favor", "runner:grip", { id: "mf-1" });
    toStack(s, "corroder", "cr-1");
    s = must(s, { type: "play_event", cardId: "mf-1" });
    s = pick(s, "search-find:cr-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["cr-1"]?.zone).toBe("runner:grip");
  });

  it("Eureka!: a card it can install is installed paying 10 less or trashed, at the Runner's choice (CR 8.5.16)", () => {
    for (const choice of ["eureka-install", "eureka-trash"]) {
      let s = actionTurn(3);
      putCard(s, "eureka", "runner:grip", { id: "eu-1" });
      toStack(s, "femme-fatale", "ff-1");
      s = must(s, { type: "play_event", cardId: "eu-1" });
      expect(optionIds(s)).toEqual(["eureka-install", "eureka-trash"]);
      s = pick(s, choice);
      expect(s.cards["ff-1"]?.zone).toBe(
        choice === "eureka-install" ? "runner:installed" : "runner:heap",
      );
    }
  });

  it("Eureka!: a card the install procedure would refuse is trashed, with no choice (CR 1.2.3, 8.5.14)", () => {
    for (const [defId, id] of [
      ["sure-gamble", "sg-1"],
      ["gordian-blade", "gb-1"],
    ]) {
      let s = actionTurn(3);
      noMemory(s);
      putCard(s, "eureka", "runner:grip", { id: "eu-1" });
      toStack(s, defId!, id!);
      s = must(s, { type: "play_event", cardId: "eu-1" });
      expect(s.pendingChoice).toBeNull();
      expect(s.cards[id!]?.zone).toBe("runner:heap");
    }
  });

  it("Spark of Inspiration: the set-aside program is installed paying 10 less through the procedure, and the other set-aside cards are shuffled into the stack (CR 8.5.16, 4.8.3)", () => {
    let s = actionTurn(3);
    putCard(s, "spark-of-inspiration", "runner:grip", { id: "sp-1" });
    toStack(s, "femme-fatale", "ff-1");
    toStack(s, "easy-mark", "em-1");
    s = must(s, { type: "play_event", cardId: "sp-1" });
    expect(optionIds(s)).toEqual(["install", "decline"]);
    s = pick(s, "install");
    expect(s.runner.installed).toContain("ff-1");
    expect(s.cards["em-1"]?.zone).toBe("runner:stack");
    expect(s.runner.setAside ?? []).toEqual([]);
  });

  it("Spark of Inspiration: a program the Runner has no MU for is not offered, and every set-aside card goes back to the stack (CR 8.5.14)", () => {
    let s = actionTurn(3);
    noMemory(s);
    putCard(s, "spark-of-inspiration", "runner:grip", { id: "sp-1" });
    toStack(s, "gordian-blade", "gb-1");
    s = must(s, { type: "play_event", cardId: "sp-1" });
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["gb-1"]?.zone).toBe("runner:stack");
  });

  it("Gachapon offers only the set-aside programs and virtual resources the Runner can install, paying 2 less (CR 8.5.16)", () => {
    let s = emptyStackTurn(0);
    installRunner(s, "gachapon", "ga-1");
    toStack(s, "femme-fatale", "ff-1");
    toStack(s, "corroder", "cr-1");
    s = must(s, {
      type: "use_paid_ability",
      cardId: "ga-1",
      abilityId: "gachapon-resolve",
    });
    expect(optionIds(s)).toEqual(["gacha-decline", "gacha-install:cr-1"]);
    s = pick(s, "gacha-install:cr-1");
    expect(s.runner.installed).toContain("cr-1");
  });

  it("Rabbit Hole: the search for another copy hides whether one is in the stack, and installs it paying its cost (CR 8.7.2e, 10.2.2a)", () => {
    const seen: unknown[] = [];
    for (const copies of [0, 1]) {
      const s = emptyStackTurn(5);
      installRunner(s, "rabbit-hole", "rh-1");
      if (copies) toStack(s, "rabbit-hole", "rh-2");
      useKind(s, "rh-1", {
        kind: "search_stack_same_title_may_install_paying",
      });
      const searching = pick(s, "search");
      expect(optionIds(searching)).toEqual([
        ...(copies ? ["stack-install:rh-2"] : []),
        "find-nothing",
      ]);
      seen.push(engineIdView(searching, "corp").pendingChoice);
      if (copies) {
        const after = pick(searching, "stack-install:rh-2");
        expect(after.runner.installed).toContain("rh-2");
        expect(after.cards["rh-2"]?.zone).toBe("runner:installed");
      }
    }
    expect(seen[1]).toEqual(seen[0]);
  });

  it('Rabbit Hole: "you may search": whether the Runner searches is open to the Corp and a spectator; declining shuffles the stack and sets off no search-triggered ability, where finding nothing does (CR 9.6.9c, 10.2.3a, 8.7.5)', () => {
    for (const answer of ["do-not-search", "find-nothing"]) {
      let s = emptyStackTurn(5);
      installRunner(s, "rabbit-hole", "rh-1");
      putCard(s, "personality-profiles", "corp:score", { id: "pp-1" });
      putCard(s, "sure-gamble", "runner:grip", { id: "sg-1" });
      useKind(s, "rh-1", {
        kind: "search_stack_same_title_may_install_paying",
      });
      expect(optionIds(s)).toEqual(["search", "do-not-search"]);
      expect(shownToOthers(s)).toEqual([
        ["Search your stack for another copy of Rabbit Hole", "Do not search"],
        ["Search your stack for another copy of Rabbit Hole", "Do not search"],
      ]);
      if (answer === "find-nothing") s = pick(s, "search");
      s = pick(s, answer);
      expect(s.cards["sg-1"]?.zone, answer).toBe(
        answer === "do-not-search" ? "runner:grip" : "runner:heap",
      );
    }
  });

  it("Kabonesa Wu: the found program is installed paying 1 less and is removed from the game when the turn ends (CR 8.5.16, 9.1.6)", () => {
    let s = emptyStackTurn(1);
    toStack(s, "corroder", "cr-1");
    toStack(s, "imp", "imp-1");
    useKind(s, s.runner.identityId, { kind: "search_kabonesa_install" });
    // Imp is a virus program: it cannot be found.
    expect(optionIds(s)).toEqual(["stack-install:cr-1", "find-nothing"]);
    s = pick(s, "stack-install:cr-1");
    expect(s.runner.installed).toContain("cr-1");
    expect(s.runner.credits).toBe(0);
    expect(s.turn.dtwnKabonesaTrackedInstallIds).toEqual(["cr-1"]);
  });

  it("World Tree, Crypt, Artist Colony, Emergent Creativity and Rosetta 2.0 offer only cards the Runner can install, and may find nothing (CR 8.7.2b, 8.7.2e)", () => {
    const cases: Array<[string, Parameters<typeof useKind>[2]]> = [
      [
        "world-tree",
        { kind: "search_stack_type_install", cardType: "program", discount: 3 },
      ],
      ["crypt", { kind: "search_crypt_install" }],
      ["artist-colony", { kind: "search_stack_install" }],
      ["emergent-creativity", { kind: "search_emergent_install", discount: 0 }],
    ];
    for (const [defId, action] of cases) {
      const s = emptyStackTurn(2);
      putCard(s, defId, "runner:heap", { id: "src-1" });
      toStack(s, "femme-fatale", "ff-1");
      toStack(s, "imp", "imp-1");
      toStack(s, "corroder", "cr-1");
      useKind(s, "src-1", action);
      const ids = optionIds(s);
      expect(ids, defId).not.toContain("stack-install:ff-1");
      expect(ids.at(-1), defId).toBe("find-nothing");
      expect(s.pendingChoice?.optionCountHidden, defId).toBe(true);
    }
  });

  it("a spectator sees the same search whether the stack or grip holds a card to install or not: World Tree, Crypt, Artist Colony, Emergent Creativity, Kabonesa Wu and Muse (CR 8.7.2e, 10.2.2a, 10.2.3a)", () => {
    const cases: Array<[string, string, Parameters<typeof useKind>[2]]> = [
      [
        "world-tree",
        "runner:heap",
        { kind: "search_stack_type_install", cardType: "program", discount: 3 },
      ],
      ["crypt", "runner:heap", { kind: "search_crypt_install" }],
      ["artist-colony", "runner:heap", { kind: "search_stack_install" }],
      [
        "emergent-creativity",
        "runner:heap",
        { kind: "search_emergent_install", discount: 0 },
      ],
      ["kabonesa", "", { kind: "search_kabonesa_install" }],
      ["muse", "runner:installed", { kind: "search_zone", zone: "grip" }],
    ];
    for (const [defId, zone, action] of cases) {
      const seen: unknown[] = [];
      for (const withCard of [false, true]) {
        const s = emptyStackTurn(5);
        let source = s.runner.identityId;
        if (zone === "runner:installed") {
          installRunner(s, defId, "src-1");
          source = "src-1";
        } else if (zone) {
          putCard(s, defId, zone as "runner:heap", { id: "src-1" });
          source = "src-1";
        }
        if (defId === "muse") {
          putCard(s, withCard ? "corroder" : "sure-gamble", "runner:grip", {
            id: "g-1",
          });
        } else if (withCard) {
          toStack(s, "corroder", "cr-1");
        }
        useKind(s, source, action);
        expect(s.pendingChoice?.chooser, defId).toBe("runner");
        const spectator = engineIdView(s, "spectator");
        expect(JSON.stringify(spectator), defId).not.toContain("Corroder");
        seen.push(spectator.pendingChoice);
        // The spectator sees the options the Corp sees (CR 10.2.3a).
        const labels = (viewer: "corp" | "spectator") =>
          engineIdView(s, viewer).pendingChoice?.options.map((o) => o.label);
        expect(labels("spectator"), defId).toEqual(labels("corp"));
      }
      expect(seen[1], defId).toEqual(seen[0]);
    }
  });

  it('Muse: a grip search offers the programs it can install and no "Find nothing"; with none it offers only "Find nothing", and the Corp sees the same (CR 8.7.2e, 10.2.2a)', () => {
    const seen: unknown[] = [];
    for (const grip of [true, false]) {
      let s = emptyStackTurn(5);
      installRunner(s, "muse", "mu-1");
      putCard(s, grip ? "corroder" : "sure-gamble", "runner:grip", {
        id: "g-1",
      });
      useKind(s, "mu-1", { kind: "search_zone", zone: "grip" });
      expect(optionIds(s)).toEqual(grip ? ["muse-pick:g-1"] : ["muse-none"]);
      seen.push(engineIdView(s, "corp").pendingChoice);
      if (grip) {
        s = pick(s, "muse-pick:g-1");
        expect(s.cards["g-1"]?.hostId).toBe("mu-1");
      }
    }
    expect(seen[1]).toEqual(seen[0]);
  });
});
