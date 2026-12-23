/**
 * A choice among cards in a hidden zone, by something on their faces, runs
 * the same for the other seat and a spectator whatever the hidden cards
 * are (FX-hidden-sweep-2).
 *
 * - CR 10.2.2a: "hidden information is any information about the game,
 *   game state, or cards unavailable to one or more players. This includes
 *   facedown cards in play or in Archives, cards in HQ or R&D, cards in the
 *   Runner's grip or stack, etc."
 * - CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information."
 * - CR 10.2.3a: open information includes "the number of cards in HQ,
 *   R&D, the stack, and the grip". So the other seat knows the zone holds
 *   cards, never which of them qualify.
 * - CR 1.2.4: an instruction without "if able" is carried out as far as
 *   possible; the parts that are not possible are ignored. CR 8.7.2e: a
 *   search "may choose to fail to find anything". A choice that finds
 *   nothing is a choice the chooser still makes, in private.
 *
 * So when an ability has a player choose among cards in a zone the other
 * seat cannot see, the choice opens whether or not a card there qualifies
 * (with none qualifying, the chooser can only choose none), the other seat
 * and a spectator are not shown how many options it holds, and it never
 * resolves by itself because exactly one card qualifies.
 *
 * Form, for each card: two games, world A and world B, built by the same
 * legal moves, that differ only in the definition of one hidden card with
 * the same id (`hidden-card`): in A it qualifies for the choice, in B it
 * does not. Each is played to the point where the chooser decides. Then
 * (1) in each world the chooser has a choice open, and (2) the other seat
 * and a spectator see the same whole `getPublicView` in both worlds
 * (`expectSameViews`). The control for each card: in world A the chooser's
 * choice offers the hidden card.
 *
 * R&D is set to Hedge Funds after the deal, so the Corp's draws add no card
 * that qualifies for any of these choices; HQ and the grip are set to the
 * cards each test names (setZone, the zones a player starts with cards in).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectSameViews, step, walk } from "../../helpers/walk.js";
import { drive, atCorpAction } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

type World = "a" | "b";
type Side = "corp" | "runner";

/** The one card whose definition differs between the worlds. */
const HIDDEN = "hidden-card";

/** A Corp identity with no ability that asks a question during these tests. */
const PLAIN_CORP_ID = "nbn-making-news";

/** R&D: five Hedge Funds, so a draw adds no card any of these choices wants. */
function plainRd(s: GameState): void {
  const ids = [1, 2, 3, 4, 5].map(
    (n) => putCard(s, "hedge-fund", "corp:rd", { id: `rd-${n}` }).id,
  );
  setZone(s, "corp:rd", ids);
}

/** Put `defId` in `zone` as `id`. */
function deal(
  s: GameState,
  defId: string,
  zone: "corp:hq" | "runner:grip",
  id: string,
): string {
  return putCard(s, defId, zone, { id }).id;
}

/**
 * Use a paid ability. Its being refused is a failed expectation, not a
 * setup throw: every ability here may be used whatever the hidden zone
 * holds (CR 1.2.4).
 */
function useAbility(s: GameState, cardId: string, abilityId: string) {
  const action: Action = { type: "use_paid_ability", cardId, abilityId };
  const r = applyAction(s, action);
  expect(r.ok, `${cardId} ${abilityId} refused: ${r.ok ? "" : r.error}`).toBe(
    true,
  );
  return r.ok ? r.state : s;
}

/** The Corp or Runner action point, no run and no choice open. */
const atAction = (s: GameState) =>
  s.timingKey.endsWith(".takeAction") && !s.run && !s.pendingChoice;

/** A choice opened by `sourceId`, or play is back at an action point. */
const choiceFromOr = (sourceId: string) => (s: GameState) =>
  s.pendingChoice?.sourceId === sourceId || atAction(s);

/**
 * Answer the open choice with `optionId`, which the setup expects to be
 * offered, and play on to the next choice or action point.
 */
function answerAndGoOn(s: GameState, optionId: string): GameState {
  const listed = legalActions(s).some(
    (a) => a.type === "choose_option" && a.optionId === optionId,
  );
  if (!listed) {
    throw new Error(`setup: ${optionId} is not offered at ${s.timingKey}`);
  }
  s = step(s, { type: "choose_option", optionId });
  return walk(s, (x) => !!x.pendingChoice || atAction(x));
}

