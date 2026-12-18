/**
 * Second reader, FX-reveal-leaks: one driver per case in
 * `fx-reveal-leaks.json`. Meeting of Minds with a grip that holds two, no or
 * no other cards of the chosen subtype; Galahad encountered with two, one or
 * no grail ice in HQ; Plan B accessed with an agenda it can score, none, or
 * an empty HQ. A driver builds the position, plays the listed steps and
 * reports. It does not say what should happen.
 *
 * The batch's own keys (each explained in its `why`), read from each seat's
 * view (`getPublicView`, with seat refs read back as engine ids):
 * - `titles(<seat>,<zone>)`: titles of the cards the seat's view lists in
 *   the grip or HQ, sorted.
 * - `count(<seat>,<zone>)`: the number of cards the seat's view gives for
 *   the zone.
 * - `options(<seat>,<choice>)`: titles of the case's cards that an option of
 *   the seat's view of the open choice names (by id or title), sorted; `[]`
 *   with no choice open.
 * - `shown(<seat>,<card>)`: the card's title, or its id in a zone the view
 *   lists, is in the seat's view after any step up to this one (a zone, a
 *   reveal, a prompt or an option label).
 * - `sameView(<seat>,twin)`: after each step up to this one, the seat's
 *   whole view is the same text as in the twin position played with the
 *   same steps. The cards that differ are dealt with the same ids.
 * - `subroutines(<card>)`: the card's subroutine texts, in order.
 * - `chosenSubtype(<seat>)`: the subtype (connection or virtual) the seat's
 *   view names; "none" when it names neither, "both" when it names both.
 * - `chooser(<step>)`, `accessed`: who is asked at the open choice, and the
 *   titles of the cards being accessed at the stop (the run's
 *   `accessingCardId`, not the text log).
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { GameState } from "../../src/index.js";
import type { PublicView, Viewer } from "../../src/state/types/publicView.js";
import { engineIdView } from "../helpers/seatView.js";
import { putCard, setZone } from "../helpers/setup.js";
import { must } from "../rulings/rulings-helpers.js";
import { Board, Report } from "./harness.js";
import { atAction, atEncounter, idle, go, run, stackOf } from "./driving.js";
import type { Driver } from "./driving.js";

const SEATS: Viewer[] = ["corp", "runner", "spectator"];

/** What one position gives after each step. */
type Played = {
  r: Report;
  /** The cards the case names, by id. */
  cards: string[];
  states: Map<string, GameState>;
  chooser: Map<string, string>;
  accessed?: string[];
};

/**
 * Deal `defIds` into a hand as `<prefix>-1`, `-2`, ... after `first`, so a
 * twin position deals its different cards with the same ids.
 */
function deal(
  b: Board,
  zone: "corp:hq" | "runner:grip",
  prefix: string,
  first: string[],
  defIds: string[],
): string[] {
  const ids = defIds.map((d, i) =>
    b.remember(putCard(b.s, d, zone, { id: `${prefix}-${i + 1}` }).id),
  );
  setZone(b.s, zone, [...first, ...ids]);
  return ids;
}

/** Answer the open choice with the option whose id or label holds `part`. */
function answer(s: GameState, part: string): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => o.id.includes(part) || (o.label ?? "").includes(part),
  );
  if (!option) {
    throw new Error(
      `no option "${part}" at ${s.timingKey}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(" | ")}`,
    );
  }
  return must(s, { type: "choose_option", optionId: option.id });
}

/** The option that picks a card of that title, if one is open. */
function pickTitle(s: GameState, title: string): GameState {
  const id = Object.keys(s.cards).find(
    (c) =>
      s.cards[c]!.title === title &&
      s.pendingChoice?.options.some((o) => o.id.endsWith(`:${c}`)),
  );
  if (!id) throw new Error(`${title} is not offered at ${s.timingKey}`);
  return answer(s, `:${id}`);
}

/** Close an open choice by picking nothing, if one is open. */
function noneIfAsked(s: GameState, stop: string): GameState {
  if (!s.pendingChoice) return s;
  return answer(s, stop);
}

// Meeting of Minds: the Runner's action, 4 clicks, 5 credits, no tags, a
// stack of 5. `grip` follows Meeting of Minds; `reveal` names what the
// Runner reveals at the last step, `[]` for none.
function meeting(grip: string[], reveal: string[]): Played {
  const r = new Report();
  const b = new Board(r, "runner", 5);
  const [mom] = b.grip("meeting-of-minds");
  const ids = deal(b, "runner:grip", "grip", [mom!], grip);
  stackOf(b, 5);
  b.s.runner.clicks = 4;
  b.s.runner.tags = 0;
  const states = new Map<string, GameState>();
  const chooser = new Map<string, string>();
  let s = must(b.s, { type: "play_event", cardId: mom! });
  states.set("play", s);
  s = answer(s, "connection");
  states.set("choose", s);
  s = answer(s, "decline-search");
  states.set("decline-search", s);
  chooser.set("reveal@decline-search", s.pendingChoice?.chooser ?? "none");
  for (const title of reveal) s = pickTitle(s, title);
  s = noneIfAsked(s, "choose-cards-done");
  s = go(s, (x) => atAction(x) && !x.pendingChoice);
  states.set(reveal.length > 0 ? "reveal" : "finish", s);
  return { r, cards: [mom!, ...ids], states, chooser };
}

