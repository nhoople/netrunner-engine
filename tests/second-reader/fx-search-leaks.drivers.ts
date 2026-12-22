/**
 * Second reader, FX-search-leaks: one driver per case in
 * `fx-search-leaks.json`. Optional searches of a deck (Eminent Domain, Off
 * the Books, Logos, Ob Superheavy Logistics) and Titanium Ribs' choice of
 * the grip cards damage trashes. A driver builds the position by legal
 * moves where it can (tests/helpers/game.ts), plays the listed steps and
 * reports what the engine did. It does not say what should happen.
 *
 * The batch's own keys (each explained in its `why`):
 * - `sees(<seat>,<zone>)`: the distinct titles, sorted, of the cards in that
 *   zone the seat's own view (`engineIdView`) names: in a hand it may read,
 *   in the options of the open choice, or anywhere else in the view when no
 *   card outside the zone has the same title.
 * - `sameView(<seat>,<step>,<step>)`: whether the seat's public view is the
 *   same at both steps.
 * - `shuffled(<deck>)`: whether the cards still in the deck are in another
 *   order than at the step that asked whether to search. `rdOrder`: the titles in R&D, top first.
 * - `corp.rd`, `runner.stack`: how many cards the deck holds.
 * - `legal(<step>)`, `chooser(<step>)`: whether the open choice has the
 *   option the step tries and the engine accepts it; who is asked.
 * - `runnerSees.identity(<title>)`, `corpSees.identity(<title>)`,
 *   `revealedToRunner`, `revealedToCorp`: from the same seat views.
 */
import { getPublicView } from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { checkpointAfterInstruction } from "../../src/legality/checkpoints.js";
import { dealDamage } from "../../src/state/damageAndPrevention/damage.js";
import { trashCard } from "../../src/state/hostingAndTrash/trash.js";
import type { Viewer } from "../../src/state/types/publicView.js";
import type { Side } from "../../src/state/types/shared.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  score,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { engineIdView } from "../helpers/seatView.js";
import { putCard, setZone } from "../helpers/setup.js";
import { atRunnerAction, drive, must } from "../rulings/rulings-helpers.js";
import { accepts } from "./harness.js";
import type { Report } from "./harness.js";
import type { Driver } from "./driving.js";

/** An identity with no ability on scoring or on bad publicity. */
const PLAIN = "weyland-consortium-building-a-better-world";

type Zone = "corp:rd" | "corp:hq" | "runner:stack" | "runner:grip";
type Option = { id: string; label: string };

/** Make `zone` exactly `defs`, first on top, named for the comparison. */
function deal(r: Report, s: GameState, zone: Zone, defs: string[]): void {
  const ids = defs.map(
    (def, i) => putCard(s, def, zone, { id: `dealt-${i}` }).id,
  );
  setZone(s, zone, ids);
  for (const id of ids) {
    const { title } = s.cards[id]!;
    if (r.ids.has(title)) r.duplicates.add(title);
    else r.ids.set(title, id);
  }
}

function zoneIds(s: GameState, zone: string): string[] {
  if (zone === "rd") return s.corp.deck;
  if (zone === "stack") return s.runner.deck;
  return s.runner.hand;
}

function sees(s: GameState, seat: Viewer, zone: string): string[] {
  const view = engineIdView(s, seat);
  const all = JSON.stringify(view);
  const ids = zoneIds(s, zone);
  const outside = new Set(
    Object.values(s.cards)
      .filter((c) => !ids.includes(c.id))
      .map((c) => c.title),
  );
  const hands = [...view.self.hand, ...(view.opponent.revealedHand ?? [])];
  const options = (view.pendingChoice?.options ?? []) as Option[];
  const titles = ids
    .filter((id) => {
      const { title } = s.cards[id]!;
      return (
        hands.includes(id) ||
        options.some((o) => o.id.includes(id) || o.label.includes(title)) ||
        (!outside.has(title) && all.includes(title))
      );
    })
    .map((id) => s.cards[id]!.title);
  return [...new Set(titles)].sort();
}

/** The open choice's first option that `match` accepts. */
function find(s: GameState, match: (o: Option) => boolean): Option | undefined {
  return (s.pendingChoice?.options as Option[] | undefined)?.find(match);
}

