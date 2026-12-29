/**
 * Overseer Matrix (Corp upgrade, rez cost 1): "Persistent → Whenever the
 * Runner trashes a card from this server or its root, you may pay 1[credit]
 * to give the Runner 1 tag."
 *
 * "This server" on an upgrade in the root of HQ or R&D is that central server
 * (CR 4.6.6i), and the cards in it are the cards in the Corp's hand or deck
 * (CR 4.6.7a to 4.6.7c). Ice protecting a server is a third place beside the
 * server and its root (CR 4.6.6i: "from a server, its root, or protecting
 * it"), and the card names only the first two.
 *
 * The other cards: PAD Campaign (asset, trash cost 4), Red Herrings (upgrade,
 * trash cost 1), Ice Wall (barrier, one subroutine), Corroder ("1[credit]:
 * Break 1 barrier subroutine"), and Knifed ("Run any server. The first time
 * you fully break a barrier during that run, trash that barrier").
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runToAccess,
  runnerInstall,
  serverOf,
  startRun,
  takeOffer,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const MATRIX = "overseer-matrix-1";
const PAD = "pad-campaign-1";
const HERRINGS = "red-herrings-1";
const ICE = "ice-wall-1";

/** Hedge Fund is drawn on turn 1, so PAD Campaign is then the top card. */
const PAD_ON_RD = ["hedge-fund", "pad-campaign", "hedge-fund", "hedge-fund"];

/** Credits are not what these tests are about: enough for every cost. */
function rich(s: GameState): GameState {
  s.corp.credits = 20;
  s.runner.credits = 20;
  return s;
}

/** Overseer Matrix, rezzed, in the root of `server`; on the Runner's turn. */
function matrixIn(
  server: "hq" | "rd",
  cards: { hq?: string[]; rd?: string[] } = {},
): GameState {
  const s = rich(
    newGame({ rd: cards.rd, hq: ["overseer-matrix", ...(cards.hq ?? [])] }),
  );
  return endTurn(rez(corpInstall(s, MATRIX, { root: server }), MATRIX));
}

/** The Runner is accessing PAD Campaign, drawn at random from HQ. */
const accessPadInHq = (s: GameState) =>
  accessFromHq(startRun(s, "hq", "breach", null), PAD);

/** The Runner pays the trash cost of the card they are accessing. */
function trash(s: GameState, cardId: string): GameState {
  s = act(s, { type: "trash_accessed", cardId });
  expect(s.corp.discardPile).toContain(cardId);
  return s;
}

/** The Corp is being asked about Overseer Matrix. */
const offered = (s: GameState) =>
  s.pendingChoice?.chooser === "corp" && s.pendingChoice.sourceId === MATRIX;

/** The Corp is asked; paying 1 credit gives 1 tag, declining does nothing. */
function expectOffer(s: GameState): void {
  expect(offered(s), "the Corp is offered to pay 1 credit").toBe(true);
  const before = snapshot(s);
  expectStateDelta(before, takeOffer(s, "Pay 1"), {
    "corp.credits": -1,
    "runner.tags": 1,
  });
  const declined = takeOffer(s, "Decline");
  expect(declined.runner.tags).toBe(before.runner.tags);
  expect(declined.corp.credits).toBe(before.corp.credits);
}

/** To the end of the run the Corp is asked nothing, and there is no tag. */
function expectNoOffer(s: GameState): void {
  const credits = s.corp.credits;
  s = walk(s, (x) => !x.run || offered(x)); // any other question throws
  expect(offered(s), "the Corp is offered to pay 1 credit").toBe(false);
  expect(s.run, "the run is over with no choice opened").toBeNull();
  expect(s.runner.tags).toBe(0);
  expect(s.corp.credits).toBe(credits);
}

describe("Overseer Matrix in the root of a central server counts cards the Runner trashes from that server and from its root (CR 4.6.6i, 4.6.7a)", () => {
  it("in the root of HQ: when the Runner trashes a card from the Corp's hand, the Corp may pay 1 credit to give 1 tag (CR 4.6.6i, 4.6.7a)", () => {
    const s = accessPadInHq(matrixIn("hq", { hq: ["pad-campaign"] }));
    expectOffer(trash(s, PAD));
  });

  it("in the root of R&D: when the Runner trashes a card from the Corp's deck, the Corp may pay 1 credit to give 1 tag (CR 4.6.6i, 4.6.7a)", () => {
    const s = runToAccess(matrixIn("rd", { rd: PAD_ON_RD }), "rd", PAD);
    expectOffer(trash(s, PAD));
  });

  it("control: in the root of HQ, when the Runner trashes another upgrade from that root, the Corp gets the offer (CR 4.6.7b)", () => {
    let s = rich(newGame({ hq: ["overseer-matrix", "red-herrings"] }));
    s = corpInstall(s, HERRINGS, { root: "hq" });
    s = endTurn(rez(corpInstall(s, MATRIX, { root: "hq" }), MATRIX));
    s = startRun(s, "hq", "breach", null);
    s = act(s, { type: "access_card", cardId: HERRINGS });
    expectOffer(trash(s, HERRINGS));
  });
});

