/**
 * Second reader, FX-choice-leaks: one driver per case in
 * `fx-choice-leaks.json`. Subcontract, Pivot, Lakshmi Smartfabrics, London
 * Library, Freelance Coding Contract and Ibrahim Salem, each with a hidden
 * HQ or grip that holds a card the ability can use, or none. A driver builds
 * the position, plays the listed steps and reports. It does not say what
 * should happen.
 *
 * The batch's own keys (each explained in its `why`):
 * - `choice.open`, `choice.chooser`: the open choice after the step, from
 *   engine state.
 * - `offered(<card>)`: an option of the open choice picks that card.
 * - `legal(<step>)`: the step's move is among the legal actions.
 * - `chooser(<step>)`: who is asked at the choice the step answers, reported
 *   at the step and at the step before it.
 * - `revealedTo(<seat>,<card>)`: the seat's view lists a reveal of the card.
 * - `cannotSteal(<card>)`: the turn's no-steal list holds the card.
 * - `view(<seat>).choiceOpen`: the seat's view has an open choice.
 * - `view(<seat>).choiceOptionsShown`: an option of the seat's view of the
 *   choice names one of the case's hidden cards, by id or title.
 * - `view(<seat>).choiceOptionCountShown`: the seat's view lists options
 *   other than the one "Hidden" stand-in the engine shows for a choice whose
 *   size is hidden.
 * - `view(<seat>).sees(<card>)`: the card's title is in the seat's view
 *   where the card now is (a zone, a log line or an option label), or in a
 *   look the seat is still making. Past looks and reveals do not count.
 * - `sameView(<seat>,<case>)`: the seat's whole view after the same step in
 *   the other case is the same text (the cards are dealt with the same ids).
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { Viewer } from "../../src/state/types/publicView.js";
import { engineIdView } from "../helpers/seatView.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  toCorpAction,
} from "../helpers/game.js";
import { putCard, setZone } from "../helpers/setup.js";
import { atCorpAction, drive } from "../rulings/rulings-helpers.js";
import { Report } from "./harness.js";
import { ability, toAction } from "./driving.js";
import type { Driver } from "./driving.js";

const SUBCONTRACT = "subcontract-1";
const PIVOT = "pivot-1";
const LAKSHMI = "lakshmi-smartfabrics-1";
const LIBRARY = "london-library-1";
const FCC = "freelance-coding-contract-1";
const IBRAHIM = "ibrahim-salem-1";

/** What one position gives after each step. */
type Played = {
  /** Cards the case names, by id: the hidden ones and the source. */
  cards: string[];
  /** The hidden HQ or grip cards whose options a seat may not be shown. */
  hidden: string[];
  states: Map<string, GameState>;
  legal: Map<string, boolean>;
  chooser: Map<string, string>;
};

type Step = {
  label: string;
  /** The move, or nothing when it is not offered. */
  move: (s: GameState) => Action | undefined;
  /**
   * The step only answers a choice ("done"): when the engine has already
   * finished without asking, the step leaves the state as it is.
   */
  answersOnly?: boolean;
};

function playOf(cardId: string): Step["move"] {
  return (s) =>
    legalActions(s).find(
      (a) =>
        (a.type === "play_operation" || a.type === "play_event") &&
        a.cardId === cardId,
    );
}

/** The open choice's option that holds `part` in its id or label. */
function pick(part: string, label = ""): Step["move"] {
  return (s) => {
    const option = s.pendingChoice?.options.find(
      (o) => o.id.includes(part) && (o.label ?? "").includes(label),
    );
    if (!option) return undefined;
    return legalActions(s).find(
      (a) => a.type === "choose_option" && a.optionId === option.id,
    );
  };
}

function walk(
  s: GameState,
  steps: Step[],
  cards: string[],
  hidden: string[],
): Played {
  const states = new Map<string, GameState>();
  const legal = new Map<string, boolean>();
  const chooser = new Map<string, string>();
  let before = "";
  for (const step of steps) {
    const move = step.move(s);
    legal.set(step.label, Boolean(move));
    if (s.pendingChoice) {
      chooser.set(step.label, s.pendingChoice.chooser);
      if (before)
        chooser.set(`${step.label}@${before}`, s.pendingChoice.chooser);
    }
    if (!move && step.answersOnly && !s.pendingChoice) {
      states.set(step.label, s);
      before = step.label;
      continue;
    }
    if (!move) break;
    s = act(s, move);
    states.set(step.label, s);
    before = step.label;
  }
  return { cards, hidden, states, legal, chooser };
}