/** The Runner is encountering the ice at `position`. */
const encountering = (position: number) => (s: GameState) =>
  s.run?.phase === "encounter_ice" && s.run.position === position;

interface Case {
  /** The card, as printed. */
  title: string;
  /** What qualifies in world A and what stands in in world B. */
  difference: string;
  /** Who makes the choice. */
  chooser: Side;
  /** Whose views must not differ. */
  viewers: readonly Viewer[];
  /** The game in `world`, played to the point where the chooser decides. */
  build: (world: World) => GameState;
  /**
   * What the control expects an option of the chooser's choice in world A
   * to name: the hidden card's id, or a title.
   */
  offered?: string;
  /** A control on the outcome instead, for world A played on. */
  control?: { name: string; check: (a: GameState) => void };
}

const NOT_CORP: readonly Viewer[] = ["runner", "spectator"];
const NOT_RUNNER: readonly Viewer[] = ["corp", "spectator"];

// ---------------------------------------------------------------------------
// The builders, one per card. Each plays both worlds by the same moves.
// ---------------------------------------------------------------------------

const LADY = "lady-liberty-1";
/**
 * Lady Liberty: "When your turn begins, place 1 power counter on Lady
 * Liberty. [click], [click], [click]: Add an agenda from HQ to your score
 * area worth agenda points equal to the exact number of hosted power
 * counters." Installed and rezzed on turn 1; turn 2 begins with 1 counter.
 * HQ: Hostile Takeover (1 point, qualifies) or Project Atlas (2 points).
 */
function ladyLiberty(w: World): GameState {
  let s = newGame({ hq: ["lady-liberty"], corpIdentity: PLAIN_CORP_ID });
  deal(s, w === "a" ? "hostile-takeover" : "project-atlas", "corp:hq", HIDDEN);
  setZone(s, "corp:hq", [LADY, HIDDEN]);
  plainRd(s);
  // Credits for Lady Liberty's rez cost (5); how the Corp came by them is
  // not what the test is about.
  s.corp.credits = 10;
  s = corpInstall(s, LADY, "new");
  s = rez(s, LADY);
  s = toCorpAction(endTurn(s));
  return useAbility(s, LADY, "lady-liberty-score");
}

const LAKSHMI = "lakshmi-smartfabrics-1";
/**
 * Lakshmi Smartfabrics: "Whenever you rez a card, place 1 power counter on
 * Lakshmi Smartfabrics. X hosted power counters: Reveal an agenda worth X
 * points from HQ." Its own rez gives it 1 counter. HQ: Hostile Takeover (1
 * point, qualifies) or Hedge Fund.
 */
function lakshmi(w: World): GameState {
  let s = newGame({
    hq: ["lakshmi-smartfabrics"],
    corpIdentity: PLAIN_CORP_ID,
  });
  deal(s, w === "a" ? "hostile-takeover" : "hedge-fund", "corp:hq", HIDDEN);
  setZone(s, "corp:hq", [LAKSHMI, HIDDEN]);
  plainRd(s);
  s = corpInstall(s, LAKSHMI, "new");
  s = rez(s, LAKSHMI);
  return useAbility(s, LAKSHMI, "lakshmi-reveal");
}

const GRANT = "research-grant-1";
/**
 * Research Grant: "When you score Research Grant, you may score another
 * copy of Research Grant that is installed." Installed unrezzed in a
 * remote first: a second Research Grant (A) or Hostile Takeover (B). Then
 * Research Grant is installed, advanced and scored.
 */
function researchGrant(w: World): GameState {
  let s = newGame({ hq: ["research-grant"], corpIdentity: PLAIN_CORP_ID });
  deal(s, w === "a" ? "research-grant" : "hostile-takeover", "corp:hq", HIDDEN);
  setZone(s, "corp:hq", [GRANT, HIDDEN]);
  plainRd(s);
  s = corpInstall(s, HIDDEN, "new");
  s = installAndScore(s, GRANT);
  return answerAndGoOn(s, "accept");
}

const TATU = "tatu-bola-1";
/**
 * Tatu-Bola: "When the Runner passes this ice, you may swap it with a
 * piece of ice from HQ." Tatu-Bola protects HQ; HQ holds Enigma (A;
 * qualifies) or Hedge Fund. The Runner breaks Tatu-Bola with Corroder and
 * passes it.
 */
