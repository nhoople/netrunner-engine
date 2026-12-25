/**
 * The Runner's link value (CR 10.7) in positions no other test plays: a link
 * source that leaves, is blanked or is turned facedown, an identity that
 * loses its abilities, and cards whose numbers follow link.
 *
 * - CR 10.7.1: "The Runner's link value is calculated by adding the base link
 *   on their identity card to the link ({link}) produced by their installed
 *   cards."
 * - CR 2.9.1: base link is a number near the top-left of the identity, apart
 *   from the text box with its abilities (CR 2.17.1).
 *
 * Every position is played with the game builder (tests/helpers/game.ts).
 * Written from the rules and the printed text alone.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { expectStateDelta } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import { ofKind } from "../../helpers/events.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  startRun,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Base link 1. */
const KATE = "kate-mac-mccaffrey-digital-tinker";
/** Base link 0. */
const GABRIEL = "gabriel-santiago-consummate-professional";
/** Base link 0. */
const APEX = "apex-invasive-predator";
/** An identity with no ability that applies here. */
const WEYLAND = "weyland-consortium-building-a-better-world";

const GLOBALSEC = "access-to-globalsec-1";
const GLOBALSEC_2 = "access-to-globalsec-2";
const FORGER = "forger-1";
const ZU = "zu-13-key-master-1";
const FOUR_PROGRAMS = ["corroder-1", "corroder-2", "corroder-3", "mimic-1"];

const removeTag: Action = {
  type: "use_paid_ability",
  cardId: FORGER,
  abilityId: "forger-remove-tag",
};

/** The Runner's link value as each player sees it, which must agree. */
function link(s: GameState): number {
  const runner = getPublicView(s, "runner").self.link;
  expect(getPublicView(s, "corp").opponent.link).toBe(runner);
  return runner;
}

/** The Runner's installed programs out of `ids`, in any order. */
const installedOf = (s: GameState, ids: readonly string[]) =>
  anyOrder(ids.filter((id) => s.runner.installed.includes(id)));

