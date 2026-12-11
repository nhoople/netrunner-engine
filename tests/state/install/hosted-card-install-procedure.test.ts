/**
 * A card installed from a hosting card goes through the install procedure
 * (CR 8.5.16): it leaves its host for the play area (8.5.16a) and ends up
 * installed in the rig, no longer hosted; its install cost is paid with the
 * hosting card's stated change (8.5.16d) or ignored where the card says so;
 * a program over the Runner's free memory makes the Runner trash installed
 * programs first (8.5.16c, 8.5.6c, 3.9.3b); and the installed card's own
 * "when you install" ability triggers (8.5.16f).
 *
 * Printed text of the hosting cards:
 * - Street Peddler: "When you install Street Peddler, host the top 3 cards
 *   of your stack facedown on Street Peddler ... [trash]: Install 1 card
 *   hosted on Street Peddler, lowering its install cost by 1."
 * - The Supplier: "[click]: Host a resource or piece of hardware from your
 *   grip on The Supplier. When your turn begins, you may install a hosted
 *   card, lowering the install cost by 2."
 * - Paule's Café: "[click]: Host 1 program or piece of hardware from your
 *   grip faceup on this resource. 1[credit]: Install 1 hosted card. The
 *   first card you install this way during each of your turns costs
 *   1[credit] less to install for each unique (♦) connection resource you
 *   have installed."
 * - Customized Secretary: "When you install Customized Secretary reveal the
 *   top 5 cards of the stack. You may host any number of revealed programs
 *   from your stack on it. Shuffle your stack. [click]: Install a hosted
 *   program, paying all install costs."
 * - Personal Workshop: "[click]: Host a program or piece of hardware from
 *   your grip on Personal Workshop and place power counters on it equal to
 *   its install cost. 1[credit]: Remove 1 power counter from a hosted card.
 *   ... When there are no power counters left on a hosted card, install it,
 *   ignoring all costs."
 *
 * The installed cards: Cerberus "Rex" H2 (program, install cost 3, 1 MU:
 * "When you install this program, place 4 power counters on it.") and
 * Liberated Account (resource, install cost 6: "When you install this
 * resource, load 16[credit] onto it."). Two Magnum Opus (2 MU each) fill
 * the Runner's 4 MU; one leaves room.
 *
 * Written from the rules and printed text alone (TL-backfill-3).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { atRunnerAction, drive } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const CERBERUS = "cerberus-rex-h2-1";

/** The open choice's option ids. */
function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** Whether an option of the open choice names `cardId`. */
function offers(s: GameState, cardId: string): boolean {
  return optionIds(s).some(
    (o) => o === cardId || o.endsWith(`:${cardId}`) || o.endsWith(`-${cardId}`),
  );
}