const naming = (id: string) => (o: Option) => o.id.includes(id);
/** An option that names none of the zone's cards: finding nothing. */
const namingNone = (s: GameState, zone: string) => (o: Option) =>
  !zoneIds(s, zone).some((id) => o.id.includes(id));
const labelled = (label: RegExp) => (o: Option) => label.test(o.label);
/** An option that names no server: not installing. */
const noServer = (o: Option) => !/hq|rd|archives|remote/i.test(o.id);

function can(s: GameState, match: (o: Option) => boolean): boolean {
  const o = find(s, match);
  return (
    o !== undefined && accepts(s, { type: "choose_option", optionId: o.id })
  );
}

function take(s: GameState, match: (o: Option) => boolean): GameState {
  const o = find(s, match);
  if (!o) {
    throw new Error(
      `no such option: ${JSON.stringify(s.pendingChoice?.options)}`,
    );
  }
  return must(s, { type: "choose_option", optionId: o.id });
}

const chooser = (s: GameState): Side | "none" =>
  s.pendingChoice?.chooser ?? "none";
/** Whether the cards still in the deck are in another order than in `before`. */
const shuffledSince = (deck: string[], before: string[]): boolean =>
  deck.join() !== before.filter((id) => deck.includes(id)).join();
const rdOrder = (s: GameState) => s.corp.deck.map((id) => s.cards[id]!.title);
/** The view names the card by title, or lists it faceup in the heap. */
function identity(s: GameState, seat: Viewer, title: string): boolean {
  const view = engineIdView(s, seat);
  return (
    JSON.stringify(view).includes(title) ||
    view.opponent.discardPileFaceup.some((id) => s.cards[id]!.title === title)
  );
}
const reveals = (s: GameState, seat: Viewer) => engineIdView(s, seat).reveals;
const revealedSince = (s: GameState, seat: Viewer, from: number) =>
  reveals(s, seat)
    .slice(from)
    .flatMap((e) => e.cards.map((c) => c.title ?? "?"));

const SEARCH = labelled(/^search/i);
const DECLINE = labelled(/^do not/i);

/**
 * Eminent Domain installed on turn 1 and advanced three times over two
 * turns; the Corp's 5 credits and R&D are then set directly, and it is
 * scored.
 */
function eminentScored(r: Report): GameState {
  const ED = "eminent-domain-1";
  let s = newGame({ corpIdentity: PLAIN, hq: ["eminent-domain"] });
  s = corpInstall(s, ED, "new");
  s = advance(advance(s, ED), ED);
  s = advance(toCorpAction(endTurn(s)), ED);
  s.corp.credits = 5; // set directly
  deal(r, s, "corp:rd", [
    "hedge-fund",
    "ice-wall",
    "pad-campaign",
    "hedge-fund",
    "hedge-fund",
  ]);
  r.ids.set(s.cards[ED]!.title, ED);
  return score(s, ED);
}
const ICE_WALL = "dealt-1";

const eminentDecline: Driver = (r) => {
  let s = r.snap("score", eminentScored(r));
  const revealed = reveals(s, "runner").length;
  const deck = [...s.corp.deck];
  r.fact("chooser(decline)", chooser(s), "score");
  r.fact("legal(decline)", can(s, DECLINE), "score");
  r.fact("sees(corp,rd)", sees(s, "corp", "rd"), "score");
  r.fact("sees(runner,rd)", sees(s, "runner", "rd"), "score");
  s = r.snap("decline", take(s, DECLINE));
  r.fact("shuffled(R&D)", shuffledSince(s.corp.deck, deck), "decline");
  r.fact("rdOrder", rdOrder(s), "decline");
  r.fact("revealedToRunner", revealedSince(s, "runner", revealed), "decline");
};

