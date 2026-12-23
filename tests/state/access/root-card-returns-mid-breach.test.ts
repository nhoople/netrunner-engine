/**
 * An unrezzed upgrade that leaves the root of the breached server for HQ and
 * is installed there again in the same breach is a new object: nothing tells
 * it apart from another card the Corp installs from HQ.
 *
 * - CR 1.12.1: "When a card or counter moves from one zone to another, it
 *   becomes a new object."
 * - CR 7.4.5: "If a candidate leaves the breached server, it ceases to be a
 *   candidate."
 * - CR 7.4.6a: "If a card enters the root of a server during a breach of that
 *   server, the Runner decides whether that card becomes a candidate during
 *   step 10.3.1j of the next checkpoint. If the Runner chooses for the card
 *   not to become a candidate, then that object cannot be a candidate for the
 *   remainder of the breach."
 * - CR 10.2.2a, 10.2.2b: facedown cards in play and cards in HQ are hidden
 *   information, which a player "cannot learn [...] without the aid of a game
 *   effect, rule".
 * - Leela Patel: "Whenever an agenda is scored or stolen, add 1 unrezzed card
 *   to HQ."
 * - Poétrï Luxury Brands: "Whenever an agenda is stolen, you may install 1
 *   non-agenda card from HQ."
 * - SYNC BRE: "[subroutine] Trace[2]. If successful, whenever the Runner
 *   breaches a server for the remainder of this run, they access 1 fewer
 *   card."
 * - Legwork: "Run HQ. If successful, access 2 additional cards when you
 *   breach HQ." The random access limit is 3 (CR 7.3.5a, 7.3.5b).
 *
 * Each game goes the same way: the Runner steals the agenda first, Leela
 * returns the upgrade from the root to HQ (the Runner is the active player,
 * so it resolves first, CR 9.2.8b), and Poétrï installs one card in that root.
 * Two games differ only in that card: the upgrade that was there, or another
 * one. The upgrades do nothing when accessed, and the Runner trashes none.
 *
 * The rules compare the two games, so the tests under SYNC BRE do too. The
 * controls have 2 link, so SYNC BRE's Trace[2] fails (CR 10.8.4) and the
 * number of accesses follows from the rules alone.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE,
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
  seatRefs,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import type { PublicRunState } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { drive, must, optionIds, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SYNC_BRE = "sync-bre-1";
/** A, the agenda stolen first. */
const AGENDA = "hostile-takeover-1";
/** X, in the root as the breach begins. */
const RETURNED = "experiential-data-1";
/** Y, in HQ as the breach begins. */
const OTHER = "simone-diego-1";
/** Z, in HQ throughout (the breach of HQ only). */
const THIRD = "heinlein-grid-1";

/** Which server is breached: HQ with Legwork, or a remote. */
type Breached = "HQ" | "a remote server";
/** The card Poétrï installs in the root: X again, or Y. */
type Installed = typeof RETURNED | typeof OTHER;
/** Whether SYNC BRE's Trace[2] beats the Runner's link. */
type SecondTrace = "succeeds" | "fails";

const SERVERS: Breached[] = ["HQ", "a remote server"];

const listed = (s: GameState, type: Action["type"], cardId?: string) =>
  legalActions(s).find(
    (a) =>
      a.type === type &&
      (cardId === undefined || ("cardId" in a && a.cardId === cardId)),
  );

/** The card ids `legalActions` offers the Runner to access now. */
function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

