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
import {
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
  assertCardsPinnedTag("v1.148.5");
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
      "patchwork-grip:sg-1",
      "patchwork-grip:em-1",
    ]);
    expect(shownToOthers(s)).toEqual([
      ["Hidden", "Hidden"],
      ["Hidden", "Hidden"],
    ]);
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
});
