/**
 * The trash step of an install into a remote root (CR 8.5.6a, 8.5.16c)
 * does not tell the Runner or a spectator what the facedown cards are:
 * the one being installed, or the ones already in the root.
 *
 * CR 8.5.6a: "When installing an agenda or asset in the root of a remote
 * server, or an upgrade in the root of any server, the Corp may first
 * trash any number of other cards already installed in the root of that
 * server. If the card to be installed is an asset or agenda, the Corp must
 * trash any other asset or agenda from that server." So whether the Corp
 * may trash nothing depends on the types of hidden cards.
 *
 * CR 8.5.3a: "The Runner should not be able to tell what type of card is
 * installed in the root of a remote server by its position." CR 8.5.13a:
 * "Players are not required to and should not reveal an installed card
 * simply to verify that it has an appropriate card type", with its
 * example: "at least one of the two cards must be an upgrade ... However,
 * the Corp does not reveal cards to verify either of these properties."
 * CR 10.2.2a: facedown cards in play are hidden information; CR 10.2.2b: a
 * player cannot learn it without a game effect or rule. CR 10.2.3a: a
 * spectator sees open information only.
 *
 * Form: games that differ only in the definitions of the facedown cards
 * (the same ids in each), set up by legal moves and stepped with
 * `applyAction` on the actions `legalActions` lists. The Runner's and a
 * spectator's whole `getPublicView` are compared at the same point; a
 * control shows the Corp's view of the same games differs.
 *
 * Cards: PAD Campaign (asset), Hostile Takeover (agenda), Caprice Nisei
 * and Ash 2X3ZB9CY (upgrades, not regions), Oaktown Renovation (agenda:
 * "Install only faceup."), Greasing the Palm (operation: "Gain 5[credit].
 * You may install 1 card from HQ. ...").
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
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  corpInstall,
  newGame,
  rez,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The facedown card already in the root. */
const ROOT = "root-card";
/** The card being installed into that root. */
const NEW = "new-card";
/** A rezzed upgrade beside the facedown card, in some tests. */
const OPEN = "open-card";

const ASSET = "pad-campaign";
const AGENDA = "hostile-takeover";
const UPGRADE = "caprice-nisei";
const OTHER_UPGRADE = "ash-2x3zb9cy";
/** An identity with no ability that fires here (2 recurring credits for traces). */
const PLAIN_ID = "nbn-making-news";

const NOT_HIDING = ["runner", "spectator"] as const;

/** One move as the match host takes it, with no driver answering what follows. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** Answer the open choice with the listed option whose id contains `part`. */
function choose(s: GameState, part: string): GameState {
  const option = legalActions(s).find(
    (a) => a.type === "choose_option" && a.optionId.includes(part),
  );
  if (!option) {
    throw new Error(
      `no option with "${part}" at ${s.timingKey}: ${legalActions(s)
        .map((a) => JSON.stringify(a))
        .join(", ")}`,
    );
  }
  return hostStep(s, option);
}

/** The Corp's own view of the open choice's option ids (engine ids). */
const corpOptions = (s: GameState): string[] =>
  (engineIdView(s, "corp").pendingChoice?.options ?? []).map((o) => o.id);

/** Every game is at the same step with a Corp choice open. */
function expectSamePoint(games: readonly GameState[]): void {
  for (const g of games) {
    expect(g.pendingChoice?.chooser).toBe("corp");
    expect(g.timingKey).toBe(games[0]!.timingKey);
  }
}

/** `viewer`'s whole view is the same in every game. */
function expectSameViews(
  games: readonly GameState[],
  viewer: "runner" | "spectator",
): void {
  const first = getPublicView(games[0]!, viewer);
  for (const g of games.slice(1)) {
    expect(getPublicView(g, viewer)).toEqual(first);
  }
}

/** The Corp's install action of `cardId` into the root of `server` that offers the trash step (CR 8.5.6a). */
function trashFirstInstall(
  s: GameState,
  cardId: string,
  server: ServerId,
): Action {
  const install = legalActions(s).find(
    (a) =>
      a.type === "basic_install" &&
      a.cardId === cardId &&
      a.destination.kind === "remote_root" &&
      a.destination.serverId === server &&
      a.trashFirst === true &&
      !a.faceup,
  );
  if (!install) {
    throw new Error(`no trash-first install of ${cardId} into ${server}`);
  }
  return install;
}

/**
 * The Corp's first turn: `rootDef` (as `root-card`) installed facedown in a
 * new remote; with `openUpgrade`, Caprice Nisei (as `open-card`) installed
 * and rezzed there first. `newDef` (as `new-card`) waits in HQ, with
 * Greasing the Palm when `withGreasing`. Returns the state at the Corp's
 * next action and the server.
 */