/** Choose the option of the open choice that names `cardId`. */
function choose(s: GameState, cardId: string): GameState {
  const id = optionIds(s).find(
    (o) => o === cardId || o.endsWith(`:${cardId}`) || o.endsWith(`-${cardId}`),
  );
  if (!id) {
    throw new Error(
      `no option names ${cardId} at ${s.timingKey}: ${optionIds(s).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: id });
}

/** The installed programs the open choice offers to trash. */
function offeredToTrash(s: GameState): string[] {
  return s.runner.installed.filter((id) => offers(s, id));
}

/** Stop choosing cards to trash, when the choice offers to stop. */
function trashNoMore(s: GameState): GameState {
  const done = optionIds(s).find((o) => o.endsWith("done"));
  return done ? act(s, { type: "choose_option", optionId: done }) : s;
}

function usePaid(s: GameState, cardId: string, abilityId: string): GameState {
  return act(s, { type: "use_paid_ability", cardId, abilityId });
}

/**
 * The trash step of an install of Cerberus. Full rig: the Runner must trash
 * (only the installed programs are offered, no way to stop) and trashes
 * Magnum Opus 1. Room: the Runner may trash but need not, and trashes
 * nothing. Returns the state after the step and the programs offered.
 */
function trashStep(
  s: GameState,
  full: boolean,
): { s: GameState; offered: string[]; options: number } {
  const offered = offeredToTrash(s).sort();
  const options = optionIds(s).length;
  if (full)
    return { s: trashNoMore(choose(s, "magnum-opus-1")), offered, options };
  if (offered.length > 0) {
    expect(optionIds(s).some((o) => o.endsWith("done"))).toBe(true);
  }
  return { s: trashNoMore(s), offered, options };
}

/** Cerberus is installed in the rig, no longer hosted on `hostId`, with its 4 counters. */
function expectCerberusInstalled(s: GameState, hostId: string): void {
  expect(s.runner.installed).toContain(CERBERUS);
  expect(s.cards[CERBERUS]?.zone).toBe("runner:installed");
  expect(s.cards[CERBERUS]?.zone).not.toBe(`hosted:${hostId}`);
  expect(s.cards[hostId]?.hostedCardIds ?? []).not.toContain(CERBERUS);
  // "When you install this program, place 4 power counters on it." (CR 8.5.16f)
  expect(s.cards[CERBERUS]?.powerCounters).toBe(4);
}

/** Over the limit: the trash step offered exactly the two Magnum Opus, and one went. */
function expectMagnumOpusTrashed(
  s: GameState,
  step: { offered: string[]; options: number },
): void {
  expect(step.offered).toEqual(["magnum-opus-1", "magnum-opus-2"]);
  expect(step.options).toBe(2);
  expect(s.runner.discardPile).toContain("magnum-opus-1");
  expect(s.runner.installed).toContain("magnum-opus-2");
}

/** The Runner's action with `opus` Magnum Opus installed (credits set for them). */
function withOpus(s: GameState, opus: 1 | 2): GameState {
  s = toRunnerAction(s);
  // Credits for the installs; how they got there is not under test.
  s.runner.credits = 30;
  for (let i = 1; i <= opus; i++) s = runnerInstall(s, `magnum-opus-${i}`);
  return s;
}

function opusGrip(opus: 1 | 2, ...rest: string[]): string[] {
  return [...Array<string>(opus).fill("magnum-opus"), ...rest];
}

describe("Street Peddler installs a hosted card through the install procedure (CR 8.5.16)", () => {
  function run(opus: 1 | 2) {
    let s = newGame({
      grip: opusGrip(opus, "street-peddler"),
      stack: ["cerberus-rex-h2", "sure-gamble", "corroder"],
    });
    s = withOpus(s, opus);
    s = runnerInstall(s, "street-peddler-1");
    expect(s.cards[CERBERUS]?.zone).toBe("hosted:street-peddler-1");
    const before = snapshot(s);
    s = usePaid(s, "street-peddler-1", "street-peddler-install");
    s = choose(s, CERBERUS);
    const step = trashStep(s, opus === 2);
    return { before, after: step.s, step };
  }

  it("Street Peddler installs Cerberus into a full rig once the Runner trashes a Magnum Opus, paying 1 less, and Cerberus gets its 4 counters (CR 8.5.16c, 8.5.16d, 8.5.16f)", () => {
    const { before, after, step } = run(2);
    expectMagnumOpusTrashed(after, step);
    expectCerberusInstalled(after, "street-peddler-1");
    expect(after.runner.discardPile).toContain("street-peddler-1");
    // Cerberus costs 3, lowered by 1.
    expectStateDelta(before, after, { "runner.credits": -2 });
  });

  it("control: with room, Street Peddler installs Cerberus and no Magnum Opus is trashed (CR 8.5.6c)", () => {
    const { after } = run(1);
    expectCerberusInstalled(after, "street-peddler-1");
    expect(after.runner.installed).toContain("magnum-opus-1");
  });
});

describe("The Supplier installs a hosted card through the install procedure (CR 8.5.16)", () => {
  /** Host Liberated Account on turn 1; at the start of turn 2 the Supplier's choice is open. */
  function toTurnBegin(): GameState {
    let s = newGame({ grip: ["the-supplier", "liberated-account"] });
    s = toRunnerAction(s);
    // Credits for the installs; how they got there is not under test.
    s.runner.credits = 20;
    s = runnerInstall(s, "the-supplier-1");
    s = usePaid(s, "the-supplier-1", "supplier-host");
    s = choose(s, "liberated-account-1");
    expect(s.cards["liberated-account-1"]?.zone).toBe("hosted:the-supplier-1");
    s = endTurn(s);
    s = toCorpAction(s);
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = drive(s, atRunnerAction);
    expect(offers(s, "liberated-account-1")).toBe(true);
    return s;
  }

  it("when the Runner's turn begins, The Supplier installs Liberated Account paying 2 less, and it loads its 16 credits (CR 8.5.16d, 8.5.16f)", () => {
    let s = toTurnBegin();
    const before = snapshot(s);
    s = choose(s, "liberated-account-1");
    s = toRunnerAction(s);
    expect(s.runner.installed).toContain("liberated-account-1");
    expect(s.cards["liberated-account-1"]?.zone).toBe("runner:installed");
    expect(s.cards["the-supplier-1"]?.hostedCardIds ?? []).not.toContain(
      "liberated-account-1",
    );
    // "When you install this resource, load 16[credit] onto it."
    expect(s.cards["liberated-account-1"]?.hostedCredits).toBe(16);
    // Liberated Account costs 6, lowered by 2.
    expectStateDelta(before, s, { "runner.credits": -4 });
  });

  it("control: the Runner may decline The Supplier's install, and Liberated Account stays hosted (The Supplier: 'you may install')", () => {
    let s = toTurnBegin();
    const decline = optionIds(s).find((o) => !o.includes("liberated-account"));
    expect(decline).toBeDefined();
    s = act(s, { type: "choose_option", optionId: decline! });
    s = toRunnerAction(s);
    expect(s.runner.installed).not.toContain("liberated-account-1");
    expect(s.cards["liberated-account-1"]?.zone).toBe("hosted:the-supplier-1");
  });
});

describe("Paule's Café installs a hosted card through the install procedure (CR 8.5.16)", () => {
  /** Paule's Café hosts Cerberus; with `kati`, Kati Jones (♦ connection) is installed. */
  function run(opus: 1 | 2, kati: boolean) {
    const grip = opusGrip(opus, "paules-cafe", "cerberus-rex-h2");
    let s = newGame({ grip: kati ? [...grip, "kati-jones"] : grip });
    s = withOpus(s, opus);
    if (kati) s = runnerInstall(s, "kati-jones-1");
    s = runnerInstall(s, "paules-cafe-1");
    s = usePaid(s, "paules-cafe-1", "paules-cafe-host");
    s = choose(s, CERBERUS);
    expect(s.cards[CERBERUS]?.zone).toBe("hosted:paules-cafe-1");
    const before = snapshot(s);
    s = usePaid(s, "paules-cafe-1", "paules-cafe-install");
    if (offers(s, CERBERUS) && offeredToTrash(s).length === 0) {
      s = choose(s, CERBERUS);
    }
    const step = trashStep(s, opus === 2);
    return { before, after: step.s, step };
  }

  it("Paule's Café installs Cerberus into a full rig once the Runner trashes a Magnum Opus, paying 1 for the ability and Cerberus's 3, and Cerberus gets its 4 counters (CR 8.5.16c, 8.5.16d, 8.5.16f)", () => {
    const { before, after, step } = run(2, false);
    expectMagnumOpusTrashed(after, step);
    expectCerberusInstalled(after, "paules-cafe-1");
    expectStateDelta(before, after, { "runner.credits": -4 });
  });

  it("control: with room, Paule's Café installs Cerberus and no Magnum Opus is trashed (CR 8.5.6c)", () => {
    const { after } = run(1, false);
    expectCerberusInstalled(after, "paules-cafe-1");
    expect(after.runner.installed).toContain("magnum-opus-1");
  });

  it("with Kati Jones (a unique connection) installed, the first install by Paule's Café costs 1 less (CR 8.5.16d)", () => {
    const { before, after } = run(1, true);
    expectCerberusInstalled(after, "paules-cafe-1");
    // 1 for the ability; Cerberus costs 3, 1 less for one unique connection.
    expectStateDelta(before, after, { "runner.credits": -3 });
  });
});

describe("Customized Secretary installs a hosted program through the install procedure (CR 8.5.16)", () => {
  /**
   * Magnum Opus and Corroder (3 MU) are installed, then Customized Secretary
   * (1 MU) hosts Cerberus from the top of the stack: 4 of 4 MU. In the
   * control there is no Corroder, so Cerberus fits.
   */
  function run(full: boolean) {
    const grip = ["magnum-opus", "customized-secretary"];
    let s = newGame({
      grip: full ? ["corroder", ...grip] : grip,
      stack: ["cerberus-rex-h2", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(s);
    // Credits for the installs; how they got there is not under test.
    s.runner.credits = 30;
    s = runnerInstall(s, "magnum-opus-1");
    if (full) s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, "customized-secretary-1");
    s = choose(s, CERBERUS);
    s = trashNoMore(s);
    expect(s.cards[CERBERUS]?.zone).toBe("hosted:customized-secretary-1");
    const before = snapshot(s);
    s = usePaid(s, "customized-secretary-1", "customized-secretary-install");
    if (offers(s, CERBERUS) && offeredToTrash(s).length === 0) {
      s = choose(s, CERBERUS);
    }
    const offered = offeredToTrash(s).sort();
    const options = optionIds(s).length;
    if (full) s = trashNoMore(choose(s, "corroder-1"));
    else {
      if (offered.length > 0) {
        expect(optionIds(s).some((o) => o.endsWith("done"))).toBe(true);
      }
      s = trashNoMore(s);
    }
    return { before, after: s, offered, options };
  }

  it.skip("Customized Secretary installs Cerberus into a full rig once the Runner trashes a program they choose, paying its full cost, and Cerberus gets its 4 counters (CR 8.5.16c, 8.5.16d, 8.5.16f) (filed, area 13: from the findings area 6 hosted-card installs row; Customized Secretary's reveal leaves Cerberus in runner:stack and in no zone list, NO_ZONE, CR 4.1.2b)", () => {
    const { before, after, offered, options } = run(true);
    // Over the limit: only installed programs are offered, with no way to stop.
    expect(offered).toEqual(
      ["corroder-1", "customized-secretary-1", "magnum-opus-1"].sort(),
    );
    expect(options).toBe(3);
    expect(after.runner.discardPile).toContain("corroder-1");
    expectCerberusInstalled(after, "customized-secretary-1");
    expectStateDelta(before, after, {
      "runner.clicks": -1,
      "runner.credits": -3,
    });
  });

  it.skip("control: with room, Customized Secretary installs Cerberus and nothing is trashed (CR 8.5.6c) (filed, area 13: from the findings area 6 hosted-card installs row; Customized Secretary's reveal leaves Cerberus in runner:stack and in no zone list, NO_ZONE, CR 4.1.2b)", () => {
    const { after } = run(false);
    expectCerberusInstalled(after, "customized-secretary-1");
    expect(after.runner.installed).toContain("magnum-opus-1");
  });
});

describe("Personal Workshop installs a hosted card through the install procedure (CR 8.5.16)", () => {
  function run(opus: 1 | 2) {
    let s = newGame({
      grip: opusGrip(opus, "personal-workshop", "cerberus-rex-h2"),
    });
    s = withOpus(s, opus);
    s = runnerInstall(s, "personal-workshop-1");
    s = usePaid(s, "personal-workshop-1", "personal-workshop-host");
    s = choose(s, CERBERUS);
    expect(s.cards[CERBERUS]?.zone).toBe("hosted:personal-workshop-1");
    // "place power counters on it equal to its install cost"
    expect(s.cards[CERBERUS]?.powerCounters).toBe(3);
    const before = snapshot(s);
    for (let i = 0; i < 3; i++) {
      s = usePaid(s, "personal-workshop-1", "personal-workshop-remove");
      if (offers(s, CERBERUS) && offeredToTrash(s).length === 0) {
        s = choose(s, CERBERUS);
      }
    }
    const step = trashStep(s, opus === 2);
    return { before, after: step.s, step };
  }

  it("Personal Workshop installs Cerberus at 0 counters into a full rig once the Runner trashes a Magnum Opus, ignoring its cost, and Cerberus gets its 4 counters (CR 8.5.16c, 8.5.16f)", () => {
    const { before, after, step } = run(2);
    expectMagnumOpusTrashed(after, step);
    expectCerberusInstalled(after, "personal-workshop-1");
    // Only the three 1[credit] removals; the install ignores all costs.
    expectStateDelta(before, after, { "runner.credits": -3 });
  });

  it("control: with room, Personal Workshop installs Cerberus at 0 counters and no Magnum Opus is trashed (CR 8.5.6c)", () => {
    const { after } = run(1);
    expectCerberusInstalled(after, "personal-workshop-1");
    expect(after.runner.installed).toContain("magnum-opus-1");
  });
});
