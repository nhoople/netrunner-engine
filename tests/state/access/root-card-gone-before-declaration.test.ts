/**
 * A card that enters the root of the breached server and leaves it before the
 * Runner can declare whether it becomes a candidate: they are not asked.
 *
 * - CR 10.3.1j: "If a server is being breached and 1 or more cards entered the
 *   root of that server since the previous checkpoint, for each such card, the
 *   Runner declares whether or not it becomes a candidate for access in this
 *   breach."
 * - CR 1.12.1: "When a card or counter moves from one zone to another, it
 *   becomes a new object." So the card that entered the root is gone.
 * - CR 7.4.5: "If a candidate leaves the breached server, it ceases to be a
 *   candidate."
 * - CR 7.4.6d: "If a card enters the Corp's discard pile during a breach of
 *   Archives, that card becomes a candidate."
 *
 * No printed cards are known to reach this, so the middle of it is built: a
 * breach reached by legal actions, then a choice with one option opened by
 * hand (`openAsChoice`), and an upgrade from HQ put in the breached root with
 * `moveCard` before a checkpoint (`occurCheckpoint`). The choice is still
 * open, so the declaration has to wait. Taking the option resolves an
 * instruction through `applyAction`: it moves the upgrade out of the root or,
 * in the controls, gains the Runner 1 credit and leaves the upgrade there.
 * No instruction of a card is behind that choice, so no checkpoint follows
 * its answer (CR 10.3.5): the controls ask only that the declaration comes
 * during the breach, not when.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  CR,
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  fx,
  legalActions,
  occurCheckpoint,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import { declareRootEntry } from "../../../src/legality/checkpoints.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { moveCard } from "../../../src/state/zones.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  corpInstall,
  newGame,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import {
  must,
  openAsChoice,
  optionIds,
  pick,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** X: in HQ as the breach begins, then in the breached root. */
const ENTERED = "experiential-data-1";
/** In the breached root throughout, so the breach has a candidate. */
const STAYS = "simone-diego-1";
/** In Archives as the breach of Archives begins. */
const IN_ARCHIVES = "hedge-fund-1";
const DECLARATION = [`root-access:yes:${ENTERED}`, `root-access:no:${ENTERED}`];

/** What taking the open choice's option does. */
const TO_ARCHIVES = fx.do({ kind: "trash_corp_card", cardId: ENTERED });
const TO_HQ = fx.do({
  kind: "return_installed_corp_to_hq",
  pick: "first",
  cardId: ENTERED,
});
const LEAVE_IT = fx.gainCredits("runner", 1);

/** The card ids `legalActions` offers the Runner to access now. */
function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

/** By legal actions, the start of a breach with Simone Diego in the root. */
function breach(of: "archives" | "remote"): { s: GameState; server: ServerId } {
  let s = newGame({ hq: ["experiential-data", "simone-diego"] });
  if (of === "archives") putCard(s, "hedge-fund", "corp:archives");
  s = corpInstall(s, STAYS, of === "archives" ? { root: "archives" } : "new");
  const server = serverOf(s, STAYS);
  s = startRun(s, server, "breach", null);
  expect(anyOrder(accessOffers(s))).toEqual(
    anyOrder(of === "archives" ? [STAYS, IN_ARCHIVES] : [STAYS]),
  );
  return { s, server };
}

/**
 * The upgrade enters the breached root while another choice is open, a
 * checkpoint passes, and then that choice is answered: `effect` resolves.
 */
function enterThenAnswer(
  of: "archives" | "remote",
  effect: Effect,
): { s: GameState; server: ServerId } {
  const { s, server } = breach(of);
  openAsChoice(s, s.corp.identityId, "other-choice", effect);
  expect(moveCard(s, ENTERED, `server:${server}:root`)).toBeTruthy();
  occurCheckpoint(
    s,
    "instruction",
    "A card entered the breached root",
    [CR.checkpointCardEnteringRoot],
    "test",
  );
  // The other choice is still the open one: the declaration waits.
  expect(optionIds(s)).toEqual(["other-choice"]);
  expect(s.servers[server]!.root).toContain(ENTERED);
  return { s: pick(s, "other-choice"), server };
}

/** Play the breach out; which cards were accessed, and each declaration asked. */
function playOut(s: GameState): { accessed: string[]; asked: string[] } {
  const accessed: string[] = [];
  const asked: string[] = [];
  for (let i = 0; i < 40 && s.run; i++) {
    const declare = optionIds(s).filter((id) => id.startsWith("root-access:"));
    if (declare.length > 0) {
      asked.push(...declare);
      s = pick(s, "root-access:yes:");
      continue;
    }
    if (s.pendingChoice) throw new Error(`open: ${optionIds(s).join(", ")}`);
    const legal = legalActions(s);
    const access = legal.find((a) => a.type === "access_card");
    if (access) accessed.push(access.cardId);
    const next =
      access ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    s = must(s, next);
  }
  expect(s.run).toBeNull();
  return { accessed, asked };
}