const eminentSearch: Driver = (r) => {
  let s = r.snap("score", eminentScored(r));
  const deck = [...s.corp.deck];
  r.fact("legal(search)", can(s, SEARCH), "score");
  s = r.snap("search", take(s, SEARCH));
  r.fact("sees(corp,rd)", sees(s, "corp", "rd"), "search");
  r.fact("sees(runner,rd)", sees(s, "runner", "rd"), "search");
  r.fact("legal(find-nothing)", can(s, namingNone(s, "rd")), "search");
  r.fact(
    "legal(find-hedge-fund)",
    ["dealt-0", "dealt-3", "dealt-4"].some((id) => can(s, naming(id))),
    "search",
  );
  s = r.snap("find-ice-wall", take(s, naming(ICE_WALL)));
  r.fact("shuffled(R&D)", shuffledSince(s.corp.deck, deck), "find-ice-wall");
  r.fact("corp.rd", s.corp.deck.length, "find-ice-wall");
  r.fact(
    "runnerSees.identity(Ice Wall)",
    identity(s, "runner", "Ice Wall"),
    "find-ice-wall",
  );
  r.fact("legal(skip-install)", can(s, noServer), "find-ice-wall");
  s = r.snap("install", take(s, naming("hq")));
  r.fact(
    "runnerSees.identity(Ice Wall)",
    identity(s, "runner", "Ice Wall"),
    "install",
  );
};

/**
 * Off the Books scored on turn 2 with one advancement counter over its
 * requirement; HQ, R&D and the Corp's 5 credits are then set directly and
 * the turn is ended.
 */
const offTheBooks: Driver = (r) => {
  const OTB = "off-the-books-1";
  let s = newGame({ corpIdentity: PLAIN, hq: ["off-the-books"] });
  s = corpInstall(s, OTB, "new");
  s = advance(advance(s, OTB), OTB);
  s = toCorpAction(endTurn(s));
  s = score(advance(advance(s, OTB), OTB), OTB);
  s = act(s, { type: "basic_gain_credit" });
  s.corp.credits = 5; // set directly
  setZone(s, "corp:hq", []);
  deal(r, s, "corp:rd", [
    "hedge-fund",
    "ice-wall",
    "pad-campaign",
    "hedge-fund",
  ]);
  r.ids.set(s.cards[OTB]!.title, OTB);
  s = r.snap("end-discard", drive(s, atRunnerAction));
  const deck = [...s.corp.deck];
  const revealed = reveals(s, "runner").length;
  r.fact("chooser(remove)", chooser(s), "end-discard");
  r.fact("sees(corp,rd)", sees(s, "corp", "rd"), "end-discard");
  s = r.snap("remove", take(s, labelled(/^(remove|search)/i)));
  r.fact("legal(skip-search)", can(s, DECLINE), "remove");
  r.fact("legal(find-nothing)", can(s, namingNone(s, "rd")), "remove");
  r.fact("sees(corp,rd)", sees(s, "corp", "rd"), "remove");
  r.fact("sees(runner,rd)", sees(s, "runner", "rd"), "remove");
  s = r.snap("find-pad", take(s, naming("dealt-2")));
  const KEEP = labelled(/add .*HQ/i);
  r.fact("shuffled(R&D)", shuffledSince(s.corp.deck, deck), "find-pad");
  r.fact("revealedToRunner", revealedSince(s, "runner", revealed), "find-pad");
  r.fact("corp.rd", s.corp.deck.length, "find-pad");
  r.fact("chooser(keep)", chooser(s), "find-pad");
  r.fact("legal(install)", can(s, labelled(/^install/i)), "find-pad");
  r.fact("legal(keep)", can(s, KEEP), "find-pad");
  r.snap("keep", take(s, KEEP));
};

/**
 * Logos installed on turn 1; on turn 2 the Corp installs and advances
 * Hostile Takeover twice. The Corp's 5 credits, the empty grip and the
 * stack are then set directly, and the agenda is scored.
 */
function logosScored(r: Report): GameState {
  const HT = "hostile-takeover-1";
  let s = newGame({
    corpIdentity: PLAIN,
    hq: ["hostile-takeover"],
    grip: ["logos"],
  });
  s = endTurn(runnerInstall(toRunnerAction(s), "logos-1"));
  s = corpInstall(toCorpAction(s), HT, "new");
  s = advance(advance(s, HT), HT);
  s.corp.credits = 5; // set directly
  setZone(s, "runner:grip", []);
  deal(r, s, "runner:stack", [
    "sure-gamble",
    "corroder",
    "diesel",
    "sure-gamble",
    "inside-job",
  ]);
  r.ids.set(s.cards[HT]!.title, HT);
  return score(s, HT);
}