// Galahad rezzed, the only ice on a remote server; the Runner's action, 4
// clicks, 5 credits; the Corp 5 credits. `reveal` names the grail ice the
// Corp reveals, `[]` for none.
function grail(hq: string[], reveal: string[] | null): Played {
  const r = new Report();
  const b = new Board(r, "runner", 5);
  const [, remote] = b.remote("adonis-campaign");
  const galahad = b.ice("galahad", remote);
  const ids = deal(b, "corp:hq", "hq", [], hq);
  b.s.runner.clicks = 4;
  b.s.corp.credits = 5;
  const states = new Map<string, GameState>();
  const chooser = new Map<string, string>();
  const encounterStop = (x: GameState) =>
    Boolean(x.pendingChoice) || atEncounter(x) || !x.run;
  let s = go(run(b.s, remote), encounterStop);
  states.set("encounter", s);
  chooser.set("reveal@encounter", s.pendingChoice?.chooser ?? "none");
  if (reveal && reveal.length > 0) {
    for (const title of reveal) s = pickTitle(s, title);
    if (s.pendingChoice?.options.some((o) => o.id === "choose-cards-done")) {
      s = answer(s, "choose-cards-done");
    }
    states.set("reveal", s);
    // Each granted subroutine goes after the others (CR 9.8.2c).
    while (s.pendingChoice?.options.some((o) => o.id.startsWith("grail-at:"))) {
      const last = s.pendingChoice.options.at(-1)!;
      s = answer(s, last.id);
    }
    s = go(s, encounterStop);
    states.set("order", s);
  } else if (reveal) {
    s = noneIfAsked(s, "choose-cards-done");
    s = go(s, encounterStop);
    states.set("play-on", s);
  }
  return { r, cards: [galahad, ...ids], states, chooser };
}

/** The Runner is at the decision whether to pay Plan B's trash cost. */
function atTrashDecision(s: GameState): boolean {
  return !s.pendingChoice && Boolean(s.run?.accessingCardId);
}

// Plan B unrezzed with 2 advancement counters alone in a remote; the
// Runner's action, 4 clicks, 5 credits; the Corp 5 credits. `score` names
// the agenda the Corp scores, `null` for none.
function planB(hq: string[], score: string | null): Played {
  const r = new Report();
  const b = new Board(r, "runner", 5);
  const [plan, remote] = b.remote("plan-b");
  b.card(plan).advancementCounters = 2;
  const ids = deal(b, "corp:hq", "hq", [], hq);
  b.s.runner.clicks = 4;
  b.s.corp.credits = 5;
  const states = new Map<string, GameState>();
  const chooser = new Map<string, string>();
  let s = go(
    run(b.s, remote),
    (x) => Boolean(x.pendingChoice) || atTrashDecision(x) || idle(x),
  );
  // Plan B is the remote's only card, so it is the access in progress.
  const accessing = s.run?.accessingCardId;
  const accessed = accessing ? [b.card(accessing).title] : [];
  states.set("run", s);
  chooser.set("score@run", s.pendingChoice?.chooser ?? "none");
  if (score) {
    s = pickTitle(s, score);
    states.set(
      "score",
      go(s, (x) => atTrashDecision(x) || idle(x)),
    );
  } else {
    s = noneIfAsked(s, "decline");
    states.set(
      "play-on",
      go(s, (x) => atTrashDecision(x) || idle(x)),
    );
  }
  return { r, cards: [plan, ...ids], states, chooser, accessed };
}

const CASES: Record<string, () => Played> = {
  "1.21.3-meeting-of-minds-a": () =>
    meeting(
      ["kati-jones", "professional-contacts"],
      ["Kati Jones", "Professional Contacts"],
    ),
  "10.2.2b-meeting-of-minds-b": () => meeting(["sure-gamble", "diesel"], []),
  "10.2.3a-meeting-of-minds-c": () => meeting([], []),
  "1.21.3-grail-a": () =>
    grail(
      ["lancelot", "merlin", "hedge-fund", "pad-campaign"],
      ["Lancelot", "Merlin"],
    ),
  "10.2.2b-grail-b": () =>
    grail(["lancelot", "hedge-fund", "pad-campaign", "ice-wall"], null),
  "10.2.2b-grail-c": () =>
    grail(["hedge-fund", "pad-campaign", "ice-wall", "hostile-takeover"], []),
  "1.21.3-plan-b-a": () =>
    planB(["hostile-takeover", "hedge-fund", "ice-wall"], "Hostile Takeover"),
  "10.2.2b-plan-b-b": () =>
    planB(["hedge-fund", "ice-wall", "pad-campaign"], null),
  "10.2.3a-plan-b-c": () => planB([], null),
};

