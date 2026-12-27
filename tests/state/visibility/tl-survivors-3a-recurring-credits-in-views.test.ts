/**
 * How many credits an active installed card holds is open to both players
 * (written from the rules and the printed text alone).
 *
 * - CR 1.9.5a: credit counters "can also be placed on cards".
 * - CR 1.10.5a: "N{recurring}" means "When this card becomes active, place N
 *   credits on it", so recurring credits are credits on the card.
 * - CR 10.2.3a: open information is "available to both players", and includes
 *   "any other information continuously available to both players".
 * - Simone Diego: "2[recurring-credit] You can spend hosted credits to take
 *   the basic action to advance cards in the root of or protecting this
 *   server."
 * - The Root: "3[recurring-credit] Use these credits to advance, install, and
 *   rez cards."
 * - Sahasrara: "2[recurring-credit] Use these credits to install programs".
 * - Marilyn Campaign, the control, holds credits that are not recurring: "When
 *   you rez this asset, load 8[credit] onto it." and "When your turn begins,
 *   take 2[credit] from this asset."
 *
 * - CR 4.5.2: "The agendas in a score area are open information."
 * - Whizzard: "3[recurring-credit] Use these credits to trash cards."
 * - Net Celebrity, a current: "1[recurring-credit] Use this credit during a
 *   run."
 * - SSL Endorsement: "When this agenda is scored or stolen, place 9[credit]
 *   on it."
 * - Worlds Plaza hosts an asset it installs and rezzes; Mumba Temple:
 *   "2[recurring-credit] Use these credits to rez cards."
 *
 * No rule names a field, so a test accepts any number with "credit" in its
 * name that a view gives for the card: see `shownCredits`.
 *
 * Set directly: the credit pools, and the Corp's clicks on turn 1 while the
 * board is installed. How the players got them is not what is tested. The pool
 * is 0 when a hosted credit is spent, so nothing else can have paid.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  advance,
  corpInstall,
  installAndScore,
  newGame,
  play,
  rez,
  runToAccess,
  runnerInstall,
  serverOf,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const VIEWERS: readonly Viewer[] = ["corp", "runner", "spectator"];

/**
 * The credit numbers `viewer`'s view gives for the card `id`: every number
 * whose name has "credit" in it on an entry for the card, wherever the view
 * keeps that entry. An entry is an object whose `id` or `cardId` is the card,
 * or what a table keyed by card id holds for it.
 */
function shownCredits(s: GameState, viewer: Viewer, id: string): number[] {
  const shown: number[] = [];
  const read = (name: string, value: unknown) => {
    if (/credit/i.test(name) && typeof value === "number") shown.push(value);
  };
  const visit = (node: unknown, name: string): void => {
    if (typeof node !== "object" || node === null) return;
    const entry = node as Record<string, unknown>;
    if (entry["id"] === id || entry["cardId"] === id) {
      for (const [key, value] of Object.entries(entry)) read(key, value);
    }
    for (const [key, value] of Object.entries(entry)) {
      if (key === id) {
        read(name, value);
        if (typeof value === "object" && value !== null) {
          for (const [k, v] of Object.entries(value)) read(k, v);
        }
      }
      visit(value, Array.isArray(node) ? name : key);
    }
  };
  visit(engineIdView(s, viewer), "");
  return shown;
}

/** `viewer` is shown `full` credits on `id` in `before`, and `left` in `after`. */
function expectShown(
  viewer: Viewer,
  id: string,
  [before, full]: readonly [GameState, number],
  [after, left]: readonly [GameState, number],
): void {
  expect(
    shownCredits(before, viewer, id),
    `${viewer}'s view of ${id} holding ${full}`,
  ).toContain(full);
  expect(
    shownCredits(after, viewer, id),
    `${viewer}'s view of ${id} holding ${left}`,
  ).toContain(left);
}

/** Turn 1 of the Corp, with credits and clicks enough to install the board. */
function setUp(cards: Deal): GameState {
  const s = newGame(cards);
  s.corp.credits = 40;
  s.corp.clicks = 8;
  return s;
}

/** The Corp's next turn, its first action. */
const nextCorpTurn = (s: GameState) => toCorpAction(toRunnerAction(s));