describe("Overseer Matrix does not count a card trashed from a different server or its root (CR 4.6.6i)", () => {
  it("in the root of R&D: the Corp gets no offer for a card trashed from HQ (CR 4.6.6i, 4.6.7a)", () => {
    const s = accessPadInHq(matrixIn("rd", { hq: ["pad-campaign"] }));
    expectNoOffer(trash(s, PAD));
  });

  it("in the root of HQ: the Corp gets no offer for a card trashed from R&D (CR 4.6.6i, 4.6.7a)", () => {
    const s = runToAccess(matrixIn("hq", { rd: PAD_ON_RD }), "rd", PAD);
    expectNoOffer(trash(s, PAD));
  });

  it("in the root of HQ: the Corp gets no offer for a card trashed from the root of a remote server (CR 4.6.6i)", () => {
    let s = rich(newGame({ hq: ["overseer-matrix", "pad-campaign"] }));
    s = corpInstall(s, PAD, "new");
    const remote = serverOf(s, PAD);
    s = endTurn(rez(corpInstall(s, MATRIX, { root: "hq" }), MATRIX));
    expectNoOffer(trash(runToAccess(s, remote, PAD), PAD));
  });

  it("in the root of a remote server: the Corp gets no offer for a card trashed from HQ (CR 4.6.6i, 4.6.7a)", () => {
    let s = rich(newGame({ hq: ["overseer-matrix", "pad-campaign"] }));
    s = endTurn(rez(corpInstall(s, MATRIX, "new"), MATRIX));
    expectNoOffer(trash(accessPadInHq(s), PAD));
  });
});

describe("Overseer Matrix does not count ice protecting its server, which is neither in the server nor in its root (CR 4.6.6i)", () => {
  /**
   * The Runner has run `server` with Knifed and fully broken Ice Wall, so
   * Knifed has trashed it.
   */
  function iceTrashed(s: GameState, server: ServerId): GameState {
    s = runnerInstall(s, "corroder-1");
    s = act(s, {
      type: "play_event",
      cardId: "knifed-1",
      serverId: server,
    });
    s = walk(s, (x) => x.run?.phase === "encounter_ice", { rez: [ICE] });
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = walk(s, (x) => !x.run || x.corp.discardPile.includes(ICE));
    expect(s.corp.discardPile).toContain(ICE);
    return s;
  }

  /** Overseer Matrix and PAD Campaign in a remote server behind Ice Wall. */
  function guardedRemote(): { s: GameState; remote: ServerId } {
    let s = rich(
      newGame({
        hq: ["overseer-matrix", "pad-campaign", "ice-wall"],
        grip: ["corroder", "knifed"],
      }),
    );
    s = corpInstall(s, PAD, "new");
    const remote = serverOf(s, PAD);
    s = corpInstall(s, MATRIX, { root: remote });
    s = corpInstall(s, ICE, { ice: remote });
    return { s: endTurn(rez(s, MATRIX)), remote };
  }

  it("in the root of a remote server: the Corp gets no offer when the Runner trashes the ice protecting it (CR 4.6.6i)", () => {
    const { s, remote } = guardedRemote();
    expectNoOffer(iceTrashed(s, remote));
  });

  it("in the root of HQ: the Corp gets no offer when the Runner trashes the ice protecting HQ (CR 4.6.6i, 4.6.7b)", () => {
    let s = rich(
      newGame({
        hq: ["overseer-matrix", "ice-wall"],
        grip: ["corroder", "knifed"],
      }),
    );
    s = corpInstall(s, ICE, { ice: "hq" });
    s = endTurn(rez(corpInstall(s, MATRIX, { root: "hq" }), MATRIX));
    expectNoOffer(iceTrashed(s, "hq"));
  });

  it("control: when the Runner trashes PAD Campaign from the root of that remote server, the Corp gets the offer (CR 4.6.6i)", () => {
    const { s, remote } = guardedRemote();
    // The Corp leaves Ice Wall unrezzed, so the Runner passes it.
    expectOffer(trash(runToAccess(s, remote, PAD), PAD));
  });
});