const logosDecline: Driver = (r) => {
  let s = r.snap("score", logosScored(r));
  r.fact("chooser(decline)", chooser(s), "score");
  r.fact("legal(decline)", can(s, DECLINE), "score");
  r.fact("sees(runner,stack)", sees(s, "runner", "stack"), "score");
  s = r.snap("decline", take(s, DECLINE));
  r.fact("runner.stack", s.runner.deck.length, "decline");
  r.fact("sees(corp,stack)", sees(s, "corp", "stack"), "decline");
  r.fact("sees(runner,stack)", sees(s, "runner", "stack"), "decline");
};

const logosSearch: Driver = (r) => {
  let s = r.snap("score", logosScored(r));
  const deck = [...s.runner.deck];
  const revealed = reveals(s, "corp").length;
  r.fact("legal(search)", can(s, SEARCH), "score");
  s = r.snap("search", take(s, SEARCH));
  r.fact("sees(runner,stack)", sees(s, "runner", "stack"), "search");
  r.fact("sees(corp,stack)", sees(s, "corp", "stack"), "search");
  r.fact("legal(find-nothing)", can(s, namingNone(s, "stack")), "search");
  s = r.snap("find-corroder", take(s, naming("dealt-1")));
  r.fact("runner.stack", s.runner.deck.length, "find-corroder");
  r.fact(
    "shuffled(stack)",
    shuffledSince(s.runner.deck, deck),
    "find-corroder",
  );
  r.fact(
    "corpSees.identity(Corroder)",
    identity(s, "corp", "Corroder"),
    "find-corroder",
  );
  r.fact("revealedToCorp", revealedSince(s, "corp", revealed), "find-corroder");
  r.fact("sees(corp,grip)", sees(s, "corp", "grip"), "find-corroder");
};

/**
 * Two PAD Campaigns installed and rezzed on turn 1. R&D and the Corp's 5
 * credits are then set directly. Each is trashed with the engine's own
 * "the Corp trashes this" step and the checkpoint after it, so that no
 * other card reaches Archives.
 */
const obTwice: Driver = (r) => {
  const pads = ["pad-campaign-1", "pad-campaign-2"] as const;
  let s = newGame({
    corpIdentity: "ob-superheavy-logistics-extract-export-excel",
    hq: [...pads.map(() => "pad-campaign")],
  });
  for (const pad of pads) s = rez(corpInstall(s, pad, "new"), pad);
  s.corp.credits = 5; // set directly
  setZone(s, "corp:archives", []);
  deal(r, s, "corp:rd", [
    "hedge-fund",
    "hedge-fund",
    "ice-wall",
    "hedge-fund",
    "hedge-fund",
  ]);
  const trash = (id: string) => {
    trashCard(s, id, { by: "corp" });
    checkpointAfterInstruction(s, "test");
  };
  trash(pads[0]);
  r.snap("trash-1", s);
  r.fact("legal(decline-1)", can(s, DECLINE), "trash-1");
  r.fact("sees(corp,rd)", sees(s, "corp", "rd"), "trash-1");
  const deck = [...s.corp.deck];
  s = r.snap("decline-1", take(s, DECLINE));
  r.fact("shuffled(R&D)", shuffledSince(s.corp.deck, deck), "decline-1");
  r.fact("rdOrder", rdOrder(s), "decline-1");
  trash(pads[1]);
  r.snap("trash-2", s);
  r.fact("legal(search-2)", can(s, SEARCH), "trash-2");
  r.fact("chooser(search-2)", chooser(s), "trash-2");
  s = r.snap("search-2", take(s, SEARCH));
  r.fact("sees(corp,rd)", sees(s, "corp", "rd"), "search-2");
  r.fact("sees(runner,rd)", sees(s, "runner", "rd"), "search-2");
  r.fact(
    "legal(find-hedge-fund)",
    ["dealt-0", "dealt-1", "dealt-3", "dealt-4"].some((id) =>
      can(s, naming(id)),
    ),
    "search-2",
  );
  r.fact("legal(find-nothing)", can(s, namingNone(s, "rd")), "search-2");
  s = r.snap("find-ice-wall", take(s, naming("dealt-2")));
  r.fact("shuffled(R&D)", shuffledSince(s.corp.deck, deck), "find-ice-wall");
  r.fact("corp.rd", s.corp.deck.length, "find-ice-wall");
  r.snap("install", take(s, naming("hq")));
};