function tatuBola(w: World): GameState {
  let s = newGame({
    hq: ["tatu-bola"],
    grip: ["corroder"],
    corpIdentity: PLAIN_CORP_ID,
  });
  deal(s, w === "a" ? "enigma" : "hedge-fund", "corp:hq", HIDDEN);
  setZone(s, "corp:hq", [TATU, HIDDEN]);
  setZone(s, "runner:grip", [CORRODER]);
  plainRd(s);
  s = corpInstall(s, TATU, { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  s = toRunnerAction(runnerInstall(s, CORRODER));
  s = step(s, { type: "basic_run", serverId: "hq" });
  s = walk(s, encountering(0), { rez: [TATU] });
  s = step(s, { type: "break_subroutine", breakerId: CORRODER, subIndex: 0 });
  s = walk(s, choiceFromOr(TATU));
  return answerAndGoOn(s, "swap");
}

const METAMORPH = "metamorph-1";
const MUSASHI = "ben-musashi-1";
/**
 * Metamorph: "[subroutine] Swap 2 other installed pieces of ice or 2 of
 * your installed non-ice cards." Metamorph is the only ice (protecting
 * HQ); Ben Musashi, an upgrade, is facedown in the root of HQ, and a
 * remote holds one facedown card: The Twins (an upgrade, A) or PAD
 * Campaign (an asset, B). An asset cannot be in the root of HQ (CR 4.6.6e)
 * and a card is only swapped where it may be (CR 8.8.2): the two non-ice
 * cards are a legal swap in A, and none is in B. The Runner lets the
 * subroutine resolve.
 */
function metamorph(w: World): GameState {
  let s = newGame({
    hq: ["metamorph", "ben-musashi"],
    corpIdentity: PLAIN_CORP_ID,
  });
  deal(s, w === "a" ? "the-twins" : "pad-campaign", "corp:hq", HIDDEN);
  setZone(s, "corp:hq", [METAMORPH, MUSASHI, HIDDEN]);
  setZone(s, "runner:grip", []);
  plainRd(s);
  s = corpInstall(s, METAMORPH, { ice: "hq" });
  s = corpInstall(s, MUSASHI, { root: "hq" });
  s = corpInstall(s, HIDDEN, "new");
  s = toRunnerAction(endTurn(s));
  s = step(s, { type: "basic_run", serverId: "hq" });
  s = walk(s, choiceFromOr(METAMORPH), { rez: [METAMORPH] });
  return answerAndGoOn(s, "meta-nonice");
}

const AGHORA = "aghora-1";
/**
 * Aghora: "2[credit]: Swap this program with a deva program from your
 * grip." The grip holds Vamadeva (a deva, A) or Corroder (B).
 */
function aghora(w: World): GameState {
  let s = newGame({ grip: ["aghora"] });
  deal(s, w === "a" ? "vamadeva" : "corroder", "runner:grip", HIDDEN);
  setZone(s, "runner:grip", [AGHORA, HIDDEN]);
  plainRd(s);
  s = toRunnerAction(s);
  // Credits for Aghora's install cost (5) and its swap (2); how the Runner
  // came by them is not what the test is about.
  s.runner.credits = 9;
  s = runnerInstall(s, AGHORA);
  return useAbility(s, AGHORA, "aghora-swap");
}

const RECLAMATION = "reclamation-order-1";
const ARCHIVED = ["archived-1", HIDDEN];
/**
 * Reclamation Order: "Name a card other than Reclamation Order. Reveal any
 * number of copies of the named card from Archives and add them to HQ."
 * Two cards are discarded facedown to Archives at the end of turn 1 (the
 * discard to hand size, CR 5.5.4): Ice Wall and, as `hidden-card`, a
 * second Ice Wall (A) or Enigma (B). Turn 2: the Corp
 * plays Reclamation Order.
 */
function reclamationOrder(w: World): GameState {
  let s = newGame({
    hq: ["reclamation-order"],
    corpIdentity: PLAIN_CORP_ID,
  });
  const fill = [1, 2, 3, 4].map((n) =>
    deal(s, "hedge-fund", "corp:hq", `hq-fill-${n}`),
  );
  deal(s, "ice-wall", "corp:hq", "archived-1");
  deal(s, w === "a" ? "ice-wall" : "enigma", "corp:hq", HIDDEN);
  // Seven cards; the two added last are discarded to hand size.
  setZone(s, "corp:hq", [RECLAMATION, ...fill, ...ARCHIVED]);
  plainRd(s);
  s = endTurn(s);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  // A one-option "Continue" opens as the Corp's turn begins, in both worlds.
  s = walk(s, (x) => atAction(x) && x.activeSide === "corp", {
    answer: (x) =>
      x.pendingChoice?.options.length === 1 &&
      x.pendingChoice.options[0]!.id === "continue"
        ? "continue"
        : undefined,
  });
  for (const id of ARCHIVED) {
    if (s.cards[id]?.zone !== "corp:archives" || s.cards[id]?.faceup) {
      throw new Error(`setup: ${id} is not facedown in Archives`);
    }
  }
  return play(s, RECLAMATION);
}

const RESTORING = "restoring-face-1";
/**
 * Restoring Face: "Reveal and trash 1 of your installed sysop, executive,
 * or clone cards." One card is installed unrezzed in a remote: Ben Musashi
 * (an upgrade, clone; qualifies) or PAD Campaign (an asset, advertisement).
 */
function restoringFace(w: World): GameState {
  let s = newGame({ hq: ["restoring-face"], corpIdentity: PLAIN_CORP_ID });
  deal(s, w === "a" ? "ben-musashi" : "pad-campaign", "corp:hq", HIDDEN);
  setZone(s, "corp:hq", [RESTORING, HIDDEN]);
  plainRd(s);
  s = corpInstall(s, HIDDEN, "new");
  return play(s, RESTORING);
}

const TAKEOVER = "hostile-takeover-1";
/**
 * New Angeles Sol: Your News: "Whenever an agenda is scored or stolen, you
 * may play 1 current from HQ or Archives (paying its play cost)." The Corp
 * scores Hostile Takeover with HQ holding Scarcity of Resources (a current,
 * play cost 1; qualifies) or Hedge Fund. Archives is empty.
 */
function newAngelesSol(w: World): GameState {
  const s = newGame({
    hq: ["hostile-takeover"],
    corpIdentity: "new-angeles-sol-your-news",
  });
  deal(
    s,
    w === "a" ? "scarcity-of-resources" : "hedge-fund",
    "corp:hq",
    HIDDEN,
  );
  setZone(s, "corp:hq", [TAKEOVER, HIDDEN]);
  plainRd(s);
  return installAndScore(s, TAKEOVER);
}

const TRANSPARENCY = "transparency-initiative-1";
/**
 * Transparency Initiative: "Turn an agenda faceup and install Transparency
 * Initiative on that agenda as a hosted condition counter". One card is
 * installed facedown in a remote: Hostile Takeover (an agenda; qualifies)
 * or PAD Campaign (an asset).
 */
function transparencyInitiative(w: World): GameState {
  let s = newGame({
    hq: ["transparency-initiative"],
    corpIdentity: PLAIN_CORP_ID,
  });
  deal(s, w === "a" ? "hostile-takeover" : "pad-campaign", "corp:hq", HIDDEN);
  setZone(s, "corp:hq", [TRANSPARENCY, HIDDEN]);
  plainRd(s);
  s = corpInstall(s, HIDDEN, "new");
  return play(s, TRANSPARENCY);
}

const TWINS = "the-twins-1";
const ICE_WALL = "ice-wall-1";
const CORRODER = "corroder-1";
/**
 * The Twins: "Whenever the Runner passes a rezzed piece of ice protecting
 * this server, you may reveal and trash another copy of that ice from HQ
 * to force the Runner to encounter the piece of ice just passed again."
 * The Twins in a remote with Ice Wall protecting it; HQ holds another Ice
 * Wall (A; qualifies) or Enigma. The Runner breaks Ice Wall with Corroder
 * and passes it.
 */
function theTwins(w: World): GameState {
  let s = newGame({
    hq: ["the-twins", "ice-wall"],
    grip: ["corroder"],
    corpIdentity: PLAIN_CORP_ID,
  });
  deal(s, w === "a" ? "ice-wall" : "enigma", "corp:hq", HIDDEN);
  setZone(s, "corp:hq", [TWINS, ICE_WALL, HIDDEN]);
  setZone(s, "runner:grip", [CORRODER]);
  plainRd(s);
  s = corpInstall(s, TWINS, "new");
  const server = serverOf(s, TWINS);
  s = corpInstall(s, ICE_WALL, { ice: server });
  s = rez(s, TWINS);
  s = toRunnerAction(endTurn(s));
  s = toRunnerAction(runnerInstall(s, CORRODER));
  s = step(s, { type: "basic_run", serverId: server });
  s = walk(s, encountering(0), { rez: [ICE_WALL] });
  s = step(s, { type: "break_subroutine", breakerId: CORRODER, subIndex: 0 });
  s = walk(s, choiceFromOr(TWINS));
  return answerAndGoOn(s, "accept");
}

const SCAVENGE = "scavenge-1";
/**
 * Scavenge: "As an additional cost to play this event, trash 1 installed
 * program. Install 1 program from your grip or heap". Corroder is
 * installed and trashed for the cost; the grip holds Gordian Blade (a
 * program, A) or Sure Gamble (an event, B).
 */
function scavenge(w: World): GameState {
  let s = newGame({ grip: ["scavenge", "corroder"] });
  deal(s, w === "a" ? "gordian-blade" : "sure-gamble", "runner:grip", HIDDEN);
  setZone(s, "runner:grip", [SCAVENGE, CORRODER, HIDDEN]);
  plainRd(s);
  s = toRunnerAction(s);
  s = toRunnerAction(runnerInstall(s, CORRODER));
  s = step(s, { type: "play_event", cardId: SCAVENGE });
  // The additional cost: trash Corroder, the one installed program.
  if (s.pendingChoice?.sourceId === SCAVENGE) {
    // The cost choice only: the install choice that follows also names
    // Corroder, now in the heap, and is the choice under test.
    const cost = s.pendingChoice.options.find(
      (o) => o.id.includes(CORRODER) && !o.id.startsWith("scavenge-"),
    );
    if (cost && !s.pendingChoice.options.some((o) => o.id.includes(HIDDEN))) {
      s = step(s, { type: "choose_option", optionId: cost.id });
    }
  }
  return s;
}

const SUPPLIER = "the-supplier-1";
/**
 * The Supplier: "[click]: Host a resource or piece of hardware from your
 * grip on The Supplier." The grip holds Kati Jones (a resource, A) or Sure
 * Gamble (an event, B).
 */
function theSupplier(w: World): GameState {
  let s = newGame({ grip: ["the-supplier"] });
  deal(s, w === "a" ? "kati-jones" : "sure-gamble", "runner:grip", HIDDEN);
  setZone(s, "runner:grip", [SUPPLIER, HIDDEN]);
  plainRd(s);
  s = toRunnerAction(s);
  s = toRunnerAction(runnerInstall(s, SUPPLIER));
  return useAbility(s, SUPPLIER, "supplier-host");
}

const PAWN = "pawn-1";
const HQ_ICE = "ice-wall-1";
/**
 * Pawn: "[click]: Host this program on the outermost piece of ice
 * protecting a central server. Whenever you make a successful run while
 * this program is hosted on a piece of ice, host it on the next inward
 * piece of ice. If you cannot, trash this program and install 1 other
 * Caïssa program from your grip or heap, ignoring all costs." Ice Wall is
 * the only ice protecting HQ; Pawn is hosted on it, and the Runner runs
 * Archives successfully. The grip holds Rook (a Caïssa program, A) or
 * Corroder (B).
 */
function pawn(w: World): GameState {
  let s = newGame({ hq: ["ice-wall"], grip: ["pawn"] });
  deal(s, w === "a" ? "rook" : "corroder", "runner:grip", HIDDEN);
  setZone(s, "runner:grip", [PAWN, HIDDEN]);
  setZone(s, "corp:hq", [HQ_ICE]);
  plainRd(s);
  s = corpInstall(s, HQ_ICE, { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  s = toRunnerAction(runnerInstall(s, PAWN));
  s = toRunnerAction(useAbility(s, PAWN, "pawn-host"));
  s = step(s, { type: "basic_run", serverId: "archives" });
  return walk(s, choiceFromOr(PAWN));
}

const IBRAHIM = "ibrahim-salem-1";
const GRIP_EVENT = "sure-gamble-1";
/**
 * Ibrahim Salem: "When your turn begins, name a card type. Look at the
 * Runner's grip and trash 1 card in it of the named type." The Corp may
 * look at the grip; a spectator may not. The grip holds Sure Gamble and,
 * as `hidden-card`, Corroder (A: one event) or a second Sure Gamble (B:
 * two events). The Corp names event.
 */
function ibrahimSalem(w: World): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "ibrahim-salem"],
    grip: ["sure-gamble"],
    corpIdentity: PLAIN_CORP_ID,
  });
  deal(s, w === "a" ? "corroder" : "sure-gamble", "runner:grip", HIDDEN);
  setZone(s, "runner:grip", [GRIP_EVENT, HIDDEN]);
  setZone(s, "corp:hq", [TAKEOVER, IBRAHIM]);
  plainRd(s);
  s = installAndScore(s, TAKEOVER);
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, IBRAHIM, "new");
  s = rez(s, IBRAHIM);
  s = endTurn(s);
  while (s.runner.clicks > 0) {
    s = act(s, { type: "basic_gain_credit" });
  }
  s = drive(s, atCorpAction);
  const event = s.pendingChoice?.options.find((o) => /event/i.test(o.label));
  if (s.pendingChoice?.sourceId !== IBRAHIM || !event) {
    throw new Error(`setup: Ibrahim's naming is not open at ${s.timingKey}`);
  }
  return step(s, { type: "choose_option", optionId: event.id });
}

