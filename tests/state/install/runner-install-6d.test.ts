/**
 * The Runner install procedure's last pieces (slice 6d of the CR audit's
 * area 6): a trash at step 8.5.16c whose interrupt must resolve first, the
 * optional trash of programs and Patchwork on installs by abilities, what
 * Bazaar's question shows the Corp, Bribery's X, Personal Workshop's
 * static condition, and the order of the successful-run abilities and
 * breach replacements.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  evalEffect,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { moveCard } from "../../../src/state/zones.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import { engineIdView } from "../../helpers/seatView.js";
import { hostCard, putCard } from "../../helpers/setup.js";
import { installRunnerCard } from "../../../src/state/install/installRunner.js";
import {
  fresh,
  installRunner,
  must,
  optionIds,
  pick,
  runnerTurn,
  toHand,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The grip emptied into the heap, so a test fills it. */
function emptyGrip(s: GameState): void {
  for (const id of [...s.runner.hand]) moveCard(s, id, "runner:heap");
}

/** The legal action types, in order. */
function legalTypes(s: GameState): string[] {
  return legalActions(s).map((a) => a.type);
}

describe("a trash at step 8.5.16c with an interrupt (6d)", () => {
  it("Harbinger trashed to make room: the install waits for Harbinger's interrupt, which must resolve before the Runner passes, then finishes (CR 8.5.16c, 9.2.9f)", () => {
    let s = runnerTurn(fresh(), 5);
    s.runner.memoryLimit = 1;
    installRunner(s, "harbinger", "hb-1");
    toHand(s, "runner", "corroder", "co-1");
    const offer = legalActions(s).find(
      (a) => a.type === "basic_install" && a.trashFirst,
    );
    expect(offer).toBeDefined();
    s = must(s, offer!);
    s = pick(s, "cost-card:hb-1");
    // Corroder waits at step 8.5.16c; Harbinger's interrupt is mandatory,
    // so the Runner cannot let the trash go ahead first (CR 9.2.9f).
    expect(s.pausedRunnerInstall?.cardId).toBe("co-1");
    expect(s.cards["co-1"]?.zone).not.toBe("runner:installed");
    expect(legalTypes(s)).toEqual(["trigger_pending_trash_interrupt"]);
    const refused = legalActions(s).some(
      (a) => a.type === "accept_installed_trash",
    );
    expect(refused).toBe(false);
    s = must(s, legalActions(s)[0]!);
    // Harbinger is installed facedown instead of trashed, and Corroder
    // finishes installing, paying its cost once (CR 8.5.16d–f).
    expect(s.pausedRunnerInstall ?? null).toBeNull();
    expect(s.cards["hb-1"]?.zone).toBe("runner:installed");
    expect(s.cards["hb-1"]?.faceup).toBe(false);
    expect(s.cards["co-1"]?.zone).toBe("runner:installed");
    expect(s.runner.credits).toBe(3);
    expect(s.runner.clicks).toBe(3);
  });

  it("Mimic trashed to make room while Sacrificial Construct could prevent it: the Runner lets it go, and the waiting install of Corroder finishes (CR 8.5.6c, 8.5.16c, 9.2.9f)", () => {
    let s = runnerTurn(fresh(), 5);
    s.runner.memoryLimit = 1;
    installRunner(s, "mimic", "mi-1");
    installRunner(s, "sacrificial-construct", "sc-1");
    toHand(s, "runner", "corroder", "co-1");
    s = must(
      s,
      legalActions(s).find((a) => a.type === "basic_install")!,
    );
    s = pick(s, "cost-card:mi-1");
    expect(s.pausedRunnerInstall?.cardId).toBe("co-1");
    expect(legalTypes(s).sort()).toEqual([
      "accept_installed_trash",
      "use_paid_ability",
    ]);
    s = must(s, { type: "accept_installed_trash" });
    expect(s.pausedRunnerInstall ?? null).toBeNull();
    expect(s.cards["mi-1"]?.zone).toBe("runner:heap");
    expect(s.cards["sc-1"]?.zone).toBe("runner:installed");
    expect(s.cards["co-1"]?.zone).toBe("runner:installed");
    // Corroder costs 2 credits, paid once, and the install 1 click.
    expect(s.runner.credits).toBe(3);
    expect(s.runner.clicks).toBe(3);
  });
});

/** The Runner's turn with Savoir-faire installed and Corroder in the grip. */
function savoirFaire(credits: number): GameState {
  const s = runnerTurn(fresh(), credits);
  installRunner(s, "savoir-faire", "sf-1");
  toHand(s, "runner", "corroder", "co-1");
  s.timingKey = "runner.actionPaw";
  return must(s, {
    type: "use_paid_ability",
    cardId: "sf-1",
    abilityId: "savoir-faire-install",
  });
}