describe("link falls below 2 while a cloud breaker is in full memory (CR 10.7.1, 3.9.3c, 10.3.1e)", () => {
  /**
   * Kate (base link 1) has Forger, four 1-memory programs and ZU.13 Key
   * Master, which costs 0 memory at 2 link: 4 of 4 memory used. Access to
   * Globalsec too when `spare`. The Runner has 1 tag.
   */
  function fullMemory(spare: boolean): GameState {
    let s = toRunnerAction(
      newGame({
        runnerIdentity: KATE,
        grip: [
          "forger",
          "corroder",
          "corroder",
          "corroder",
          "mimic",
          "zu-13-key-master",
          "access-to-globalsec",
        ],
      }),
    );
    s.runner.credits = 30; // Enough to install them all; not the subject.
    s = runnerInstall(s, FORGER);
    for (const id of FOUR_PROGRAMS.slice(0, 3)) s = runnerInstall(s, id);
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "mimic-1");
    if (spare) s = runnerInstall(s, GLOBALSEC);
    s = runnerInstall(s, ZU);
    s.runner.tags = 1; // How the Runner was tagged is not the subject.
    expect(link(s)).toBe(spare ? 3 : 2);
    expect(installedOf(s, [...FOUR_PROGRAMS, ZU])).toEqual(
      anyOrder([...FOUR_PROGRAMS, ZU]),
    );
    return s;
  }

  it("trashing Forger to remove a tag drops link to 1, so the Runner must trash exactly one program of their choice, ZU.13 Key Master included (CR 3.9.3c, 10.3.1e, 9.5.7b)", () => {
    const { before, state: paid } = takeListed(fullMemory(false), removeTag);
    expectStateDelta(before, paid, {
      [`cards.${FORGER}.zone`]: { to: "runner:heap" },
    });
    expect(link(paid)).toBe(1);

    // 5 memory used of 4: each of the five programs, and no way to decline.
    const five = [...FOUR_PROGRAMS, ZU];
    const options = paid.pendingChoice?.options ?? [];
    expect(paid.pendingChoice?.chooser).toBe("runner");
    expect(options).toHaveLength(5);
    for (const program of five) {
      const option = options.filter((o) => o.id.includes(program));
      expect(option, program).toHaveLength(1);
      const { state, events } = takeListed(paid, {
        type: "choose_option",
        optionId: option[0]!.id,
      });
      expect(ofKind(events, "trash_card").map((e) => e.card)).toEqual([
        program,
      ]);
      const done = toRunnerAction(state);
      expect(done.cards[program]!.zone).toBe("runner:heap");
      expect(installedOf(done, five)).toEqual(
        anyOrder(five.filter((id) => id !== program)),
      );
    }
  });

  it.skip("the tag Forger was trashed to remove is still removed once the Runner has trashed a program to meet their memory limit (filed, area 15, CR 9.5.7b, 9.1.4, 10.3.4)", () => {
    const { state: paid } = takeListed(fullMemory(false), removeTag);
    const mimic = paid.pendingChoice!.options.find((o) =>
      o.id.includes("mimic-1"),
    )!;
    const s = act(paid, { type: "choose_option", optionId: mimic.id });
    expect(s.cards["mimic-1"]!.zone).toBe("runner:heap");
    expect(toRunnerAction(s).runner.tags).toBe(0);
  });

  it("control: with Access to Globalsec also installed link stays 2, so trashing Forger removes the tag and trashes no program (CR 10.7.1)", () => {
    const { before, state, events } = takeListed(fullMemory(true), removeTag);
    expectStateDelta(before, state, {
      "runner.tags": -1,
      [`cards.${FORGER}.zone`]: { to: "runner:heap" },
    });
    expect(link(state)).toBe(2);
    expect(ofKind(events, "trash_card").map((e) => e.card)).toEqual([FORGER]);
    expect(state.pendingChoice).toBeFalsy();
    expect(installedOf(state, [...FOUR_PROGRAMS, ZU])).toHaveLength(5);
  });
});