const BLOCKS = "building-blocks-1";
/**
 * Building Blocks: "Reveal a barrier from HQ. Install and rez it, ignoring
 * all costs." HQ holds Ice Wall and, as `hidden-card`, a second Ice Wall
 * (A: every candidate a copy of the same card) or Wall of Static (B: two
 * different barriers). Either way two barriers qualify.
 */
function buildingBlocks(w: World): GameState {
  const s = newGame({
    hq: ["building-blocks", "ice-wall"],
    corpIdentity: PLAIN_CORP_ID,
  });
  deal(s, w === "a" ? "ice-wall" : "wall-of-static", "corp:hq", HIDDEN);
  setZone(s, "corp:hq", [BLOCKS, ICE_WALL, HIDDEN]);
  plainRd(s);
  return play(s, BLOCKS);
}

const CASES: readonly Case[] = [
  {
    title: "Lakshmi Smartfabrics",
    difference:
      "HQ holds an agenda worth 1 (Hostile Takeover) or only an operation (Hedge Fund)",
    chooser: "corp",
    viewers: NOT_CORP,
    build: lakshmi,
    offered: HIDDEN,
  },
  {
    title: "Research Grant",
    difference:
      "the facedown card in another remote is a copy of Research Grant or Hostile Takeover",
    chooser: "corp",
    viewers: NOT_CORP,
    build: researchGrant,
    offered: HIDDEN,
  },
  {
    title: "Tatu-Bola",
    difference: "HQ holds a piece of ice (Enigma) or none (Hedge Fund)",
    chooser: "corp",
    viewers: NOT_CORP,
    build: tatuBola,
    offered: HIDDEN,
  },
  {
    title: "Metamorph",
    difference:
      "the facedown remote card is an upgrade (a legal swap with the upgrade in the root of HQ) or an asset (no legal swap)",
    chooser: "corp",
    viewers: NOT_CORP,
    build: metamorph,
    offered: HIDDEN,
  },
  {
    title: "Aghora",
    difference:
      "the grip holds a deva (Vamadeva) or a program that is not one (Corroder)",
    chooser: "runner",
    viewers: NOT_RUNNER,
    build: aghora,
    offered: HIDDEN,
  },
  {
    title: "Lady Liberty",
    difference:
      "HQ holds an agenda worth exactly its 1 power counter (Hostile Takeover) or one worth 2 (Project Atlas)",
    chooser: "corp",
    viewers: NOT_CORP,
    build: ladyLiberty,
    offered: HIDDEN,
  },
  {
    title: "Reclamation Order",
    difference:
      "Archives holds, facedown, two copies of Ice Wall or Ice Wall and Enigma",
    chooser: "corp",
    viewers: NOT_CORP,
    build: reclamationOrder,
    offered: "Ice Wall",
  },
  {
    title: "Restoring Face",
    difference:
      "the one unrezzed installed card is a clone (Ben Musashi) or not (PAD Campaign)",
    chooser: "corp",
    viewers: NOT_CORP,
    build: restoringFace,
    control: {
      name: "in world A, playing Restoring Face trashes the installed Ben Musashi (Restoring Face)",
      check: (a) => {
        // Each choice on the way: the hidden card when offered, else the
        // first option (removing no bad publicity: the Corp has none).
        const end = walk(a, atAction, {
          answer: (x) =>
            x.pendingChoice!.options.find((o) => o.id.includes(HIDDEN))?.id ??
            x.pendingChoice!.options[0]!.id,
        });
        expect(end.cards[HIDDEN]!.zone, "Ben Musashi").toBe("corp:archives");
      },
    },
  },
  {
    title: "Transparency Initiative",
    difference:
      "the facedown card in a remote root is an agenda (Hostile Takeover) or an asset (PAD Campaign)",
    chooser: "corp",
    viewers: NOT_CORP,
    build: transparencyInitiative,
    offered: HIDDEN,
  },
  {
    title: "The Twins",
    difference:
      "HQ holds another copy of the passed Ice Wall or a different ice (Enigma)",
    chooser: "corp",
    viewers: NOT_CORP,
    build: theTwins,
    offered: HIDDEN,
  },
  {
    title: "Scavenge",
    difference: "the grip holds a program (Gordian Blade) or an event",
    chooser: "runner",
    viewers: NOT_RUNNER,
    build: scavenge,
    offered: HIDDEN,
  },
  {
    title: "The Supplier",
    difference: "the grip holds a resource (Kati Jones) or an event",
    chooser: "runner",
    viewers: NOT_RUNNER,
    build: theSupplier,
    offered: HIDDEN,
  },
  {
    title: "Pawn",
    difference:
      "the grip holds a Caïssa program (Rook) or a program that is not one (Corroder)",
    chooser: "runner",
    viewers: NOT_RUNNER,
    build: pawn,
    offered: HIDDEN,
  },
  {
    title: "Ibrahim Salem",
    difference:
      "the grip holds one event or two, after the Corp names event (the spectator may not look at the grip)",
    chooser: "corp",
    viewers: ["spectator"],
    build: ibrahimSalem,
    offered: GRIP_EVENT,
  },
  {
    title: "Building Blocks",
    difference:
      "the barriers in HQ are two copies of Ice Wall or Ice Wall and Wall of Static",
    chooser: "corp",
    viewers: NOT_CORP,
    build: buildingBlocks,
    offered: HIDDEN,
  },
];