/**
 * Titanium Ribs installed on turn 1 (its own 2 damage taken from filler).
 * The grip, the empty heap and the tags are then set directly, and the
 * Runner takes 1 net damage.
 */
function ribsDamage(
  r: Report,
  grip: string[],
  corpIdentity = PLAIN,
  tags = 0,
): GameState {
  let s = newGame({ grip: ["titanium-ribs"], corpIdentity });
  s = toRunnerAction(s);
  setZone(s, "runner:grip", [
    "titanium-ribs-1",
    ...["early-0", "early-1", "early-2"].map(
      (id) => putCard(s, "easy-mark", "runner:grip", { id }).id,
    ),
  ]);
  s = runnerInstall(s, "titanium-ribs-1");
  while (s.pendingChoice) s = take(s, () => true);
  setZone(s, "runner:heap", []);
  s.runner.tags = tags; // set directly
  deal(r, s, "runner:grip", grip);
  dealDamage(s, "net", 1, s.corp.identityId);
  return s;
}

function gripViews(r: Report, s: GameState, label: string, seats: Viewer[]) {
  for (const seat of seats) {
    r.fact(`sees(${seat},grip)`, sees(s, seat, "grip"), label);
  }
}

const ribsHidden: Driver = (r) => {
  let same = r.snap(
    "damage-same",
    ribsDamage(r, ["sure-gamble", "sure-gamble", "sure-gamble"]),
  );
  // The two games are compared by title only in the mixed one.
  r.ids.clear();
  r.duplicates.clear();
  let mixed = r.snap(
    "damage-mixed",
    ribsDamage(r, ["sure-gamble", "diesel", "corroder"]),
  );
  r.fact("chooser(choose-same)", chooser(same), "damage-same");
  r.fact("chooser(choose-mixed)", chooser(mixed), "damage-mixed");
  gripViews(r, same, "damage-same", ["runner", "corp", "spectator"]);
  gripViews(r, mixed, "damage-mixed", ["runner", "corp", "spectator"]);
  for (const seat of ["corp", "spectator"] as const) {
    r.fact(
      `sameView(${seat},damage-same,damage-mixed)`,
      JSON.stringify(getPublicView(same, seat)) ===
        JSON.stringify(getPublicView(mixed, seat)),
      "damage-mixed",
    );
  }
  same = r.snap("choose-same", take(same, naming("dealt-1")));
  gripViews(r, same, "choose-same", ["corp"]);
  mixed = r.snap("choose-mixed", take(mixed, naming("dealt-1")));
  gripViews(r, mixed, "choose-mixed", ["corp"]);
  r.fact(
    "corpSees.identity(Diesel)",
    identity(mixed, "corp", "Diesel"),
    "choose-mixed",
  );
};

const ribsRevealed: Driver = (r) => {
  let s = r.snap(
    "damage",
    ribsDamage(
      r,
      ["sure-gamble", "diesel", "corroder"],
      "harishchandra-ent-where-youre-the-star",
      1,
    ),
  );
  r.fact("chooser(choose)", chooser(s), "damage");
  gripViews(r, s, "damage", ["runner", "corp", "spectator"]);
  s = r.snap("choose", take(s, naming("dealt-1")));
  gripViews(r, s, "choose", ["corp"]);
  r.fact("corpSees.identity(Diesel)", identity(s, "corp", "Diesel"), "choose");
};

export const drivers: Record<string, Driver> = {
  "9.6.9-eminent-domain-decline-search": eminentDecline,
  "8.7.2d-eminent-domain-search-must-find": eminentSearch,
  "8.7.2d-off-the-books-search-reveal": offTheBooks,
  "9.6.9c-logos-decline-search": logosDecline,
  "8.7.2d-logos-search-must-find": logosSearch,
  "9.3.6g-ob-superheavy-declined-then-search": obTwice,
  "10.2.2a-titanium-ribs-same-or-mixed-grip": ribsHidden,
  "10.2.3b-titanium-ribs-grip-revealed": ribsRevealed,
};