/** Put the named cards in a hand as `<prefix>-1`, `-2`, ... after `first`. */
function deal(
  s: GameState,
  zone: "corp:hq" | "runner:grip",
  prefix: string,
  first: string[],
  defIds: string[],
): string[] {
  const ids = defIds.map(
    (d, i) => putCard(s, d, zone, { id: `${prefix}-${i + 1}` }).id,
  );
  setZone(s, zone, [...first, ...ids]);
  return ids;
}

// Subcontract: Corp's action, 3 clicks, 5 credits, the Runner tagged.
function subcontract(hq: string[], steps: Step[]): Played {
  const s = newGame({ hq: ["subcontract"] });
  const ids = deal(s, "corp:hq", "hq", [SUBCONTRACT], hq);
  s.runner.tags = 1;
  s.corp.clicks = 3;
  s.corp.credits = 5;
  return walk(s, steps, [SUBCONTRACT, ...ids], ids);
}
const SUB_PLAY: Step = { label: "play", move: playOf(SUBCONTRACT) };
const SUB_HEDGE: Step = {
  label: "play-hedge-fund",
  move: pick("hq-1", "Hedge Fund"),
};

// Pivot: Global Food Initiative scored, turn 3, 3 clicks, 2 credits, the
// Hedge Fund in R&D found by the search.
function pivot(hqCard: string): Played {
  let s = newGame({ hq: ["global-food-initiative", "pivot"] });
  s = installAndScore(s, "global-food-initiative-1");
  // The Corp's identity may add a card from Archives on a score: declined.
  s = act(s, { type: "choose_option", optionId: "decline" });
  s = toCorpAction(endTurn(s));
  const [hq1] = deal(s, "corp:hq", "hq", [PIVOT], [hqCard]);
  putCard(s, "hedge-fund", "corp:rd", { id: "rd-1" });
  setZone(s, "corp:rd", ["rd-1"]);
  s.corp.clicks = 3;
  s.corp.credits = 2;
  // One step: play Pivot and find the Hedge Fund.
  const states = new Map<string, GameState>();
  const legal = new Map<string, boolean>();
  const playMove = playOf(PIVOT)(s);
  legal.set("play", Boolean(playMove));
  if (playMove) {
    s = act(s, playMove);
    const find = pick("rd-1")(s);
    if (find) s = act(s, find);
    states.set("play", s);
  }
  return {
    cards: [PIVOT, hq1!, "rd-1"],
    hidden: [hq1!],
    states,
    legal,
    chooser: new Map(),
  };
}

// Lakshmi Smartfabrics: installed unrezzed in a remote, 5 credits.
function lakshmi(hq: string[], picking: boolean): Played {
  let s = newGame({ hq: ["lakshmi-smartfabrics"] });
  const ids = deal(s, "corp:hq", "hq", [LAKSHMI], hq);
  s = corpInstall(s, LAKSHMI, "new");
  s.corp.credits = 5;
  const steps: Step[] = [
    {
      label: "rez",
      move: (x) =>
        legalActions(x).find(
          (a) => a.type === "rez_asset" && a.cardId === LAKSHMI,
        ),
    },
    {
      label: "use",
      move: (x) => ability(x, LAKSHMI, "lakshmi-reveal"),
    },
  ];
  if (picking) steps.push({ label: "pick", move: pick("hq-1") });
  // `rez` is taken at the first window it is legal, as the helper does.
  const states = new Map<string, GameState>();
  s = rez(s, LAKSHMI);
  states.set("rez", s);
  const rest = walk(s, steps.slice(1), [LAKSHMI, ...ids], ids);
  for (const [k, v] of rest.states) states.set(k, v);
  rest.legal.set("rez", true);
  return { ...rest, states };
}

// London Library: installed, the Runner's action, 4 clicks, 5 credits.
function library(grip: string[], picking: boolean): Played {
  let s = newGame({ grip: ["london-library"] });
  const ids = deal(s, "runner:grip", "grip", [LIBRARY], grip);
  // The install leaves a paid ability window open: play on to the action.
  s = toAction(runnerInstall(endTurn(s), LIBRARY));
  s.runner.clicks = 4;
  s.runner.credits = 5;
  const steps: Step[] = [
    { label: "use", move: (x) => ability(x, LIBRARY, "london-library-host") },
  ];
  if (picking) steps.push({ label: "pick", move: pick("grip-1") });
  return walk(s, steps, [LIBRARY, ...ids], ids);
}