describe("installs by abilities: the optional trash and Patchwork (6d)", () => {
  it("installing a program by an ability, the Runner may first trash installed programs even when it fits, or trash none (CR 8.5.6c)", () => {
    for (const trashOne of [false, true]) {
      let s = savoirFaire(5);
      s = pick(s, "savoir-faire:co-1");
      expect(optionIds(s)).toEqual(["choose-card:sf-1", "choose-cards-done"]);
      if (trashOne) s = pick(s, "choose-card:sf-1");
      if (optionIds(s).includes("choose-cards-done"))
        s = pick(s, "choose-cards-done");
      expect(s.cards["co-1"]?.zone).toBe("runner:installed");
      expect(s.cards["sf-1"]?.zone).toBe(
        trashOne ? "runner:heap" : "runner:installed",
      );
    }
  });

  it("Patchwork may be used on an install by an ability when the Runner could pay without it, or declined (CR 8.5.16d, 9.6.9)", () => {
    for (const use of [false, true]) {
      let s = runnerTurn(fresh(), 5);
      installRunner(s, "patchwork", "pw-1");
      installRunner(s, "savoir-faire", "sf-1");
      toHand(s, "runner", "corroder", "co-1");
      toHand(s, "runner", "sure-gamble", "sg-1");
      s.timingKey = "runner.actionPaw";
      s = must(s, {
        type: "use_paid_ability",
        cardId: "sf-1",
        abilityId: "savoir-faire-install",
      });
      s = pick(s, "savoir-faire:co-1");
      s = pick(s, "choose-cards-done");
      expect(optionIds(s)).toEqual([
        "patchwork-decline",
        "patchwork-grip:sg-1",
      ]);
      // The Corp does not see which grip cards Patchwork may trash
      // (CR 10.2.2a).
      expect(engineIdView(s, "corp").pendingChoice?.options).not.toContainEqual(
        expect.objectContaining({ id: "patchwork-grip:sg-1" }),
      );
      s = pick(s, use ? "patchwork-grip:sg-1" : "patchwork-decline");
      expect(s.cards["co-1"]?.zone).toBe("runner:installed");
      expect(s.cards["sg-1"]?.zone).toBe(use ? "runner:heap" : "runner:grip");
      // Savoir-faire costs 2¢; Corroder 2¢, or 0¢ with Patchwork.
      expect(s.runner.credits).toBe(use ? 3 : 1);
    }
  });

  it("Patchwork needed to pay may still be declined: the install is then refused and the program stays in the grip (CR 9.6.9, 1.16.4b, 8.5.14)", () => {
    let s = runnerTurn(fresh(), 2);
    installRunner(s, "patchwork", "pw-1");
    installRunner(s, "savoir-faire", "sf-1");
    toHand(s, "runner", "corroder", "co-1");
    toHand(s, "runner", "sure-gamble", "sg-1");
    s.timingKey = "runner.actionPaw";
    s = must(s, {
      type: "use_paid_ability",
      cardId: "sf-1",
      abilityId: "savoir-faire-install",
    });
    s = pick(s, "savoir-faire:co-1");
    s = pick(s, "choose-cards-done");
    // Savoir-faire's 2¢ leaves 0¢: Corroder (2¢) needs Patchwork.
    expect(optionIds(s)).toEqual(["patchwork-decline", "patchwork-grip:sg-1"]);
    s = pick(s, "patchwork-decline");
    expect(s.cards["co-1"]?.zone).toBe("runner:grip");
    expect(s.cards["sg-1"]?.zone).toBe("runner:grip");
    expect(s.runner.installed).not.toContain("co-1");
  });

  it("a basic install of a program that fits may trash a program first and use Patchwork, both offered (CR 8.5.6c, 8.5.16d)", () => {
    const s = runnerTurn(fresh(), 5);
    installRunner(s, "patchwork", "pw-1");
    installRunner(s, "gordian-blade", "gb-1");
    toHand(s, "runner", "corroder", "co-1");
    toHand(s, "runner", "sure-gamble", "sg-1");
    const offers = legalActions(s).filter(
      (a) => a.type === "basic_install" && a.cardId === "co-1",
    );
    expect(offers).toContainEqual(
      expect.objectContaining({
        trashFirst: true,
        trashGripForDiscountCardId: "sg-1",
      }),
    );
  });
});