describe("the number of credits on an active installed card is open to every viewer", () => {
  /** `card` rezzed in a remote that Ice Wall protects; the ice is advanced once. */
  function advancedFrom(card: string, full: number): [GameState, GameState] {
    const id = `${card}-1`;
    let s = setUp({ hq: [card, "ice-wall"] });
    s = corpInstall(s, id, "new");
    s = corpInstall(s, "ice-wall-1", { ice: serverOf(s, id) });
    s = nextCorpTurn(rez(s, id));
    s.corp.credits = 0;
    expect(s.cards[id]!.rezzed).toBe(true);
    expect(s.cards[id]!.recurringCredits).toBe(full);

    const after = advance(structuredClone(s), "ice-wall-1");
    expect(after.cards["ice-wall-1"]!.advancementCounters).toBe(1);
    expect(after.corp.credits).toBe(0);
    expect(after.cards[id]!.recurringCredits).toBe(full - 1);
    return [s, after];
  }

  it.each(VIEWERS)(
    "Simone Diego: the %s view shows 2 recurring credits, and 1 after an advance spent one (CR 1.9.5a, 1.10.5a, 10.2.3a)",
    (viewer) => {
      const [full, spent] = advancedFrom("simone-diego", 2);
      expectShown(viewer, "simone-diego-1", [full, 2], [spent, 1]);
    },
  );

  it.each(VIEWERS)(
    "The Root: the %s view shows 3 recurring credits, and 2 after an advance spent one (CR 1.9.5a, 1.10.5a, 10.2.3a)",
    (viewer) => {
      const [full, spent] = advancedFrom("the-root", 3);
      expectShown(viewer, "the-root-1", [full, 3], [spent, 2]);
    },
  );

  it.each(VIEWERS)(
    "Sahasrara, a Runner card: the %s view shows 2 recurring credits, and 1 after installing Datasucker spent one (CR 1.9.5a, 1.10.5a, 10.2.3a)",
    (viewer) => {
      const id = "sahasrara-1";
      let s = toRunnerAction(newGame({ grip: ["sahasrara", "datasucker"] }));
      s = toRunnerAction(runnerInstall(s, id));
      s.runner.credits = 0;
      expect(s.cards[id]!.recurringCredits).toBe(2);

      const after = runnerInstall(structuredClone(s), "datasucker-1");
      expect(after.runner.installed).toEqual([id, "datasucker-1"]);
      expect(after.runner.credits).toBe(0);
      expect(after.cards[id]!.recurringCredits).toBe(1);
      expectShown(viewer, id, [s, 2], [after, 1]);
    },
  );

  it.each(VIEWERS)(
    "control, credits that are not recurring: the %s view shows 8 on Marilyn Campaign as she is rezzed, and 6 once the Corp's next turn began (CR 1.9.5a, 10.2.3a)",
    (viewer) => {
      const id = "marilyn-campaign-1";
      let s = setUp({ hq: ["marilyn-campaign"] });
      s = rez(corpInstall(s, id, "new"), id);
      expectShown(viewer, id, [s, 8], [nextCorpTurn(s), 6]);
    },
  );
});

