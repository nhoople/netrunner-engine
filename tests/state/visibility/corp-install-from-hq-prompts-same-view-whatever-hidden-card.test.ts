/**
 * What the Runner and a spectator learn from the prompts of an install
 * from HQ by a card ability: nothing about the hidden card.
 *
 * CR 10.2.2a: "hidden information ... includes facedown cards in play ...
 * cards in HQ or R&D". CR 10.2.2b: "A player cannot learn hidden
 * information without the aid of a game effect, rule, or another player
 * verbally communicating the information." CR 10.2.3a: a spectator sees
 * open information only.
 *
 * CR 8.5.2: "Corp cards are installed facedown". CR 8.5.2b: "The Corp
 * always installs an agenda or asset into the root of a remote server."
 * CR 8.5.2c: "The Corp always installs an upgrade into the root of a
 * central or remote server." CR 8.5.13a: "Players are not required to and
 * should not reveal an installed card simply to verify that it has an
 * appropriate card type." So which destinations a facedown card could go
 * to, and whether HQ holds a card that could be installed at all, are the
 * Corp's to know.
 *
 * Cards:
 * - Greasing the Palm (operation): "Gain 5[credit]. You may install 1 card
 *   from HQ. ..."
 * - Team Sponsorship (asset): "Whenever you score an agenda, you may
 *   install a card from Archives or HQ, ignoring the install cost."
 * - Vaporframe Fabricator (asset): "Once per turn → [click]: Install 1 card
 *   from HQ, ignoring all costs." A required install.
 *
 * Form: games that differ only in the definition of one HQ card, given the
 * same id (`hidden-card`) in each, set up by legal moves and stepped with
 * `applyAction` on the actions `legalActions` lists, so no driver answers
 * a choice. The Runner's and a spectator's whole `getPublicView` are
 * compared at the same point; a control shows the Corp's view of the same
 * pair differs.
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
import {
  corpInstall,
  installAndScore,
  newGame,
  rez,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HIDDEN = "hidden-card";
/** An asset. */
const ASSET = "pad-campaign";
/** An agenda. */
const AGENDA = "hostile-takeover";
/** An upgrade, not a region (CR 8.5.2c). */
const UPGRADE = "caprice-nisei";
/** An operation: never installed (CR 8.5.1). */
const OPERATION = "hedge-fund";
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
    expect(getPublicView(g, "corp").pendingChoice?.prompt).toBe(
      getPublicView(games[0]!, "corp").pendingChoice?.prompt,
    );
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

// ---------------------------------------------------------------------------
// Greasing the Palm on the Corp's first action: no remote server exists yet.

/** HQ is exactly Greasing the Palm and `defId` (as `hidden-card`); the Corp plays it. */
function playGreasing(defId: string): GameState {
  const s = newGame({ hq: ["greasing-the-palm"], corpIdentity: PLAIN_ID });
  putCard(s, defId, "corp:hq", { id: HIDDEN });
  setZone(s, "corp:hq", ["greasing-the-palm-1", HIDDEN]);
  return hostStep(s, {
    type: "play_operation",
    cardId: "greasing-the-palm-1",
  });
}

// ---------------------------------------------------------------------------
// Team Sponsorship: installed and rezzed, then an agenda is scored.

/**
 * HQ is Team Sponsorship, Hostile Takeover and `defId` (as `hidden-card`),
 * and R&D six Hedge Funds (operations, so the Corp's draws add nothing
 * installable). The Corp installs and rezzes Team Sponsorship, then installs,
 * advances and scores Hostile Takeover; Team Sponsorship's ability opens.
 */
function scoreWithSponsorship(defId: string): GameState {
  let s = newGame({
    hq: ["team-sponsorship", "hostile-takeover"],
    corpIdentity: PLAIN_ID,
  });
  putCard(s, defId, "corp:hq", { id: HIDDEN });
  setZone(s, "corp:hq", ["team-sponsorship-1", "hostile-takeover-1", HIDDEN]);
  const rd = Array.from(
    { length: 6 },
    () => putCard(s, OPERATION, "corp:rd").id,
  );
  setZone(s, "corp:rd", rd);
  s = corpInstall(s, "team-sponsorship-1", "new");
  s = rez(s, "team-sponsorship-1");
  s = installAndScore(s, "hostile-takeover-1");
  if (!s.pendingChoice) {
    throw new Error(`Team Sponsorship opened no choice (${s.timingKey})`);
  }
  return s;
}

// ---------------------------------------------------------------------------
// Vaporframe Fabricator: installed and rezzed, its click ability used.

/** HQ is Vaporframe Fabricator and `defId` (as `hidden-card`); the Corp uses its ability. */
function useVaporframe(defId: string): GameState {
  let s = newGame({ hq: ["vaporframe-fabricator"], corpIdentity: PLAIN_ID });
  putCard(s, defId, "corp:hq", { id: HIDDEN });
  setZone(s, "corp:hq", ["vaporframe-fabricator-1", HIDDEN]);
  s = corpInstall(s, "vaporframe-fabricator-1", "new");
  s = toCorpAction(rez(s, "vaporframe-fabricator-1"));
  const ability = legalActions(s).find(
    (a) =>
      a.type === "use_paid_ability" && a.cardId === "vaporframe-fabricator-1",
  );
  if (!ability)
    throw new Error("Vaporframe Fabricator's ability is not listed");
  return hostStep(s, ability);
}