describe("Frantic Coding (6d)", () => {
  /** Frantic Coding in the grip, Gordian Blade, Femme Fatale and Sure Gamble on top of the stack. */
  function franticCoding(memory: number): GameState {
    const s = runnerTurn(fresh(), 3);
    s.runner.memoryLimit = memory;
    toHand(s, "runner", "frantic-coding", "fc-1");
    for (const [defId, id] of [
      ["sure-gamble", "sg-1"],
      ["femme-fatale", "ff-1"],
      ["gordian-blade", "gb-1"],
    ] as const) {
      putCard(s, defId, "runner:stack", { id, index: 0 });
    }
    s.runner.credits = 6;
    return must(s, { type: "play_event", cardId: "fc-1" });
  }

  it("offers only a program the install procedure allows: one the Runner can pay for, 5 less, and has room for (CR 8.5.16, 8.5.11, 1.16.4b)", () => {
    // 6¢ less Frantic Coding's 3: Femme Fatale costs 9 − 5 = 4.
    expect(optionIds(franticCoding(4))).toEqual([
      "frantic-install:gb-1",
      "frantic-decline",
    ]);
    expect(optionIds(franticCoding(0))).toEqual(["frantic-decline"]);
    // Only the Runner looked: the Corp and a spectator see the same question
    // whether or not a program can be installed (CR 10.2.2a).
    for (const viewer of ["corp", "spectator"] as const) {
      expect(
        engineIdView(franticCoding(0), viewer).pendingChoice,
        viewer,
      ).toEqual(engineIdView(franticCoding(4), viewer).pendingChoice);
    }
  });

  it("installs the program through the install procedure, then trashes the rest (CR 8.5.16)", () => {
    let s = franticCoding(4);
    s = pick(s, "frantic-install:gb-1");
    expect(s.cards["gb-1"]?.zone).toBe("runner:installed");
    expect(s.runner.installed).toContain("gb-1");
    expect(s.cards["ff-1"]?.zone).toBe("runner:heap");
    expect(s.cards["sg-1"]?.zone).toBe("runner:heap");
    expect(s.runner.credits).toBe(3);
  });
});

describe("Bazaar and a host an ability names (6d)", () => {
  /** Bazaar installed; Akamatsu Mem Chip and `other` in the grip; the chip is installed. */
  function bazaar(other: string): GameState {
    let s = runnerTurn(fresh(), 10);
    installRunner(s, "bazaar", "bz-1");
    emptyGrip(s);
    toHand(s, "runner", "akamatsu-mem-chip", "am-1");
    toHand(s, "runner", other, "g-2");
    s = must(s, {
      type: "basic_install",
      cardId: "am-1",
      destination: { kind: "installed" },
    });
    return s;
  }

  it("Bazaar asks whether the grip holds a copy or not, and the Corp and a spectator see the same question either way (CR 10.2.2a, 10.2.2b)", () => {
    const withCopy = bazaar("akamatsu-mem-chip");
    const without = bazaar("sure-gamble");
    expect(optionIds(withCopy)).toEqual(["decl:bazaar:g-2", "decl:decline"]);
    expect(optionIds(without)).toEqual(["decl:decline"]);
    for (const viewer of ["corp", "spectator"] as const) {
      expect(engineIdView(without, viewer).pendingChoice, viewer).toEqual(
        engineIdView(withCopy, viewer).pendingChoice,
      );
    }
  });

  it("Bazaar's copy of an icebreaker mod is one option per icebreaker, and the Corp and a spectator see the same question as with no copy (CR 8.5.16b, 10.2.2a)", () => {
    function mod(other: string): GameState {
      let s = runnerTurn(fresh(), 10);
      installRunner(s, "bazaar", "bz-1");
      installRunner(s, "corroder", "co-1");
      installRunner(s, "gordian-blade", "gb-1");
      emptyGrip(s);
      toHand(s, "runner", "dedicated-processor", "dp-1");
      toHand(s, "runner", other, "g-2");
      s = must(s, {
        type: "basic_install",
        cardId: "dp-1",
        destination: { kind: "host_card", hostId: "co-1" },
      });
      return s;
    }
    const withCopy = mod("dedicated-processor");
    const without = mod("sure-gamble");
    expect(optionIds(withCopy)).toEqual([
      "decl:bazaar:g-2:co-1",
      "decl:bazaar:g-2:gb-1",
      "decl:decline",
    ]);
    expect(optionIds(without)).toEqual(["decl:decline"]);
    for (const viewer of ["corp", "spectator"] as const) {
      expect(engineIdView(without, viewer).pendingChoice, viewer).toEqual(
        engineIdView(withCopy, viewer).pendingChoice,
      );
    }
  });

  it("Bazaar offers only a copy the install procedure allows: one the Runner can pay for (CR 1.16.4b, 8.5.14)", () => {
    let s = runnerTurn(fresh(), 1);
    installRunner(s, "bazaar", "bz-1");
    emptyGrip(s);
    toHand(s, "runner", "akamatsu-mem-chip", "am-1");
    toHand(s, "runner", "akamatsu-mem-chip", "am-2");
    s = must(s, {
      type: "basic_install",
      cardId: "am-1",
      destination: { kind: "installed" },
    });
    // 1¢ paid the first chip; the second cannot be paid for.
    expect(optionIds(s)).toEqual(["decl:decline"]);
  });

  it("an install onto a host the ability names keeps the host's limit: Dhegdheer hosts one program (CR 1.13.6a, 8.5.14)", () => {
    const s = runnerTurn(fresh(), 10);
    installRunner(s, "dhegdheer", "dh-1");
    hostCard(s, "corroder", "dh-1", { id: "co-1", installed: true });
    toHand(s, "runner", "gordian-blade", "gb-1");
    const r = evalEffect(
      { state: s, sourceId: "dh-1" },
      {
        op: "do",
        action: {
          kind: "install_runner_card",
          cardId: "gb-1",
          from: "grip",
          hostId: "dh-1",
        },
      },
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.cards["gb-1"]?.zone).toBe("runner:grip");
    expect(s.cards["dh-1"]?.hostedCardIds).toEqual(["co-1"]);
  });
});