describe("the Runner's identity loses its abilities but keeps its base link (CR 10.7.1, 2.9.1, 2.17.1)", () => {
  /**
   * Hunter protects HQ and, when `blanked`, the Corp plays Cerebral Static
   * against Kate (base link 1). Returns the Runner's first action.
   */
  function againstKate(blanked: boolean): GameState {
    let s = newGame({
      runnerIdentity: KATE,
      hq: ["cerebral-static", "hunter"],
      grip: [
        "access-to-globalsec",
        "access-to-globalsec",
        "globalsec-security-clearance",
        "corroder",
      ],
    });
    s = corpInstall(s, "hunter-1", { ice: "hq" });
    if (blanked) s = play(s, "cerebral-static-1");
    s = toRunnerAction(s);
    s.runner.credits = 10; // Enough for the installs; not the subject.
    return s;
  }

  it("Cerebral Static takes away Kate's install discount but not her base link of 1 (CR 9.1.9a, 2.9.1)", () => {
    const s = againstKate(true);
    expect(link(s)).toBe(1);
    // Corroder's printed install cost is 2.
    expectStateDelta(s, runnerInstall(s, "corroder-1"), {
      "runner.credits": -2,
    });
    // Control: without Cerebral Static the first program costs 1 less.
    const printed = againstKate(false);
    expect(link(printed)).toBe(1);
    expectStateDelta(printed, runnerInstall(printed, "corroder-1"), {
      "runner.credits": -1,
    });
  });

  /** Each Access to Globalsec takes Kate's link up by 1. */
  const linkGrows = (blanked: boolean): void => {
    let s = againstKate(blanked);
    s = runnerInstall(s, GLOBALSEC);
    expect(link(s)).toBe(2);
    s = runnerInstall(s, GLOBALSEC_2);
    expect(link(s)).toBe(3);
  };

  it("control: without Cerebral Static, two Access to Globalsec take Kate's link to 2, then 3 (CR 10.7.1)", () => {
    linkGrows(false);
  });

  it.skip("while Cerebral Static is active, each Access to Globalsec installed adds 1 to the base link of 1: link is 2, then 3 (filed, area 15, CR 10.7.1)", () => {
    linkGrows(true);
  });

  /** Link 3 beats Hunter's trace of 3. */
  const hunterFails = (blanked: boolean): void => {
    let s = againstKate(blanked);
    s = runnerInstall(s, GLOBALSEC);
    s = runnerInstall(s, GLOBALSEC_2);
    expect(throughHunter(s).runner.tags).toBe(0);
  };

  it("control: without Cerebral Static, Hunter's trace of 3 fails against link 3 (CR 10.8.4)", () => {
    hunterFails(false);
  });

  it.skip("while Cerebral Static is active, Hunter's trace of 3 fails against base link 1 and two Access to Globalsec, so the Runner takes no tag (filed, area 15, CR 10.7.1, 10.8.4)", () => {
    hunterFails(true);
  });

  it("control: with one Access to Globalsec, link 2, Hunter's trace of 3 succeeds and gives 1 tag (CR 10.8.4)", () => {
    const s = runnerInstall(againstKate(false), GLOBALSEC);
    expect(throughHunter(s).runner.tags).toBe(1);
  });

  it.skip("while Cerebral Static is active, base link 1 and one Access to Globalsec are the 2 link Globalsec Security Clearance needs to be installed (filed, area 15, CR 10.7.1)", () => {
    const clearance: Action = {
      type: "basic_install",
      cardId: "globalsec-security-clearance-1",
      destination: { kind: "installed" },
    };
    const before = againstKate(true);
    // Control: at 1 link it cannot be installed.
    expect(legalActions(before)).not.toContainEqual(clearance);
    const s = toRunnerAction(runnerInstall(before, GLOBALSEC));
    // The Runner took no other action: 3 clicks are left.
    expect(legalActions(s)).toContainEqual(clearance);
  });

  /**
   * Run HQ into Hunter, break nothing and spend no credits on the trace;
   * returns where the Runner has passed Hunter.
   */
  function throughHunter(state: GameState): GameState {
    let s = startRun(state, "hq", "encounter_ice", 0, { rez: ["hunter-1"] });
    for (let i = 0; i < 20 && s.run?.phase === "encounter_ice"; i++) {
      s = takeListed(
        s,
        s.trace ? { type: "resolve_trace" } : { type: "pass_window" },
      ).state;
    }
    expect(s.run?.phase).toBe("movement");
    return s;
  }
});

