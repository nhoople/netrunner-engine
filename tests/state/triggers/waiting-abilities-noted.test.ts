/**
 * What waits once a trigger condition is met, before the next checkpoint
 * resolves it (CR 9.6.5, 10.3.1a): which card's ability it is, who controls
 * it, whether it must resolve, and what it will do. Each case meets the
 * condition directly, so the checkpoint has not run yet.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  onAccessFinishedWithoutStealOrTrash,
  rememberAccessLeft,
} from "../../../src/state/access/accessEnded.js";
import {
  accessCard,
  noteAccessedCardFollowed,
} from "../../../src/state/access/accessCard.js";
import { accessedCardMoved } from "../../../src/state/access/movedDuringAccess.js";
import { onCorpDrew } from "../../../src/state/cardFlags/staticFlags.js";
import { noteTargetedMarketing } from "../../../src/state/continuous/currents.js";
import { suppressAbilities } from "../../../src/state/continuous/lingeringEffects.js";
import { noteCorpSpentAgendaCounters } from "../../../src/state/keywordsAndCredits/costs.js";
import { gainCredits } from "../../../src/state/keywordsAndCredits/gainCredits.js";
import { noteOutOfFactionRezOrPlay } from "../../../src/state/triggers/outOfFactionHooks.js";
import {
  act,
  corpInstall,
  newGame,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { moveCard } from "../../../src/state/zones.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The abilities waiting for the next checkpoint. */
const waiting = (s: GameState) =>
  (s.turn.inlineConditionalPending ?? []).map(
    ({ cardId, controller, mandatory }) => ({ cardId, controller, mandatory }),
  );
const effects = (s: GameState) =>
  (s.turn.inlineConditionalPending ?? []).map((p) => p.effect);

describe("Indian Union Stock Exchange: a rez or play out of faction (CR 9.6.5)", () => {
  const EXCHANGE = "indian-union-stock-exchange-1";
  function exchange(corpIdentity: string, rezzed = true): GameState {
    const s = corpInstall(
      newGame({ corpIdentity, hq: ["indian-union-stock-exchange"] }),
      EXCHANGE,
      "new",
    );
    s.cards[EXCHANGE]!.rezzed = rezzed;
    return s;
  }
  const HB = "haas-bioroid-engineering-the-future";

  it("the Corp's gain of 1 waits, and is not optional", () => {
    const s = exchange(HB);
    const { id } = putCard(s, "ice-wall", "corp:hq");
    noteOutOfFactionRezOrPlay(s, id);
    expect(waiting(s)).toEqual([
      { cardId: EXCHANGE, controller: "corp", mandatory: true },
    ]);
    expect(effects(s)).toEqual([
      expect.objectContaining({
        action: expect.objectContaining({ kind: "gain_credits", amount: 1 }),
      }),
    ]);
  });

  it("nothing waits for a card of the identity's faction, or with the exchange unrezzed", () => {
    const own = exchange(HB);
    noteOutOfFactionRezOrPlay(
      own,
      putCard(own, "adonis-campaign", "corp:hq").id,
    );
    expect(waiting(own)).toEqual([]);

    const facedown = exchange(HB, false);
    noteOutOfFactionRezOrPlay(
      facedown,
      putCard(facedown, "ice-wall", "corp:hq").id,
    );
    expect(waiting(facedown)).toEqual([]);
  });

  it("a neutral card is out of faction for a neutral identity too: neither is in a faction", () => {
    const s = exchange("the-syndicate-profit-over-principle");
    noteOutOfFactionRezOrPlay(s, putCard(s, "hedge-fund", "corp:hq").id);
    expect(waiting(s)).toHaveLength(1);
  });
});

describe("System Outage: a Corp draw that is not the first of the turn (CR 9.3.2b)", () => {
  it("the Runner's ability waits, and is not optional", () => {
    const s = newGame();
    const { id } = putCard(s, "system-outage", "runner:play-area");
    s.turn.corpDrawsThisTurn = 1;
    onCorpDrew(s);
    expect(waiting(s)).toEqual([
      { cardId: id, controller: "runner", mandatory: true },
    ]);
  });

  it("blanked, it has no ability to meet a condition (CR 9.1.8)", () => {
    const s = newGame();
    const { id } = putCard(s, "system-outage", "runner:play-area");
    suppressAbilities(s, id);
    s.turn.corpDrawsThisTurn = 1;
    onCorpDrew(s);
    expect(waiting(s)).toEqual([]);
  });

  it("another current of the Runner's has nothing waiting", () => {
    const s = newGame();
    putCard(s, "freedom-through-equality", "runner:play-area");
    s.turn.corpDrawsThisTurn = 1;
    onCorpDrew(s);
    expect(waiting(s)).toEqual([]);
  });
});

describe("Targeted Marketing: the Runner plays or installs the named card (CR 3.5.1b)", () => {
  it("the Corp's gain of 10 waits, and is not optional", () => {
    const s = newGame({ grip: ["sure-gamble"] });
    const current = putCard(s, "targeted-marketing", "corp:play-area");
    current.faceup = true;
    current.namedCardDefId = s.cards["sure-gamble-1"]!.defId;
    noteTargetedMarketing(s, "sure-gamble-1", "plays");
    expect(waiting(s)).toEqual([
      { cardId: current.id, controller: "corp", mandatory: true },
    ]);
    expect(effects(s)).toEqual([
      expect.objectContaining({
        action: expect.objectContaining({ kind: "gain_credits", amount: 10 }),
      }),
    ]);
  });
});