/** The Corp's first turn: what is installed, by the install action. */
function corpTurn(breached: Breached): { s: GameState; server: ServerId } {
  const identities = {
    corpIdentity: "poetri-luxury-brands-all-the-rage",
    runnerIdentity: "leela-patel-trained-pragmatist",
    grip: ["legwork", "access-to-globalsec", "access-to-globalsec"],
  };
  let s: GameState;
  let server: ServerId;
  if (breached === "HQ") {
    // The mandatory draw is the agenda.
    s = newGame({
      ...identities,
      hq: ["sync-bre", "experiential-data", "simone-diego", "heinlein-grid"],
      rd: ["hostile-takeover"],
    });
    server = "hq";
  } else {
    // The mandatory draw is an operation, which Poétrï cannot install.
    s = newGame({
      ...identities,
      hq: ["sync-bre", "hostile-takeover", "experiential-data", "simone-diego"],
      rd: ["hedge-fund"],
    });
    s = corpInstall(s, AGENDA, "new");
    server = serverOf(s, AGENDA);
  }
  s = corpInstall(s, RETURNED, { root: server });
  s = corpInstall(s, SYNC_BRE, { ice: server });
  return { s: endTurn(s), server };
}

/**
 * Play to the point where the Runner is asked whether the card Poétrï just
 * installed in the root of the breached server becomes a candidate.
 */
function toDeclaration(
  breached: Breached,
  installed: Installed,
  second: SecondTrace = "succeeds",
): GameState {
  const turn = corpTurn(breached);
  const { server } = turn;
  let s = turn.s;
  if (second === "fails") {
    s = runnerInstall(s, "access-to-globalsec-1");
    s = runnerInstall(s, "access-to-globalsec-2");
  }
  expect(s.runner.link).toBe(second === "fails" ? 2 : 0);
  s =
    breached === "HQ"
      ? act(s, { type: "play_event", cardId: "legwork-1", serverId: "hq" })
      : act(s, { type: "basic_run", serverId: server });
  s = drive(s, (x) => !!listed(x, "rez_ice", SYNC_BRE) || !x.run);
  s = must(s, { type: "rez_ice", cardId: SYNC_BRE });
  s = drive(s, (x) => accessOffers(x).length > 0 || !x.run);
  // SYNC BRE's subroutines resolved: its first trace always succeeds.
  expect(s.runner.tags).toBe(1);
  expect([...s.servers[server]!.root].sort()).toEqual(
    (breached === "HQ" ? [RETURNED] : [RETURNED, AGENDA]).sort(),
  );
  expect([...s.corp.hand].sort()).toEqual(
    (breached === "HQ"
      ? [AGENDA, OTHER, THIRD]
      : [OTHER, "hedge-fund-1"]
    ).sort(),
  );

  // The Runner accesses the agenda first and steals it (CR 7.2.3).
  s =
    breached === "HQ"
      ? accessFromHq(s, AGENDA)
      : must(s, { type: "access_card", cardId: AGENDA });
  s = drive(s, (x) => !!listed(x, "steal_agenda"));
  s = must(s, listed(s, "steal_agenda")!);
  expect(s.runner.scoreArea).toEqual([AGENDA]);
  // Leela returns the only unrezzed card to HQ.
  if (s.pendingChoice?.chooser === "runner") s = pick(s, RETURNED);
  s = drive(s, () => false);
  expect(s.servers[server]!.root).toEqual([]);
  expect(s.corp.hand).toContain(RETURNED);
  // Poétrï installs one card from HQ in that root.
  expect(s.pendingChoice?.chooser).toBe("corp");
  s = pick(s, installed);
  if (s.pendingChoice?.chooser === "corp") s = pick(s, server);
  expect(s.servers[server]!.root).toEqual([installed]);
  expect(s.cards[installed]!.rezzed).toBe(false);
  // The Runner declares whether it becomes a candidate (CR 10.3.1j).
  expect(s.pendingChoice?.chooser).toBe("runner");
  expect(optionIds(s).some((id) => id.startsWith("root-access:"))).toBe(true);
  return s;
}

/** What the Runner's and a spectator's view say is left of the breach's total. */
const totalShown = (s: GameState) => ({
  runner: getPublicView(s, "runner").run?.accessTotalLeft,
  spectator: getPublicView(s, "spectator").run?.accessTotalLeft,
});

interface Rest {
  s: GameState;
  /** Every card accessed in the breach, the agenda first. */
  accessed: string[];
  /** `totalShown` at the declaration, then at each choice of a card. */
  totals: ReturnType<typeof totalShown>[];
}