describe("Underworld Contact and Dr. Lovegood as the Runner's turn begins at exactly 2 link (CR 9.2.8d, 9.6.5d, 9.6.10)", () => {
  const CONTACT = "underworld-contact-1";
  const LOVEGOOD = "dr-lovegood-1";

  /** Kate has Access to Globalsec (link 2); both abilities are pending. */
  function bothPending(): GameState {
    let s = toRunnerAction(
      newGame({
        runnerIdentity: KATE,
        grip: ["access-to-globalsec", "underworld-contact", "dr-lovegood"],
      }),
    );
    for (const id of [GLOBALSEC, CONTACT, LOVEGOOD]) s = runnerInstall(s, id);
    s = toTurnBeginChoice(s, "runner");
    expect(link(s)).toBe(2);
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.label))).toEqual(
      anyOrder(["Underworld Contact", "Dr. Lovegood"]),
    );
    return s;
  }

  /** Dr. Lovegood resolves first and `target` loses its abilities. */
  const lovegoodFirst = (s: GameState, target: string) =>
    toRunnerAction(takeOffer(takeOffer(s, "Dr. Lovegood"), `love:${target}`));

  it("control: Dr. Lovegood first, choosing himself: link is still 2 and Underworld Contact gives 1 credit (CR 9.6.5d)", () => {
    const s = bothPending();
    const after = lovegoodFirst(s, LOVEGOOD);
    expect(link(after)).toBe(2);
    expectStateDelta(s, after, { "runner.credits": 1 });
  });

  it.skip("Dr. Lovegood first, choosing Access to Globalsec: link is 1 for the rest of the turn, and 2 again once it ends (filed, area 10, CR 10.7.1, 9.1.9a)", () => {
    const after = lovegoodFirst(bothPending(), GLOBALSEC);
    expect(link(after)).toBe(1);
    expect(link(toCorpAction(after))).toBe(2);
  });

  it.skip("Dr. Lovegood first, choosing Access to Globalsec: Underworld Contact then sees 1 link and gives nothing (filed, area 10, CR 9.6.5d, 10.7.1)", () => {
    const s = bothPending();
    expect(lovegoodFirst(s, GLOBALSEC).runner.credits).toBe(s.runner.credits);
  });

  it.skip("Dr. Lovegood first, choosing Underworld Contact: its pending ability never resolves and gives nothing (filed, area 10, CR 9.6.10, 9.1.9a)", () => {
    const s = bothPending();
    expect(lovegoodFirst(s, CONTACT).runner.credits).toBe(s.runner.credits);
  });

  it("Underworld Contact first gives 1 credit, and blanking Access to Globalsec afterwards does not take it back (CR 9.2.8d, 9.6.5d)", () => {
    const s = bothPending();
    const paid = takeOffer(s, "Underworld Contact");
    expectStateDelta(s, paid, { "runner.credits": 1 });
    const after = toRunnerAction(takeOffer(paid, `love:${GLOBALSEC}`));
    expectStateDelta(s, after, { "runner.credits": 1 });
  });
});