function build(
  newDef: string,
  rootDef: string,
  options: { openUpgrade?: boolean; withGreasing?: boolean } = {},
): { s: GameState; server: ServerId } {
  let s = newGame({
    hq: options.withGreasing ? ["greasing-the-palm"] : [],
    corpIdentity: PLAIN_ID,
  });
  if (options.openUpgrade) putCard(s, UPGRADE, "corp:hq", { id: OPEN });
  putCard(s, rootDef, "corp:hq", { id: ROOT });
  putCard(s, newDef, "corp:hq", { id: NEW });
  let server: ServerId;
  if (options.openUpgrade) {
    s = corpInstall(s, OPEN, "new");
    s = rez(s, OPEN);
    server = serverOf(s, OPEN);
    // The Corp keeps the rezzed upgrade (CR 8.5.6a: it may trash none).
    s = corpInstall(s, ROOT, { root: server });
  } else {
    s = corpInstall(s, ROOT, "new");
    server = serverOf(s, ROOT);
  }
  return { s: toCorpAction(s), server };
}

/** The basic install of `new-card` into the root, paused at the trash step. */
function basicTrashStep(
  newDef: string,
  rootDef: string,
  openUpgrade = false,
): GameState {
  const { s, server } = build(newDef, rootDef, { openUpgrade });
  return hostStep(s, trashFirstInstall(s, NEW, server));
}

/** Each pair [card being installed, facedown card in the root]. */
const PAIRS: ReadonlyArray<readonly [string, string]> = [
  [ASSET, ASSET],
  [ASSET, AGENDA],
  [ASSET, OTHER_UPGRADE],
  [UPGRADE, ASSET],
  [UPGRADE, AGENDA],
  [UPGRADE, OTHER_UPGRADE],
];
const pairName = ([n, r]: readonly [string, string]) => `${n} onto ${r}`;

describe("E3: the trash step of the Corp's basic install into a root with a facedown card looks the same to the Runner and a spectator whatever the facedown cards are (CR 8.5.6a, 8.5.13a, 10.2.2a, 10.2.2b)", () => {
  it("control: in the Corp's own view, an asset onto a facedown asset offers no way to trash nothing, and an upgrade onto a facedown asset does (CR 8.5.6a)", () => {
    const must = basicTrashStep(ASSET, ASSET);
    const may = basicTrashStep(UPGRADE, ASSET);
    expectSamePoint([must, may]);
    expect(corpOptions(must)).toHaveLength(1);
    expect(corpOptions(may).length).toBeGreaterThan(1);
  });

  for (const viewer of NOT_HIDING) {
    it(`the ${viewer} sees the same trash step for every pair (${PAIRS.map(pairName).join("; ")}): whether it opens, whether nothing may be trashed, and its options' order`, () => {
      const games = PAIRS.map(([n, r]) => basicTrashStep(n, r));
      expectSamePoint(games);
      expectSameViews(games, viewer);
    });

    it(`once the Corp trashes the facedown root card, the ${viewer} sees the same game for every pair (CR 8.5.7)`, () => {
      const games = PAIRS.map(([n, r]) => choose(basicTrashStep(n, r), ROOT));
      for (const g of games) {
        expect(g.cards[ROOT]?.zone).toBe("corp:archives");
        expect(g.cards[NEW]?.zone).toBe(games[0]!.cards[NEW]?.zone);
        expect(g.cards[NEW]?.zone).toMatch(/^server:remote-\d+:root$/);
      }
      expect(new Set(games.map((g) => g.timingKey)).size).toBe(1);
      expectSameViews(games, viewer);
    });

    it(`when the Corp keeps the facedown root card (legal when one of the two is an upgrade), the ${viewer} sees the same root afterwards whichever card is the upgrade (CR 8.5.3a)`, () => {
      const keepPairs = PAIRS.filter(
        ([n, r]) => n === UPGRADE || r === OTHER_UPGRADE,
      );
      const games = keepPairs.map(([n, r]) =>
        choose(basicTrashStep(n, r), "done"),
      );
      for (const g of games) {
        expect(g.cards[ROOT]?.zone).toMatch(/^server:remote-\d+:root$/);
        expect(g.cards[NEW]?.zone).toBe(g.cards[ROOT]?.zone);
      }
      expect(new Set(games.map((g) => g.timingKey)).size).toBe(1);
      expectSameViews(games, viewer);
    });

    it(`with a rezzed upgrade beside the facedown root card, the ${viewer} sees the same trash step for every pair, before and after the Corp picks the facedown card, and once it is trashed`, () => {
      const games = PAIRS.map(([n, r]) => basicTrashStep(n, r, true));
      expectSamePoint(games);
      expectSameViews(games, viewer);

      // The Corp picks the facedown card; the rezzed upgrade may still be
      // picked, so the step stays open (CR 8.5.6a: any number of cards).
      const picked = games.map((g) => choose(g, ROOT));
      expectSamePoint(picked);
      expectSameViews(picked, viewer);

      const done = picked.map((g) => choose(g, "done"));
      for (const g of done) {
        expect(g.cards[ROOT]?.zone).toBe("corp:archives");
        expect(g.cards[OPEN]?.zone).toBe(g.cards[NEW]?.zone);
      }
      expect(new Set(done.map((g) => g.timingKey)).size).toBe(1);
      expectSameViews(done, viewer);
    });
  }

  it("control: with a rezzed upgrade beside it, the Corp's own view of the trash step differs between a facedown asset and a facedown upgrade under a new asset (CR 8.5.6a)", () => {
    const asset = basicTrashStep(ASSET, ASSET, true);
    const upgrade = basicTrashStep(ASSET, OTHER_UPGRADE, true);
    expectSamePoint([asset, upgrade]);
    expect(corpOptions(asset)).not.toEqual(corpOptions(upgrade));
  });
});