// Freelance Coding Contract: the Runner's first action, 4 clicks, 5 credits.
function contract(grip: string[], upTo: "play" | "pick" | "stop"): Played {
  let s = newGame({ grip: ["freelance-coding-contract"] });
  const ids = deal(s, "runner:grip", "grip", [FCC], grip);
  s = endTurn(s);
  s.runner.clicks = 4;
  s.runner.credits = 5;
  const steps: Step[] = [{ label: "play", move: playOf(FCC) }];
  if (upTo !== "play") {
    steps.push({ label: "pick-corroder", move: pick("", "Corroder") });
  }
  if (upTo === "stop") {
    steps.push({
      label: "stop",
      answersOnly: true,
      move: (x) => {
        const option = x.pendingChoice?.options.find(
          (o) => !ids.some((id) => o.id.includes(id)),
        );
        return option ? pick(option.id)(x) : undefined;
      },
    });
  }
  return walk(s, steps, [FCC, ...ids], ids);
}

// Ibrahim Salem: rezzed on an earlier turn; the Corp's turn begins.
function ibrahim(grip: string[], picking: boolean): Played {
  let s = newGame({ hq: ["hostile-takeover", "ibrahim-salem"] });
  const ids = deal(s, "runner:grip", "grip", [], grip);
  s = installAndScore(s, "hostile-takeover-1");
  s = act(s, { type: "choose_option", optionId: "decline" });
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, IBRAHIM, "new");
  s = rez(s, IBRAHIM);
  s = endTurn(s);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atCorpAction);
  const states = new Map<string, GameState>([["begin", s]]);
  const steps: Step[] = [
    {
      label: "name",
      move: (x) => {
        const option = x.pendingChoice?.options.find((o) =>
          /program/i.test(o.label ?? ""),
        );
        return option ? pick(option.id)(x) : undefined;
      },
    },
  ];
  if (picking) steps.push({ label: "pick", move: pick("grip-1") });
  const rest = walk(s, steps, [IBRAHIM, ...ids], ids);
  if (s.pendingChoice) rest.chooser.set("name@begin", s.pendingChoice.chooser);
  for (const [k, v] of rest.states) states.set(k, v);
  return { ...rest, states };
}

const CASES: Record<string, () => Played> = {
  "10.2.2a-subcontract-a": () =>
    subcontract(["hedge-fund", "hedge-fund"], [SUB_PLAY]),
  "10.2.2a-subcontract-b": () =>
    subcontract(["ice-wall", "hostile-takeover"], [SUB_PLAY]),
  "10.2.2a-subcontract-c": () =>
    subcontract(["hedge-fund", "hedge-fund"], [SUB_PLAY, SUB_HEDGE]),
  "10.2.2a-subcontract-a2": () =>
    subcontract(["hedge-fund", "ice-wall"], [SUB_PLAY, SUB_HEDGE]),
  "10.2.2a-pivot-a": () => pivot("ice-wall"),
  "10.2.2a-pivot-b": () => pivot("hedge-fund"),
  "10.2.2a-lakshmi-smartfabrics-a": () =>
    lakshmi(["hostile-takeover", "breaking-news", "hedge-fund"], false),
  "10.2.2a-lakshmi-smartfabrics-b": () =>
    lakshmi(["hostile-takeover", "ice-wall", "hedge-fund"], false),
  "10.2.2a-lakshmi-smartfabrics-a2": () =>
    lakshmi(["hostile-takeover", "breaking-news", "hedge-fund"], true),
  "10.2.2a-london-library-a": () => library(["corroder", "sure-gamble"], false),
  "10.2.2a-london-library-b": () => library(["imp", "sure-gamble"], false),
  "10.2.2a-london-library-c": () =>
    library(["sure-gamble", "sure-gamble"], false),
  "10.2.2a-london-library-a2": () => library(["corroder", "sure-gamble"], true),
  "10.2.2a-freelance-coding-contract-a": () =>
    contract(["corroder", "sure-gamble"], "play"),
  "10.2.2a-freelance-coding-contract-b": () =>
    contract(["sure-gamble", "sure-gamble"], "play"),
  "10.2.2a-freelance-coding-contract-c": () =>
    contract(["corroder", "gordian-blade", "sure-gamble"], "pick"),
  "10.2.2a-freelance-coding-contract-d": () =>
    contract(["corroder", "sure-gamble", "sure-gamble"], "pick"),
  "10.2.2a-freelance-coding-contract-a2": () =>
    contract(["corroder", "sure-gamble"], "stop"),
  "1.21.2-ibrahim-salem-a": () => ibrahim(["corroder", "sure-gamble"], false),
  "1.21.2-ibrahim-salem-b": () => ibrahim(["corroder", "gordian-blade"], false),
  "1.21.2-ibrahim-salem-b2": () => ibrahim(["corroder", "gordian-blade"], true),
};