/**
 * From the declaration, the Runner answers `answer` and accesses the cards
 * the breach offers until it offers none, trashing none. `first` is the one
 * they take while both are offered: a card from HQ or the card in the root.
 * From HQ the draw falls on Z, then on the other card there, so two games
 * draw alike. `onChoice` sees each state where a card is chosen.
 */
function playOn(
  s: GameState,
  answer: "yes" | "no",
  first: "HQ" | "root" = "root",
  onChoice: (s: GameState) => void = () => {},
): Rest {
  const accessed = [AGENDA];
  const totals = [totalShown(s)];
  s = pick(s, `root-access:${answer}:`);
  for (let i = 0; i < 10; i++) {
    s = drive(s, (x) => accessOffers(x).length > 0 || !x.run);
    if (s.pendingChoice) {
      throw new Error(`a choice opened: ${optionIds(s).join(", ")}`);
    }
    if (!s.run) return { s, accessed, totals };
    onChoice(s);
    totals.push(totalShown(s));
    const offers = accessOffers(s);
    const inRoot = offers.find((id) => id !== HQ_RANDOM_CANDIDATE);
    const fromHq = offers.includes(HQ_RANDOM_CANDIDATE);
    if (inRoot && (first === "root" || !fromHq)) {
      s = must(s, { type: "access_card", cardId: inRoot });
      accessed.push(inRoot);
    } else {
      const drawn = [THIRD, RETURNED, OTHER].find(
        (id) => s.corp.hand.includes(id) && !accessed.includes(id),
      )!;
      s = accessFromHq(s, drawn);
      accessed.push(drawn);
    }
  }
  throw new Error("the breach did not end");
}

/**
 * The run as `viewer` is sent it, with each card's ref set aside: the card
 * that just entered the root is `<entered>` and every other card is numbered
 * in the order the view first names it. Which places name the same card, and
 * how long each list is, stay as they were.
 */
function runSeen(
  s: GameState,
  viewer: "runner" | "spectator",
  entered: string,
): PublicRunState {
  const { byId, byRef } = seatRefs(s, viewer);
  const names = new Map([[byId.get(entered)!, "<entered>"]]);
  const text = JSON.stringify(getPublicView(s, viewer).run).replace(
    /obj[0-9a-f]{16}/g,
    (ref) => {
      if (!byRef.has(ref)) return ref;
      if (!names.has(ref)) names.set(ref, `<card ${names.size}>`);
      return names.get(ref)!;
    },
  );
  return JSON.parse(text) as PublicRunState;
}

const bothSee = (s: GameState, entered: string) => ({
  runner: runSeen(s, "runner", entered),
  spectator: runSeen(s, "spectator", entered),
});