describe("E1: the destination prompt of an install from HQ by an ability is the same to the Runner and a spectator whatever the hidden card is (CR 8.5.2, 8.5.2b, 8.5.2c, 10.2.2a, 10.2.2b)", () => {
  it("control: with no remote server, the Corp's own destination prompt offers an asset or agenda only a new remote, and an upgrade the central roots too (CR 8.5.2b, 8.5.2c)", () => {
    const [asset, agenda, upgrade] = [ASSET, AGENDA, UPGRADE].map((d) =>
      choose(playGreasing(d), HIDDEN),
    );
    expectSamePoint([asset!, agenda!, upgrade!]);
    expect(corpOptions(asset!)).toHaveLength(1);
    expect(corpOptions(agenda!)).toHaveLength(1);
    expect(corpOptions(upgrade!).length).toBeGreaterThan(1);
  });

  for (const viewer of NOT_HIDING) {
    it(`Greasing the Palm with no remote server: the ${viewer} sees the same card pick and the same destination prompt for an asset, an agenda and an upgrade, though only the upgrade has more than one legal destination`, () => {
      const picks = [ASSET, AGENDA, UPGRADE].map(playGreasing);
      expectSamePoint(picks);
      expectSameViews(picks, viewer);

      const destinations = picks.map((s) => choose(s, HIDDEN));
      expectSamePoint(destinations);
      expectSameViews(destinations, viewer);
    });

    it(`Greasing the Palm: once the card is installed facedown in a new remote, the ${viewer} sees the same game for an asset, an agenda and an upgrade (CR 8.5.2)`, () => {
      const done = [ASSET, AGENDA, UPGRADE].map((d) =>
        choose(choose(playGreasing(d), HIDDEN), "new_remote"),
      );
      for (const s of done) {
        expect(s.pendingChoice).toBeFalsy();
        expect(s.cards[HIDDEN]?.zone).toBe(done[0]!.cards[HIDDEN]?.zone);
        expect(s.cards[HIDDEN]?.zone).toMatch(/^server:remote-\d+:root$/);
      }
      expectSameViews(done, viewer);
    });

    it(`Team Sponsorship after a score: the ${viewer} sees the same card pick and the same destination prompt for an asset, an agenda and an upgrade`, () => {
      const picks = [ASSET, AGENDA, UPGRADE].map(scoreWithSponsorship);
      expectSamePoint(picks);
      expectSameViews(picks, viewer);

      const destinations = picks.map((s) => choose(s, HIDDEN));
      expectSamePoint(destinations);
      expectSameViews(destinations, viewer);
    });
  }

  it("control: Team Sponsorship's destination prompt, in the Corp's own view, differs between an asset and an upgrade (CR 8.5.2b, 8.5.2c)", () => {
    const asset = choose(scoreWithSponsorship(ASSET), HIDDEN);
    const upgrade = choose(scoreWithSponsorship(UPGRADE), HIDDEN);
    expectSamePoint([asset, upgrade]);
    expect(corpOptions(upgrade).length).toBeGreaterThan(
      corpOptions(asset).length,
    );
  });
});

describe("E2: whether a pick opens for an install from HQ does not tell the Runner or a spectator whether HQ holds a card that can be installed (CR 8.5.1, 10.2.2a, 10.2.2b)", () => {
  it("control: in the Corp's own view, the pick offers the asset in HQ, and offers no card when HQ holds only operations (CR 8.5.1)", () => {
    for (const open of [playGreasing, scoreWithSponsorship, useVaporframe]) {
      const operation = open(OPERATION);
      const asset = open(ASSET);
      expectSamePoint([operation, asset]);
      expect(corpOptions(asset).some((id) => id.includes(HIDDEN))).toBe(true);
      expect(corpOptions(operation).some((id) => id.includes(HIDDEN))).toBe(
        false,
      );
    }
  });

  for (const viewer of NOT_HIDING) {
    it(`Greasing the Palm (optional): the ${viewer} sees the same game when HQ holds only operations as when it holds an asset the Corp declines to install, at the pick and after it`, () => {
      const operation = playGreasing(OPERATION);
      const asset = playGreasing(ASSET);
      expectSamePoint([operation, asset]);
      expectSameViews([operation, asset], viewer);

      const after = [operation, asset].map((s) => choose(s, "done"));
      for (const s of after) expect(s.cards[HIDDEN]?.zone).toBe("corp:hq");
      expect(after[0]!.timingKey).toBe(after[1]!.timingKey);
      expectSameViews(after, viewer);
    });

    it(`Team Sponsorship (optional, Archives or HQ, Archives empty): the ${viewer} sees the same game when HQ holds only operations as when it holds an asset the Corp declines to install, at the pick and after it`, () => {
      const operation = scoreWithSponsorship(OPERATION);
      const asset = scoreWithSponsorship(ASSET);
      expectSamePoint([operation, asset]);
      expectSameViews([operation, asset], viewer);

      const after = [operation, asset].map((s) => choose(s, "done"));
      for (const s of after) expect(s.cards[HIDDEN]?.zone).toBe("corp:hq");
      expect(after[0]!.timingKey).toBe(after[1]!.timingKey);
      expectSameViews(after, viewer);
    });

    it(`Vaporframe Fabricator (required): the ${viewer} sees the same pick when HQ holds only operations as when it holds an asset`, () => {
      const operation = useVaporframe(OPERATION);
      const asset = useVaporframe(ASSET);
      expectSamePoint([operation, asset]);
      expectSameViews([operation, asset], viewer);
    });
  }
});