describe("what the Corp and a spectator see (6d)", () => {
  it("the interrupt window on Harbinger's trash is open to every seat (CR 9.2.9, 10.2.3a)", () => {
    let s = runnerTurn(fresh(), 5);
    s.runner.memoryLimit = 1;
    installRunner(s, "harbinger", "hb-1");
    toHand(s, "runner", "corroder", "co-1");
    s = must(
      s,
      legalActions(s).find((a) => a.type === "basic_install" && a.trashFirst)!,
    );
    s = pick(s, "cost-card:hb-1");
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      expect(engineIdView(s, viewer).pendingTrashPrevent, viewer).toEqual({
        cardId: "hb-1",
        pendingInterruptIds: ["hb-1"],
        trashExpected: true,
        withCardIds: [],
      });
    }
  });

  it("trashing a facedown installed card opens no interrupt window, whatever it is: it has no type or abilities, and the window would tell the Corp what it is (CR 8.1.4a, 10.2.2b)", () => {
    for (const defId of ["corroder", "sure-gamble", "harbinger"]) {
      let s = runnerTurn(fresh(), 5);
      installRunner(s, "sacrificial-construct", "sac-1");
      // Installed facedown as Apex installs, which any Runner card can be
      // (CR 8.1.4).
      toHand(s, "runner", defId, "fd-1");
      const installed = installRunnerCard(
        s,
        "fd-1",
        { kind: "installed" },
        { facedown: true },
      );
      if (!installed.ok) throw new Error(installed.error);
      s = installed.state;
      expect(s.cards["fd-1"]!.faceup, defId).toBe(false);
      trashCard(s, "fd-1", { by: "corp" });
      expect(s.pendingTrashPrevent ?? null, defId).toBeNull();
      expect(s.cards["fd-1"]?.zone, defId).toBe("runner:heap");
    }
  });

  it("Personal Workshop's host question does not tell the Corp how many programs and hardware the grip holds (CR 10.2.2a, 10.2.2b)", () => {
    const asked = (cards: string[]) => {
      let s = runnerTurn(fresh(), 5);
      installRunner(s, "personal-workshop", "pw-1");
      emptyGrip(s);
      cards.forEach((defId, i) => toHand(s, "runner", defId, `g-${i}`));
      s = must(s, {
        type: "use_paid_ability",
        cardId: "pw-1",
        abilityId: "personal-workshop-host",
      });
      return s;
    };
    const one = asked(["corroder", "sure-gamble"]);
    const two = asked(["corroder", "gordian-blade"]);
    expect(optionIds(one)).toEqual(["pw-host:g-0"]);
    expect(optionIds(two)).toEqual(["pw-host:g-0", "pw-host:g-1"]);
    for (const viewer of ["corp", "spectator"] as const) {
      expect(engineIdView(one, viewer).pendingChoice, viewer).toEqual(
        engineIdView(two, viewer).pendingChoice,
      );
    }
  });
});