/** Each case's twin: its own position played with the same steps. */
const TWINS: Record<string, () => Played> = {
  // Case a's grip, the Runner revealing none.
  "10.2.2b-meeting-of-minds-b": () =>
    meeting(["kati-jones", "professional-contacts"], []),
  // Case grail-b's HQ, the Corp revealing nothing.
  "10.2.2b-grail-c": () =>
    grail(["lancelot", "hedge-fund", "pad-campaign", "ice-wall"], []),
  // Case plan-b-a's HQ, the Corp scoring nothing.
  "10.2.2b-plan-b-b": () =>
    planB(["hostile-takeover", "hedge-fund", "ice-wall"], null),
};

/** The hand a seat's view gives for a zone: the cards it lists and its size. */
function hand(
  view: PublicView,
  seat: Viewer,
  zone: string,
): { ids: string[]; count: number } {
  const side = zone === "grip" ? "runner" : "corp";
  const own = seat === side || (seat === "spectator" && side === "corp");
  if (own) return { ids: view.self.hand, count: view.self.handCount };
  return {
    ids: view.opponent.revealedHand ?? [],
    count: view.opponent.handCount,
  };
}

const ZONES = ["grip", "hq"];
const CHOICES = ["meeting-of-minds-reveal", "galahad-reveal", "plan-b-score"];

function report(caseId: string, p: Played): void {
  const { r } = p;
  const twin = TWINS[caseId]?.();
  const seen = new Map<Viewer, string[]>(SEATS.map((v) => [v, []]));
  const same = new Map<Viewer, boolean>(SEATS.map((v) => [v, true]));
  for (const [step, s] of p.states) {
    r.snap(step, s);
    for (const seat of SEATS) {
      const view = engineIdView(s, seat);
      const text = JSON.stringify(view);
      seen.get(seat)!.push(text);
      for (const zone of ZONES) {
        const h = hand(view, seat, zone);
        r.fact(
          `titles(${seat},${zone})`,
          h.ids.map((id) => s.cards[id]?.title ?? id).sort(),
          step,
        );
        r.fact(`count(${seat},${zone})`, h.count, step);
      }
      const options = (view.pendingChoice?.options ?? []).flatMap((o) =>
        p.cards
          .filter(
            (id) =>
              new RegExp(`(^|:)${id}$`).test(o.id) ||
              (o.label ?? "").includes(s.cards[id]?.title ?? id),
          )
          .map((id) => s.cards[id]?.title ?? id),
      );
      for (const choice of CHOICES) {
        r.fact(`options(${seat},${choice})`, [...options].sort(), step);
      }
      for (const id of p.cards) {
        const title = s.cards[id]?.title ?? id;
        r.fact(
          `shown(${seat},${title})`,
          seen
            .get(seat)!
            .some((t) => t.includes(title) || t.includes(`"${id}"`)),
          step,
        );
      }
      const named = ["connection", "virtual"].filter((t) => text.includes(t));
      r.fact(
        `chosenSubtype(${seat})`,
        named.length === 2 ? "both" : (named[0] ?? "none"),
        step,
      );
      if (twin) {
        const other = twin.states.get(step);
        const agrees =
          Boolean(other) && JSON.stringify(engineIdView(other!, seat)) === text;
        same.set(seat, same.get(seat)! && agrees);
        r.fact(`sameView(${seat},twin)`, same.get(seat), step);
      }
    }
    for (const id of p.cards) {
      const card = s.cards[id];
      r.fact(
        `subroutines(${card?.title ?? id})`,
        (card?.subroutines ?? []).map((sub) => sub.text),
        step,
      );
    }
  }
  for (const [key, who] of p.chooser) {
    const [label, at] = key.split("@");
    r.fact(`chooser(${label})`, who, at);
  }
  if (p.accessed) r.fact("accessed", p.accessed, "run");
}

function driver(caseId: string): Driver {
  return (r) => {
    const p = CASES[caseId]!();
    // The position's own Report holds the ids by title; hand them on.
    for (const [title, id] of p.r.ids) r.ids.set(title, id);
    for (const title of p.r.duplicates) r.duplicates.add(title);
    report(caseId, { ...p, r });
  };
}

export const drivers: Record<string, Driver> = Object.fromEntries(
  Object.keys(CASES).map((id) => [id, driver(id)]),
);