describe("an access that ends without a steal or a trash (CR 7.2.4)", () => {
  function accessing(): GameState {
    let s = toRunnerAction(newGame({ hq: ["pad-campaign", "hedge-fund"] }));
    putCard(s, "maw", "runner:installed");
    putCard(s, "aeneas-informant", "runner:installed");
    s = act(s, { type: "basic_run", serverId: "hq" });
    return s;
  }

  it("MaW and Aeneas Informant are the Runner's, and each waits as an ability that resolves", () => {
    const s = accessing();
    onAccessFinishedWithoutStealOrTrash(s, "pad-campaign-1");
    expect(waiting(s)).toEqual([
      { cardId: "maw-1", controller: "runner", mandatory: true },
      { cardId: "aeneas-informant-1", controller: "runner", mandatory: true },
    ]);
  });

  it("Aeneas Informant does not wait for a faceup card with no trash cost: every seat sees it has none (CR 10.2.2b)", () => {
    let s = newGame({ hq: ["hostile-takeover"] });
    s = toRunnerAction(corpInstall(s, "hostile-takeover-1", "new"));
    putCard(s, "aeneas-informant", "runner:installed");
    s = act(s, {
      type: "basic_run",
      serverId: serverOf(s, "hostile-takeover-1"),
    });
    onAccessFinishedWithoutStealOrTrash(s, "hostile-takeover-1");
    // Facedown, the Runner is asked whatever it is.
    expect(waiting(s)).toHaveLength(1);
    s.turn.inlineConditionalPending = [];
    s.cards["hostile-takeover-1"]!.faceup = true;
    onAccessFinishedWithoutStealOrTrash(s, "hostile-takeover-1");
    expect(waiting(s)).toEqual([]);
  });

  it("where the Corp installed an accessed card is not where its access began (CR 7.3.1a)", () => {
    const s = accessing();
    const { id } = putCard(s, "pad-campaign", "corp:archives");
    expect(accessCard(s, id).ok).toBe(true);
    // Since installed by the Corp, which the Runner could follow.
    moveCard(s, id, "corp:hq");
    noteAccessedCardFollowed(s, id);
    rememberAccessLeft(s, id);
    expect(s.run!.accessLeftCardId).toBeUndefined();
    // The card is in HQ now, and its access began in Archives: it has moved.
    expect(accessedCardMoved(s, id)).toBe(true);
  });
});

describe("the Corp gains credits through a card ability (CR 1.10.3a)", () => {
  const ZWICKY = "the-zwicky-group-invisible-hands";
  const stored = (s: GameState) =>
    (s.turn.storedConditionalPending ?? []).map(
      ({ cardId, controller, mandatory }) => ({
        cardId,
        controller,
        mandatory,
      }),
    );

  it("PAD Tap: the Runner's ability waits, as one they may decline", () => {
    const s = newGame();
    const { id } = putCard(s, "pad-tap", "runner:installed");
    gainCredits(s, "corp", 1, s.corp.identityId);
    expect(waiting(s)).toEqual([
      { cardId: id, controller: "runner", mandatory: false },
    ]);
  });

  it("PAD Tap does not see the Runner's own gain, nor the Corp's basic action", () => {
    const s = newGame();
    const { id } = putCard(s, "pad-tap", "runner:installed");
    gainCredits(s, "runner", 1, id);
    gainCredits(s, "corp", 1, null);
    expect(waiting(s)).toEqual([]);
    expect(s.turn.corpAbilityCreditGains ?? 0).toBe(0);
  });

  it("NASX: the Corp's ability waits for each gain, as one they may decline", () => {
    const s = corpInstall(newGame({ hq: ["nasx"] }), "nasx-1", "new");
    s.cards["nasx-1"]!.rezzed = true;
    gainCredits(s, "corp", 2, s.corp.identityId);
    gainCredits(s, "corp", 2, s.corp.identityId);
    const nasx = { cardId: "nasx-1", controller: "corp", mandatory: false };
    expect(waiting(s)).toEqual([nasx, nasx]);
  });

  it("The Zwicky Group: its ability waits once a turn, at the first gain from an agenda or operation", () => {
    const s = newGame({ corpIdentity: ZWICKY, hq: ["hedge-fund"] });
    gainCredits(s, "corp", 1, s.corp.identityId);
    expect(stored(s)).toEqual([]);
    gainCredits(s, "corp", 4, "hedge-fund-1");
    const zwicky = {
      cardId: s.corp.identityId,
      controller: "corp",
      mandatory: true,
    };
    expect(stored(s)).toEqual([zwicky]);
    s.turn.storedConditionalPending = [];
    gainCredits(s, "corp", 4, "hedge-fund-1");
    expect(stored(s)).toEqual([]);
  });

  it("with another identity nothing waits after an operation's gain", () => {
    const s = newGame({ hq: ["hedge-fund"] });
    gainCredits(s, "corp", 4, "hedge-fund-1");
    expect(stored(s)).toEqual([]);
  });

  it("Mark Yale: 1 credit for each agenda counter spent, so 2 for 2", () => {
    const s = corpInstall(newGame({ hq: ["mark-yale"] }), "mark-yale-1", "new");
    s.cards["mark-yale-1"]!.rezzed = true;
    const before = s.corp.credits;
    noteCorpSpentAgendaCounters(s, 2);
    expect(s.corp.credits).toBe(before + 2);
  });
});