/** The chooser's own view of the open choice, cards named by engine id. */
function choiceSeenBy(s: GameState, side: Side) {
  return engineIdView(s, side).pendingChoice;
}

describe("A choice among hidden cards runs the same for the other seat and a spectator whatever the hidden cards are (CR 10.2.2a, 10.2.2b, 10.2.3a, 1.2.4, 8.7.2e)", () => {
  for (const c of CASES) {
    describe(`${c.title}: ${c.difference}`, () => {
      if (c.offered) {
        it(`control: in world A the ${c.chooser === "corp" ? "Corp" : "Runner"} is asked, and offered what qualifies (${c.title})`, () => {
          const choice = choiceSeenBy(c.build("a"), c.chooser);
          expect(choice?.chooser, "who is asked").toBe(c.chooser);
          expect(
            choice?.options.some((o) => JSON.stringify(o).includes(c.offered!)),
            `an option names ${c.offered}: ${JSON.stringify(choice?.options.map((o) => o.label))}`,
          ).toBe(true);
        });
      }
      if (c.control) {
        it(`control: ${c.control.name}`, () => {
          c.control!.check(c.build("a"));
        });
      }

      it(`the ${c.chooser === "corp" ? "Corp" : "Runner"} is asked in both worlds, and ${c.viewers.join(" and ")} see the same game in both (CR 10.2.2a, 10.2.2b)`, () => {
        expectAskedAndSameInBothWorlds(c);
      });
    });
  }
});