describe("an upgrade that entered the root of Archives and was trashed before the Runner could declare (CR 10.3.1j, 1.12.1, 7.4.6d)", () => {
  it("the Runner is not asked whether it becomes a candidate, then or later in the breach (CR 10.3.1j, 1.12.1)", () => {
    const { s } = enterThenAnswer("archives", TO_ARCHIVES);
    expect(s.cards[ENTERED]!.zone).toBe("corp:archives");
    expect(optionIds(s)).toEqual([]);
    expect(playOut(s).asked).toEqual([]);
  });

  it("it is a candidate in Archives: the Runner is offered it and may access it (CR 7.4.6d)", () => {
    const { s } = enterThenAnswer("archives", TO_ARCHIVES);
    expect(s.cards[ENTERED]!.zone).toBe("corp:archives");
    expect(anyOrder(accessOffers(s))).toEqual(
      anyOrder([STAYS, IN_ARCHIVES, ENTERED]),
    );
    const result = applyAction(s, { type: "access_card", cardId: ENTERED });
    expect(result.ok).toBe(true);
    expect(anyOrder(playOut(s).accessed)).toEqual(
      anyOrder([STAYS, IN_ARCHIVES, ENTERED]),
    );
  });

  it("control: when it stays in the root, the Runner is asked during the breach, and accesses it after a yes (CR 10.3.1j, 7.4.6a)", () => {
    const { s, server } = enterThenAnswer("archives", LEAVE_IT);
    expect(s.servers[server]!.root).toContain(ENTERED);
    const { accessed, asked } = playOut(s);
    expect(anyOrder(asked)).toEqual(anyOrder(DECLARATION));
    expect(anyOrder(accessed)).toEqual(anyOrder([STAYS, IN_ARCHIVES, ENTERED]));
  });
});

describe("an upgrade that entered the root of a breached remote server and left it before the Runner could declare (CR 10.3.1j, 1.12.1, 7.4.5)", () => {
  for (const [where, effect, zone] of [
    ["HQ", TO_HQ, "corp:hq"],
    ["Archives", TO_ARCHIVES, "corp:archives"],
  ] as const) {
    it(`moved to ${where}, the Runner is not asked whether it becomes a candidate, then or later in the breach (CR 10.3.1j, 1.12.1)`, () => {
      const { s } = enterThenAnswer("remote", effect);
      expect(s.cards[ENTERED]!.zone).toBe(zone);
      expect(optionIds(s)).toEqual([]);
      expect(playOut(s).asked).toEqual([]);
    });

    it(`moved to ${where}, it is not a candidate: the Runner is offered only the card still in the root, and an access of it is refused (CR 7.4.5)`, () => {
      const { s } = enterThenAnswer("remote", effect);
      expect(s.cards[ENTERED]!.zone).toBe(zone);
      expect(accessOffers(s)).toEqual([STAYS]);
      const result = applyAction(s, { type: "access_card", cardId: ENTERED });
      expect(result.ok).toBe(false);
      expect(playOut(s).accessed).toEqual([STAYS]);
    });
  }

  it("control: when it stays in the root, the Runner is asked during the breach, and accesses it after a yes (CR 10.3.1j, 7.4.6a)", () => {
    const { s, server } = enterThenAnswer("remote", LEAVE_IT);
    expect(s.servers[server]!.root).toContain(ENTERED);
    const { accessed, asked } = playOut(s);
    expect(anyOrder(asked)).toEqual(anyOrder(DECLARATION));
    expect(anyOrder(accessed)).toEqual(anyOrder([STAYS, ENTERED]));
  });
});

describe("two upgrades enter the breached root at once (CR 10.3.1j)", () => {
  /** The second of them, by the order they entered. */
  const SECOND = "manta-grid-1";

  /** The Runner is asked about the first; the second waits. */
  function bothEnter(): GameState {
    let s = newGame({
      hq: ["experiential-data", "simone-diego", "manta-grid"],
    });
    s = corpInstall(s, STAYS, "new");
    const server = serverOf(s, STAYS);
    s = startRun(s, server, "breach", null);
    for (const id of [ENTERED, SECOND]) {
      expect(moveCard(s, id, `server:${server}:root`)).toBeTruthy();
    }
    occurCheckpoint(
      s,
      "instruction",
      "Two cards entered the breached root",
      [CR.checkpointCardEnteringRoot],
      "test",
    );
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(DECLARATION));
    return s;
  }

  it("the Runner declares for each: a yes for both makes both candidates (CR 10.3.1j, 7.4.6a)", () => {
    const { accessed, asked } = playOut(bothEnter());
    expect(anyOrder(asked)).toEqual(
      anyOrder([
        ...DECLARATION,
        `root-access:yes:${SECOND}`,
        `root-access:no:${SECOND}`,
      ]),
    );
    expect(anyOrder(accessed)).toEqual(anyOrder([STAYS, ENTERED, SECOND]));
  });

  it("when the second leaves the root before the Runner has declared for the first, they are not asked about it (CR 1.12.1)", () => {
    const s = bothEnter();
    moveCard(s, SECOND, "corp:hq");
    const { accessed, asked } = playOut(s);
    expect(anyOrder(asked)).toEqual(anyOrder(DECLARATION));
    expect(anyOrder(accessed)).toEqual(anyOrder([STAYS, ENTERED]));
  });

  it("with the run over there is nothing left to declare for (CR 6.1.4a)", () => {
    const s = newGame();
    declareRootEntry(s, "yes", ENTERED);
    expect(s.run).toBeNull();
    expect(s.pendingChoice ?? null).toBeNull();
  });
});