/** The case each `sameView` compares with. */
const SAME_VIEW: Record<string, string> = {
  "10.2.2a-london-library-c": "10.2.2a-london-library-b",
};

const cache = new Map<string, Played>();
function played(caseId: string): Played {
  if (!cache.has(caseId)) cache.set(caseId, CASES[caseId]!());
  return cache.get(caseId)!;
}

const SEATS: Viewer[] = ["corp", "runner", "spectator"];

function titleOf(s: GameState, id: string): string {
  return s.cards[id]?.title ?? id;
}

function seatFacts(r: Report, p: Played, step: string, s: GameState): void {
  const titles = [...new Set(p.cards.map((id) => titleOf(s, id)))];
  const hiddenTitles = [...new Set(p.hidden.map((id) => titleOf(s, id)))];
  for (const seat of SEATS) {
    const view = engineIdView(s, seat);
    // "Where it now is": the seat's record of past looks and reveals is
    // history, not where the card is shown (cr-checker, Ibrahim Salem b2).
    // A look still under way (the card still marked looked at by the seat,
    // CR 1.21.6) shows the card.
    const text = JSON.stringify({ ...view, looks: [], reveals: [] });
    const looking = new Set(
      Object.values(s.cards)
        .filter((c) => c.lookedBy === seat)
        .map((c) => c.title),
    );
    const sees = (title: string) =>
      text.includes(title) ||
      (looking.has(title) &&
        view.looks.some((e) => e.cards.some((c) => c.title === title)));
    const choice = view.pendingChoice;
    const options = choice?.options ?? [];
    r.fact(`view(${seat}).choiceOpen`, Boolean(choice), step);
    r.fact(
      `view(${seat}).choiceOptionsShown`,
      options.some(
        (o) =>
          p.hidden.some((id) => o.id.includes(id)) ||
          hiddenTitles.some((t) => (o.label ?? "").includes(t)),
      ),
      step,
    );
    r.fact(
      `view(${seat}).choiceOptionCountShown`,
      Boolean(choice) &&
        !(options.length === 1 && options[0]!.id.startsWith("hidden:")),
      step,
    );
    for (const title of titles) {
      r.fact(`view(${seat}).sees(${title})`, sees(title), step);
      r.fact(
        `revealedTo(${seat},${title})`,
        view.reveals.some((e) => e.cards.some((c) => c.title === title)),
        step,
      );
    }
  }
}

function driver(caseId: string): Driver {
  return (r) => {
    const p = played(caseId);
    const first = p.states.values().next().value as GameState | undefined;
    if (first) {
      for (const id of p.cards) {
        const title = titleOf(first, id);
        if (r.ids.has(title)) r.duplicates.add(title);
        else r.ids.set(title, id);
      }
    }
    for (const [step, s] of p.states) {
      r.snap(step, s);
      const choice = s.pendingChoice;
      r.fact("choice.open", Boolean(choice), step);
      r.fact("choice.chooser", choice?.chooser ?? "none", step);
      for (const id of p.cards) {
        const title = titleOf(s, id);
        const ids = p.cards.filter((c) => titleOf(s, c) === title);
        r.fact(
          `offered(${title})`,
          (choice?.options ?? []).some((o) =>
            ids.some((c) => o.id.includes(c)),
          ),
          step,
        );
        r.fact(
          `cannotSteal(${title})`,
          (s.turn.bfCannotStealAgendaDefIds ?? []).includes(
            s.cards[id]?.defId ?? "",
          ),
          step,
        );
      }
      seatFacts(r, p, step, s);
      const other = SAME_VIEW[caseId];
      if (other) {
        const q = played(other).states.get(step);
        for (const seat of SEATS) {
          r.fact(
            `sameView(${seat},${other})`,
            Boolean(q) &&
              JSON.stringify(engineIdView(s, seat)) ===
                JSON.stringify(engineIdView(q!, seat)),
            step,
          );
        }
      }
    }
    for (const [step, ok] of p.legal) r.fact(`legal(${step})`, ok, step);
    for (const [key, who] of p.chooser) {
      const [step, at] = key.split("@");
      r.fact(`chooser(${step})`, who, at ?? step);
    }
  };
}

export const drivers: Record<string, Driver> = Object.fromEntries(
  Object.keys(CASES).map((id) => [id, driver(id)]),
);