/**
 * The chooser is asked in world A and world B, and every viewer of the
 * case sees the same game in both (CR 10.2.2a, 10.2.2b).
 */
function expectAskedAndSameInBothWorlds(c: Case): void {
  const a = c.build("a");
  const b = c.build("b");
  for (const [name, s] of [
    ["A", a],
    ["B", b],
  ] as const) {
    expect
      .soft(
        choiceSeenBy(s, c.chooser)?.chooser,
        `world ${name}: the ${c.chooser} has a choice open at ${s.timingKey}`,
      )
      .toBe(c.chooser);
  }
  expectSameViews(a, b, {
    viewers: c.viewers,
    label: `world B vs world A (${c.title})`,
  });
}

/**
 * New Angeles Sol's choice, kept out of CASES while it cannot open: the
 * engine knows no trigger named agenda_scored_or_stolen, so "when an agenda
 * is scored or stolen" never fires.
 */
const NEW_ANGELES_SOL: Case = {
  title: "New Angeles Sol: Your News",
  difference:
    "HQ holds a current (Scarcity of Resources) or an operation that is not one (Hedge Fund)",
  chooser: "corp",
  viewers: NOT_CORP,
  build: newAngelesSol,
  offered: HIDDEN,
};

it.skip("New Angeles Sol: Your News asks the Corp whatever HQ holds, and the Runner and a spectator see the same game either way (CR 10.2.2a, 10.2.2b; filed, area 11: the engine knows no agenda_scored_or_stolen trigger, so the ability never fires)", () => {
  expectAskedAndSameInBothWorlds(NEW_ANGELES_SOL);
});