describe("under SYNC BRE, an upgrade that leaves the breached root for HQ and is installed there again counts like any other card installed there (CR 1.12.1, 7.4.5, 7.4.6a)", () => {
  for (const first of ["root", "HQ"] as const) {
    it(`in a breach of HQ with a random access limit of 3, the Runner accesses as many cards when the same upgrade comes back as when another is installed, taking the ${first === "root" ? "card in the root" : "cards in HQ"} first (CR 1.12.1, 7.4.5, 7.4.6a)`, () => {
      const same = playOn(toDeclaration("HQ", RETURNED), "yes", first);
      const other = playOn(toDeclaration("HQ", OTHER), "yes", first);
      expect(same.accessed.length).toBe(other.accessed.length);
    });

    it(`in a breach of HQ with a random access limit of 3, the accesses left that the Runner and a spectator are shown are the same whichever upgrade is installed, taking the ${first === "root" ? "card in the root" : "cards in HQ"} first (CR 1.12.1, 10.2.2a, 10.2.2b)`, () => {
      const same = playOn(toDeclaration("HQ", RETURNED), "yes", first);
      const other = playOn(toDeclaration("HQ", OTHER), "yes", first);
      // Under SYNC BRE the views do show a number.
      expect(other.totals[0]!.runner).toBeTypeOf("number");
      expect(same.totals).toEqual(other.totals);
    });
  }

  it("in a breach of a remote server, the Runner accesses as many cards when the same upgrade comes back as when another is installed (CR 1.12.1, 7.4.5, 7.4.6a)", () => {
    const same = playOn(toDeclaration("a remote server", RETURNED), "yes");
    const other = playOn(toDeclaration("a remote server", OTHER), "yes");
    expect(same.accessed.length).toBe(other.accessed.length);
  });

  for (const installed of [RETURNED, OTHER] as const) {
    const which = installed === RETURNED ? "the same upgrade" : "another one";
    it(`control: with SYNC BRE's second trace failed and ${which} installed, the Runner accesses 3 cards from HQ and the card in its root (CR 7.3.5b, 7.4.6a, 7.4.6b)`, () => {
      const { accessed } = playOn(
        toDeclaration("HQ", installed, "fails"),
        "yes",
      );
      expect(accessed).toHaveLength(4);
      expect(accessed).toContain(installed);
    });

    it(`control: with SYNC BRE's second trace failed and ${which} installed, the Runner accesses the agenda and that card in the remote server (CR 7.4.1a, 7.4.5, 7.4.6a)`, () => {
      const { accessed } = playOn(
        toDeclaration("a remote server", installed, "fails"),
        "yes",
      );
      expect(accessed).toEqual([AGENDA, installed]);
    });
  }
});

describe("while the Runner is asked whether the card that entered the root becomes a candidate, no view tells whether it is the upgrade that left (CR 1.12.1, 10.2.2a, 10.2.2b, 10.3.1j)", () => {
  for (const breached of SERVERS) {
    it(`in a breach of ${breached}, the candidates the Runner and a spectator are shown are the same in both games, and the card that entered is not one of them yet (CR 7.4.5, 7.4.6a, 10.3.1j)`, () => {
      const candidates = (installed: Installed) => {
        const seen = bothSee(toDeclaration(breached, installed), installed);
        return {
          runner: seen.runner.accessCandidates,
          spectator: seen.spectator.accessCandidates,
        };
      };
      const same = candidates(RETURNED);
      const other = candidates(OTHER);
      // The upgrade that left for HQ is no candidate either (CR 7.4.5).
      expect(same).toEqual({ runner: [], spectator: [] });
      expect(other.runner).not.toContain("<entered>");
      expect(other.spectator).not.toContain("<entered>");
      expect(same).toEqual(other);
    });

    it(`in a breach of ${breached}, the whole run the Runner and a spectator are shown is the same in both games (CR 1.12.1, 10.2.2a, 10.2.2b)`, () => {
      expect(bothSee(toDeclaration(breached, RETURNED), RETURNED)).toEqual(
        bothSee(toDeclaration(breached, OTHER), OTHER),
      );
    });
  }
});

describe("a card the Runner declares is not a candidate cannot be accessed in the rest of the breach (CR 7.4.6a)", () => {
  for (const breached of SERVERS) {
    for (const installed of [RETURNED, OTHER] as const) {
      const which =
        installed === RETURNED
          ? "the upgrade that left the root and came back"
          : "control: another upgrade installed there";
      it(`${which} is not offered, and an access of it is refused, in a breach of ${breached} (CR 1.12.1, 7.4.6a)`, () => {
        const asked = toDeclaration(breached, installed);
        const refused = (s: GameState) =>
          !applyAction(s, { type: "access_card", cardId: installed }).ok;
        let choices = 0;
        const { s, accessed } = playOn(asked, "no", "HQ", (x) => {
          choices++;
          expect(accessOffers(x)).not.toContain(installed);
          expect(refused(x)).toBe(true);
        });
        expect(refused(pick(asked, "root-access:no:"))).toBe(true);
        // HQ still holds candidates, so the breach goes on after the answer.
        if (breached === "HQ") expect(choices).toBeGreaterThan(0);
        expect(accessed).not.toContain(installed);
        expect(s.cards[installed]!.zone).toMatch(/^server:.+:root$/);
      });
    }
  }
});