describe("the number of credits on a card outside the servers and the rig is open to every viewer", () => {
  it.each(VIEWERS)(
    "Whizzard, the Runner's identity: the %s view shows 3 recurring credits, then 2 (CR 1.9.5a, 1.10.5c, 10.2.3a)",
    (viewer) => {
      const s = toRunnerAction(
        newGame({ runnerIdentity: "whizzard-master-gamer" }),
      );
      const id = s.runner.identityId;
      expect(s.cards[id]!.recurringCredits).toBe(3);
      const spent = structuredClone(s);
      spent.cards[id]!.recurringCredits = 2;
      expectShown(viewer, id, [s, 3], [spent, 2]);
    },
  );

  it.each(VIEWERS)(
    "Net Celebrity, a current in the play area: the %s view shows its recurring credit (CR 1.9.5a, 1.10.5b, 10.2.3a)",
    (viewer) => {
      const id = "net-celebrity-1";
      const s = play(toRunnerAction(newGame({ grip: ["net-celebrity"] })), id);
      expect(shownCredits(s, viewer, id)).toContain(1);
    },
  );

  it.each(VIEWERS)(
    "SSL Endorsement: the %s view shows 9 in the Corp's score area, and 9 in the Runner's (CR 1.9.5a, 4.5.2, 10.2.3a)",
    (viewer) => {
      const id = "ssl-endorsement-1";
      const scored = installAndScore(setUp({ hq: ["ssl-endorsement"] }), id);
      expect(scored.corp.scoreArea).toEqual([id]);
      expect(shownCredits(scored, viewer, id)).toContain(9);

      let s = corpInstall(setUp({ hq: ["ssl-endorsement"] }), id, "new");
      s = runToAccess(toRunnerAction(s), serverOf(s, id), id);
      s = act(s, { type: "steal_agenda", cardId: id });
      expect(s.runner.scoreArea).toEqual([id]);
      expect(shownCredits(s, viewer, id)).toContain(9);
    },
  );

  it.each(VIEWERS)(
    "Mumba Temple hosted on Worlds Plaza: the %s view shows its 2 recurring credits, once (CR 1.9.5a, 1.10.5a, 10.2.3a)",
    (viewer) => {
      const plaza = "worlds-plaza-1";
      const id = "mumba-temple-1";
      let s = setUp({ hq: ["worlds-plaza", "mumba-temple"] });
      s = rez(corpInstall(s, plaza, "new"), plaza);
      s = act(s, {
        type: "use_paid_ability",
        cardId: plaza,
        abilityId: "worlds-plaza-install",
      });
      s = takeOffer(s, `wp:${id}`);
      expect(s.cards[id]!.hostId).toBe(plaza);
      expect(s.cards[id]!.rezzed).toBe(true);
      expect(shownCredits(s, viewer, id)).toContain(2);
      const side = viewer === "runner" ? "opponent" : "self";
      expect(
        engineIdView(s, viewer)[side].creditsOnCards.map((c) => c.cardId),
      ).toEqual([id]);
      const runner = viewer === "runner" ? "self" : "opponent";
      expect(engineIdView(s, viewer)[runner].creditsOnCards).toEqual([]);
    },
  );

  it.each(VIEWERS)(
    "Mumba Temple in the root of a server: the %s view shows its 2 credits there and does not list them a second time (CR 1.9.5a, 1.10.5a, 10.2.3a)",
    (viewer) => {
      const id = "mumba-temple-1";
      const s = rez(
        corpInstall(setUp({ hq: ["mumba-temple"] }), id, "new"),
        id,
      );
      expect(shownCredits(s, viewer, id)).toContain(2);
      expect(engineIdView(s, viewer).self.creditsOnCards).toEqual([]);
      expect(engineIdView(s, viewer).opponent.creditsOnCards).toEqual([]);
    },
  );

  it.each(VIEWERS)(
    "an unrezzed Mumba Temple holds no recurring credits, and the %s view shows none (CR 1.10.5a, 1.10.5b)",
    (viewer) => {
      const id = "mumba-temple-1";
      const s = corpInstall(setUp({ hq: ["mumba-temple"] }), id, "new");
      expect(shownCredits(s, viewer, id)).toEqual([]);
      expect(engineIdView(s, viewer).self.creditsOnCards).toEqual([]);
      expect(engineIdView(s, viewer).opponent.creditsOnCards).toEqual([]);
    },
  );

  it.each(VIEWERS)(
    "Overclock: the %s view shows the credits left on the event during its run (CR 1.9.5a, 10.2.3a)",
    (viewer) => {
      let s = toRunnerAction(setUp({ grip: ["overclock"] }));
      s = act(s, {
        type: "play_event",
        cardId: "overclock-1",
        serverId: "archives",
      });
      expect(engineIdView(s, viewer).run?.eventCredits).toBe(5);
    },
  );

  it.each(VIEWERS)(
    "Mumba Temple: the %s view does not carry the engine's own count of spent credits (CR 10.2.3a)",
    (viewer) => {
      const id = "mumba-temple-1";
      const s = rez(
        corpInstall(setUp({ hq: ["mumba-temple"] }), id, "new"),
        id,
      );
      s.cards[id]!.recurringCreditsSpent = 1;
      expect(shownCredits(s, viewer, id)).toContain(2);
      expect(JSON.stringify(engineIdView(s, viewer))).not.toContain(
        "recurringCreditsSpent",
      );
    },
  );
});