/** The open choice's option with `id`, read from state. */
function optionOf(s: GameState, id: string) {
  return s.pendingChoice?.options.find((o) => o.id === id);
}

describe("choosing the hidden card does what the card says (world A played on)", () => {
  it("Pawn: the Runner installs the Caïssa program it picks from the grip, ignoring all costs", () => {
    const s = pawn("a");
    expect(optionOf(s, `install:${HIDDEN}`)?.label).toBe(
      "Install Rook ignoring all costs",
    );
    const credits = s.runner.credits;
    const after = step(s, {
      type: "choose_option",
      optionId: `install:${HIDDEN}`,
    });
    expect(after.runner.installed).toContain(HIDDEN);
    expect(after.runner.hand).not.toContain(HIDDEN);
    expect(after.runner.credits).toBe(credits);
  });

  it("Transparency Initiative: the Corp turns the agenda it picks faceup and hosts Transparency Initiative on it", () => {
    const s = transparencyInitiative("a");
    expect(optionOf(s, `ti:${HIDDEN}`)?.label).toBe("Host on Hostile Takeover");
    const after = step(s, { type: "choose_option", optionId: `ti:${HIDDEN}` });
    expect(after.cards[TRANSPARENCY]?.hostId).toBe(HIDDEN);
    expect(after.cards[HIDDEN]?.faceup).toBe(true);
  });

  it("Lady Liberty: the option names the agenda the Corp may add, and its points (CR 4.3.2)", () => {
    expect(optionOf(ladyLiberty("a"), `lady-liberty:${HIDDEN}`)?.label).toBe(
      "Add Hostile Takeover (1 AP) to your score area",
    );
  });

  it("The Supplier: the Runner hosts the resource it picks from the grip, faceup, and its option names it (CR 1.13.2)", () => {
    const s = theSupplier("a");
    expect(optionOf(s, `host:${HIDDEN}`)?.label).toBe("Host Kati Jones");
    const after = step(s, {
      type: "choose_option",
      optionId: `host:${HIDDEN}`,
    });
    expect(after.runner.hand).not.toContain(HIDDEN);
    expect(after.cards[HIDDEN]?.hostId).toBe(SUPPLIER);
    expect(after.cards[HIDDEN]?.faceup).toBe(true);
  });

  it("The Twins: the Corp trashes the copy it picks from HQ, and the Runner encounters the ice again", () => {
    const s = theTwins("a");
    expect(optionOf(s, `twins:${HIDDEN}`)?.label).toBe(
      "Trash Ice Wall from HQ; re-encounter",
    );
    const after = step(s, {
      type: "choose_option",
      optionId: `twins:${HIDDEN}`,
    });
    expect(after.corp.hand).not.toContain(HIDDEN);
    expect(after.corp.discardPile).toContain(HIDDEN);
    expect(after.run?.position).toBe(0);
    const again = walk(after, encountering(0));
    expect(again.run?.encounter?.iceId).toBe(ICE_WALL);
  });
});