describe("a link card turned facedown or faceup while it stays installed (CR 8.1.4a, 8.1.4d, 8.1.4e, 10.7.1)", () => {
  it.skip("Apocalypse turns Access to Globalsec facedown: it stays installed and gives no link, so Kate's link goes from 2 to 1 (filed, area 15, CR 8.1.4a, 8.1.4d)", () => {
    let s = toRunnerAction(
      newGame({
        runnerIdentity: KATE,
        grip: ["access-to-globalsec", "apocalypse"],
      }),
    );
    s = runnerInstall(s, GLOBALSEC);
    s = toRunnerAction(endTurn(s));
    for (const serverId of ["hq", "rd", "archives"] as const) {
      s = passRun(act(s, { type: "basic_run", serverId }));
    }
    expect(link(s)).toBe(2);
    s = play(s, "apocalypse-1");
    expect(s.runner.installed).toEqual([GLOBALSEC]);
    expect(s.cards[GLOBALSEC]!.faceup).toBe(false);
    expect(link(s)).toBe(1);
  });

  const DYSON = "dyson-mem-chip-1";
  const turnFaceup: Action = {
    type: "use_paid_ability",
    cardId: "assimilator-1",
    abilityId: "assimilator-faceup",
  };

  /**
   * Apex (base link 0) installs Assimilator and three programs, then Dyson
   * Mem Chip facedown as the next turn begins, then a fourth program: 4 of 4
   * memory used. Returns the Runner's action with 3 clicks left.
   */
  function facedownChip(): GameState {
    let s = newGame({
      runnerIdentity: APEX,
      grip: [
        "assimilator",
        "dyson-mem-chip",
        "corroder",
        "corroder",
        "corroder",
        "mimic",
        "gordian-blade",
      ],
    });
    s = declineOffer(toTurnBeginChoice(s, "runner"));
    s.runner.credits = 30; // Enough for the installs; not the subject.
    s = runnerInstall(s, "assimilator-1");
    for (const id of FOUR_PROGRAMS.slice(0, 3)) s = runnerInstall(s, id);
    s = takeOffer(toTurnBeginChoice(s, "runner"));
    s = takeOffer(s, `apex-fd:${DYSON}`);
    s = toRunnerAction(runnerInstall(s, "mimic-1"));
    expect(s.runner.installed).toContain(DYSON);
    expect(s.cards[DYSON]!.faceup).toBe(false);
    expect(s.runner.clicks).toBe(3);
    return s;
  }

  /** Assimilator turns Dyson Mem Chip, the one facedown card, faceup. */
  function assimilate(state: GameState): GameState {
    const s = toRunnerAction(
      takeOffer(act(state, turnFaceup), `faceup:${DYSON}`),
    );
    expect(s.runner.installed).toContain(DYSON);
    expect(s.cards[DYSON]!.faceup).toBe(true);
    return s;
  }

  it.skip("Dyson Mem Chip gives Apex no link while facedown, and 1 link once Assimilator turns it faceup (filed, area 15, CR 8.1.4a, 8.1.4e)", () => {
    const s = facedownChip();
    expect(link(s)).toBe(0);
    expect(link(assimilate(s))).toBe(1);
  });

  it("control: Dyson Mem Chip installed faceup gives Apex 1 link (CR 10.7.1)", () => {
    let s = newGame({ runnerIdentity: APEX, grip: ["dyson-mem-chip"] });
    s = toRunnerAction(declineOffer(toTurnBeginChoice(s, "runner")));
    expect(link(s)).toBe(0);
    expect(link(runnerInstall(s, DYSON))).toBe(1);
  });

  it("Dyson Mem Chip gives no memory while facedown, and 1 once Assimilator turns it faceup, so a fifth program fits only then (CR 8.1.4a, 8.1.4e, 8.5.6c)", () => {
    const five = [...FOUR_PROGRAMS, "gordian-blade-1"];
    const s = facedownChip();
    // Facedown: 4 of 4 memory used, so the Runner must trash a program first.
    const asked = runnerInstall(s, "gordian-blade-1");
    expect(asked.pendingChoice?.options).toHaveLength(4);
    expect(installedOf(asked, five)).toEqual(anyOrder(FOUR_PROGRAMS));
    // Faceup: 4 of 5, so it installs and nothing is trashed.
    const fits = runnerInstall(assimilate(s), "gordian-blade-1");
    expect(fits.pendingChoice).toBeFalsy();
    expect(installedOf(fits, five)).toEqual(anyOrder(five));
  });
});