/**
 * Greasing the Palm installing `new-card` into the root holding `root-card`:
 * the state at the destination prompt and at the trash step.
 */
function abilityTrashStep(
  newDef: string,
  rootDef: string,
): { destination: GameState; trash: GameState } {
  const { s } = build(newDef, rootDef, { withGreasing: true });
  const pick = hostStep(s, {
    type: "play_operation",
    cardId: "greasing-the-palm-1",
  });
  const destination = choose(pick, NEW);
  const server = serverOf(s, ROOT);
  const option = corpOptions(destination).find(
    (id) => id.includes(server) && id.includes("trash"),
  );
  if (!option) {
    throw new Error(
      `no destination with a trash step in ${server}: ${corpOptions(destination).join(", ")}`,
    );
  }
  return { destination, trash: choose(destination, option) };
}

describe("E3: the trash step of an install by an ability (Greasing the Palm) into a root with a facedown card looks the same to the Runner and a spectator whatever the facedown cards are (CR 8.5.6a, 8.5.16c, 10.2.2a, 10.2.2b)", () => {
  it("control: in the Corp's own view, the trash step differs between an asset onto a facedown asset and an upgrade onto a facedown asset (CR 8.5.6a)", () => {
    const must = abilityTrashStep(ASSET, ASSET).trash;
    const may = abilityTrashStep(UPGRADE, ASSET).trash;
    expectSamePoint([must, may]);
    expect(corpOptions(must)).not.toEqual(corpOptions(may));
  });

  for (const viewer of NOT_HIDING) {
    it(`the ${viewer} sees the same destination prompt and the same trash step for every pair`, () => {
      const games = PAIRS.map(([n, r]) => abilityTrashStep(n, r));
      const destinations = games.map((g) => g.destination);
      expectSamePoint(destinations);
      expectSameViews(destinations, viewer);

      const trashes = games.map((g) => g.trash);
      expectSamePoint(trashes);
      expectSameViews(trashes, viewer);
    });

    it(`once the Corp trashes the facedown root card, the ${viewer} sees the same game for every pair`, () => {
      const games = PAIRS.map(([n, r]) =>
        choose(abilityTrashStep(n, r).trash, ROOT),
      );
      for (const g of games) expect(g.cards[ROOT]?.zone).toBe("corp:archives");
      expect(new Set(games.map((g) => g.timingKey)).size).toBe(1);
      for (const g of games) {
        expect(!!g.pendingChoice).toBe(!!games[0]!.pendingChoice);
      }
      expectSameViews(games, viewer);
    });
  }
});

/** The basic install of Oaktown Renovation (faceup) into the root holding `root-card`, at the trash step. */
function openCardTrashStep(rootDef: string): GameState {
  const { s, server } = build("oaktown-renovation", rootDef);
  // `new-card` is Oaktown Renovation, installed only faceup.
  return hostStep(s, trashFirstInstall(s, NEW, server));
}

describe("E3: an open card installed beside a facedown root card does not show the Runner or a spectator that card's type (CR 8.5.6a, 10.2.2a, 10.2.2b)", () => {
  const ROOTS = [ASSET, AGENDA, OTHER_UPGRADE];

  it("control: in the Corp's own view, installing Oaktown Renovation onto a facedown asset offers no way to trash nothing, and onto a facedown upgrade does (CR 8.5.6a)", () => {
    const asset = openCardTrashStep(ASSET);
    const upgrade = openCardTrashStep(OTHER_UPGRADE);
    expectSamePoint([asset, upgrade]);
    expect(corpOptions(asset)).toHaveLength(1);
    expect(corpOptions(upgrade).length).toBeGreaterThan(1);
  });

  for (const viewer of NOT_HIDING) {
    it(`the ${viewer} sees the same trash step whether the facedown root card is an asset, an agenda or an upgrade`, () => {
      const games = ROOTS.map(openCardTrashStep);
      expectSamePoint(games);
      expectSameViews(games, viewer);
    });

    it(`once the Corp trashes the facedown root card, the ${viewer} sees the same game whether it was an asset, an agenda or an upgrade (CR 8.5.7)`, () => {
      const games = ROOTS.map((r) => choose(openCardTrashStep(r), ROOT));
      for (const g of games) expect(g.cards[ROOT]?.zone).toBe("corp:archives");
      expect(new Set(games.map((g) => g.timingKey)).size).toBe(1);
      expectSameViews(games, viewer);
    });
  }
});