describe("scoring Net Quarantine while The Archivist is installed (CR 1.8.3c, 10.8.3, 10.8.4)", () => {
  /**
   * Gabriel Santiago (base link 0) installs The Archivist (link 1), and the
   * Corp scores `agenda` with no trace made that turn. Returns where The
   * Archivist's trace of 1 is open.
   */
  function scoreInto(
    agenda: "net-quarantine" | "ar-enhanced-security",
  ): GameState {
    let s = newGame({
      corpIdentity: WEYLAND,
      runnerIdentity: GABRIEL,
      hq: [agenda],
      grip: ["the-archivist"],
    });
    s = runnerInstall(toRunnerAction(s), "the-archivist-1");
    s = installAndScore(toCorpAction(s), `${agenda}-1`);
    expect(s.corp.scoreArea).toEqual([`${agenda}-1`]);
    expect(link(s)).toBe(1);
    expect(s.trace).toBeTruthy();
    return s;
  }

  /** The Corp spends nothing, the Runner spends `spent`, the trace resolves. */
  function resolve(state: GameState, spent: number): GameState {
    let s = takeListed(state, { type: "boost_trace", credits: 0 }).state;
    s = takeListed(s, { type: "spend_link", amount: spent }).state;
    if (s.trace) s = takeListed(s, { type: "resolve_trace" }).state;
    expect(s.trace).toBeFalsy();
    return s;
  }

  const result = (before: GameState, after: GameState) => ({
    badPublicity: after.corp.badPublicity ?? 0,
    corpGained: after.corp.credits - before.corp.credits,
    runnerSpent: before.runner.credits - after.runner.credits,
  });

  it("Net Quarantine is active for The Archivist's trace, so link counts as 0 and with nothing spent the trace of 1 succeeds: no bad publicity (CR 1.8.3c, 10.8.4)", () => {
    const s = scoreInto("net-quarantine");
    expect(result(s, resolve(s, 0))).toEqual({
      badPublicity: 0,
      corpGained: 0,
      runnerSpent: 0,
    });
  });

  it("the Runner spends 1 to tie the trace: the Corp takes 1 bad publicity and gains nothing for a single credit (CR 10.8.3, 10.8.4)", () => {
    const s = scoreInto("net-quarantine");
    expect(result(s, resolve(s, 1))).toEqual({
      badPublicity: 1,
      corpGained: 0,
      runnerSpent: 1,
    });
  });

  it("the Runner spends 2: the Corp takes 1 bad publicity and gains 1 credit from Net Quarantine (CR 10.8.3, 10.8.4)", () => {
    const s = scoreInto("net-quarantine");
    expect(result(s, resolve(s, 2))).toEqual({
      badPublicity: 1,
      corpGained: 1,
      runnerSpent: 2,
    });
  });

  it("control: after AR-Enhanced Security is scored, link 1 ties the trace of 1 with nothing spent: 1 bad publicity (CR 10.8.4)", () => {
    const s = scoreInto("ar-enhanced-security");
    expect(result(s, resolve(s, 0))).toEqual({
      badPublicity: 1,
      corpGained: 0,
      runnerSpent: 0,
    });
  });
});

describe("DJ Fenris hosting an identity with base link (CR 10.7.1, 2.17.1)", () => {
  it("hosting Reina Roja (base link 1) gives Gabriel Santiago her text, not her base link: link stays 0, and is 1 with Access to Globalsec (CR 10.7.1)", () => {
    const REINA = "reina-roja-freedom-fighter-1";
    const game = newGame({
      runnerIdentity: GABRIEL,
      grip: ["dj-fenris", "access-to-globalsec"],
    });
    // Brought along with the deck, in the pile outside the game (CR 1.5.4a).
    putCard(
      game,
      "reina-roja-freedom-fighter",
      "runner:outside-game-identities",
    );
    let s = toRunnerAction(game);
    expect(link(s)).toBe(0);
    s = runnerInstall(s, "dj-fenris-1");
    expect(s.cards[REINA]!.hostId).toBe("dj-fenris-1");
    expect(link(s)).toBe(0);
    s = runnerInstall(s, GLOBALSEC);
    expect(link(s)).toBe(1);
  });
});

describe("Net Police's recurring credits when link changes after it is rezzed (CR 1.10.5a, 1.10.5d, 5.6.1c)", () => {
  const NET_POLICE = "net-police-1";
  /** The credits on Net Police. */
  const onNetPolice = (s: GameState) => s.cards[NET_POLICE]!.recurringCredits;

  it("link rises from 1 to 2: Net Police keeps its 1 credit until the Corp's next turn, then refills to 2 (CR 1.10.5a, 5.6.1c)", () => {
    let s = newGame({
      runnerIdentity: KATE,
      hq: ["net-police"],
      grip: ["access-to-globalsec"],
    });
    s = rez(corpInstall(s, NET_POLICE, "new"), NET_POLICE);
    expect(onNetPolice(s)).toBe(1);
    s = runnerInstall(toRunnerAction(s), GLOBALSEC);
    expect(link(s)).toBe(2);
    expect(onNetPolice(s)).toBe(1);
    s = toCorpAction(s);
    expect(onNetPolice(s)).toBe(2);
  });

  /**
   * Kate has Access to Globalsec and Forger (link 3) as Net Police is rezzed
   * with 3 credits, then trashes Forger to remove a tag (link 2).
   */
  function linkFalls(): GameState {
    let s = newGame({
      runnerIdentity: KATE,
      hq: ["net-police"],
      grip: ["access-to-globalsec", "forger"],
    });
    s = toRunnerAction(corpInstall(s, NET_POLICE, "new"));
    s = runnerInstall(s, GLOBALSEC);
    s = runnerInstall(s, FORGER);
    s.runner.tags = 1; // How the Runner was tagged is not the subject.
    s = rez(s, NET_POLICE);
    expect(link(s)).toBe(3);
    expect(onNetPolice(s)).toBe(3);
    s = act(s, removeTag);
    expect(link(s)).toBe(2);
    return s;
  }

  it("link falls from 3 to 2: the 3 credits already on Net Police stay there (CR 1.10.5a)", () => {
    expect(onNetPolice(linkFalls())).toBe(3);
  });

  it.skip("link falls from 3 to 2: the next refill adds and removes nothing, since 3 credits are not fewer than 2 (filed, area 15, CR 1.10.5a, 1.10.5d)", () => {
    expect(onNetPolice(toCorpAction(linkFalls()))).toBe(3);
  });
});

describe("installing a cloud breaker into full memory (CR 8.5.6c, 10.7.1)", () => {
  /** Kate (base link 1) has four 1-memory programs: 4 of 4 memory used. */
  function fourPrograms(): GameState {
    let s = toRunnerAction(
      newGame({
        runnerIdentity: KATE,
        grip: [
          "corroder",
          "corroder",
          "corroder",
          "mimic",
          "zu-13-key-master",
          "access-to-globalsec",
        ],
      }),
    );
    s.runner.credits = 30; // Enough to install them all; not the subject.
    for (const id of FOUR_PROGRAMS) s = runnerInstall(s, id);
    s = toRunnerAction(endTurn(s));
    expect(link(s)).toBe(1);
    return s;
  }

  it("at 1 link ZU.13 Key Master costs 1 memory, so the Runner must trash an installed program before it is installed (CR 8.5.6c)", () => {
    const asked = runnerInstall(fourPrograms(), ZU);
    // Each option trashes one of the four, and none goes on without a trash.
    const options = asked.pendingChoice?.options.map((o) => o.id) ?? [];
    expect(options).toHaveLength(4);
    for (const id of FOUR_PROGRAMS) {
      expect(options.filter((o) => o.includes(id))).toHaveLength(1);
    }
    expect(asked.runner.installed).not.toContain(ZU);
    expect(applyAction(asked, { type: "pass_window" }).ok).toBe(false);

    let s = takeOffer(asked, "cost-card:mimic-1");
    // One trash is enough: the Runner stops there if asked for more.
    if (s.pendingChoice) s = declineOrStop(s);
    expect(s.cards["mimic-1"]!.zone).toBe("runner:heap");
    expect(installedOf(s, [...FOUR_PROGRAMS, ZU])).toEqual(
      anyOrder([...FOUR_PROGRAMS.slice(0, 3), ZU]),
    );
  });

  it("control: at 2 link ZU.13 Key Master costs 0 memory, so it is installed with nothing trashed (CR 10.7.1)", () => {
    let s = runnerInstall(fourPrograms(), GLOBALSEC);
    expect(link(s)).toBe(2);
    s = runnerInstall(s, ZU);
    expect(s.pendingChoice).toBeFalsy();
    expect(installedOf(s, [...FOUR_PROGRAMS, ZU])).toHaveLength(5);
  });

  /** Stop choosing programs to trash. */
  const declineOrStop = (s: GameState) =>
    act(s, { type: "choose_option", optionId: "cost-card-done" });
});
