/**
 * Second reader, FX-host-leaks: one driver per case in `fx-host-leaks.json`.
 * Madani's host ability with grips of three cards that hold two, one or no
 * programs. A driver builds the position, plays the listed steps and
 * reports. It does not say what should happen.
 *
 * The batch's own keys (each explained in its `why`):
 * - `choice.chooser`, `choice.offers(<card>|stop)`: the open choice after the
 *   step, read from engine state.
 * - `seen(<seat>).choiceOpen`, `.choiceCards`, `.hosted(Madani)`: the seat's
 *   view (`getPublicView`, with seat refs read back as engine ids).
 * - `sameView(<seat>, <case>@<step>)`: the seat's whole view equals its view
 *   of the other position at that step, apart from card instance ids.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { engineIdView } from "../helpers/seatView.js";
import type { GameState } from "../../src/index.js";
import type { Viewer } from "../../src/state/types/publicView.js";
import { must, optionIds } from "../rulings/rulings-helpers.js";
import { Board, Report } from "./harness.js";
import { ability } from "./driving.js";
import type { Driver } from "./driving.js";

const STOP = "choose-cards-done";

/** Each case's grip, in the order the cards are dealt. */
const GRIPS: Record<string, string[]> = {
  "10.2.2-madani-two-programs": ["corroder", "gordian-blade", "sure-gamble"],
  "10.2.2-madani-one-program": ["corroder", "sure-gamble", "sure-gamble"],
  "10.2.2-madani-no-program": ["sure-gamble", "sure-gamble", "sure-gamble"],
  "1.13.2a-madani-host-one-of-two": [
    "corroder",
    "gordian-blade",
    "sure-gamble",
  ],
  "1.13.2a-madani-host-only-program": [
    "corroder",
    "sure-gamble",
    "sure-gamble",
  ],
};

/** What one position gives after each step. */
type Played = {
  r: Report;
  madani: string;
  grip: string[];
  states: Map<string, GameState>;
  legal: Map<string, boolean>;
  chooser: Map<string, string>;
};

/**
 * Madani alone in the rig, three clicks and five credits, the grip the
 * case names; then the steps: `use`, and for the 1.13.2a cases `pick`
 * (Corroder) and `stop`.
 */
function play(caseId: string): Played {
  const r = new Report();
  const b = new Board(r, "runner", 5);
  const madani = b.rig("madani");
  const grip = GRIPS[caseId]!.map((d) => b.grip(d)[0]!);
  // Sure Gamble is dealt more than once in some grips; it is read by option.
  b.s.runner.clicks = 3;
  b.s.runner.credits = 5;
  const states = new Map<string, GameState>();
  const legal = new Map<string, boolean>();
  const chooser = new Map<string, string>();

  let s = b.s;
  const use = ability(s, madani, "madani-host");
  legal.set("use", Boolean(use));
  if (!use) throw new Error(`${caseId}: Madani's host ability is not offered`);
  s = must(s, use);
  states.set("use", s);

  if (caseId.startsWith("1.13.2a")) {
    const corroder = grip[0]!;
    const pickId = `choose-card:${corroder}`;
    legal.set("pick", optionIds(s).includes(pickId));
    chooser.set("pick", s.pendingChoice?.chooser ?? "none");
    s = must(s, { type: "choose_option", optionId: pickId });
    states.set("pick", s);
    legal.set("stop", optionIds(s).includes(STOP));
    chooser.set("stop", s.pendingChoice?.chooser ?? "none");
    if (s.pendingChoice) {
      s = must(s, { type: "choose_option", optionId: STOP });
    }
    states.set("stop", s);
  }
  return { r, madani, grip, states, legal, chooser };
}

const cache = new Map<string, Played>();
function played(caseId: string): Played {
  if (!cache.has(caseId)) cache.set(caseId, play(caseId));
  return cache.get(caseId)!;
}

/**
 * The seat's view, with the board's instance ids (which carry the card's
 * definition) put back to their place in the deal.
 */
function view(p: Played, step: string, seat: Viewer): string {
  let text = JSON.stringify(engineIdView(p.states.get(step)!, seat));
  text = text.split(p.madani).join("<madani>");
  p.grip.forEach((id, i) => {
    text = text.split(id).join(`<grip-${i + 1}>`);
  });
  return text;
}

/** Titles of the grip cards the seat's view of the open choice names. */
function choiceCards(p: Played, step: string, seat: Viewer): string[] {
  const choice = engineIdView(p.states.get(step)!, seat).pendingChoice;
  const s = p.states.get(step)!;
  return p.grip
    .filter((id) =>
      (choice?.options ?? []).some(
        (o) =>
          o.id.includes(id) ||
          ((o as { label?: string }).label ?? "").includes(s.cards[id]!.title),
      ),
    )
    .map((id) => s.cards[id]!.title);
}

/** Titles the seat's view shows hosted on Madani, wherever it lists them. */
function hostedSeen(p: Played, step: string, seat: Viewer): unknown[] {
  const found: unknown[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    if (o.id === p.madani && Array.isArray(o.hostedCards)) {
      for (const h of o.hostedCards as Array<{ title: string | null }>) {
        found.push(h.title);
      }
      return;
    }
    Object.values(o).forEach(walk);
  };
  walk(engineIdView(p.states.get(step)!, seat));
  return found;
}

const SEATS: Viewer[] = ["corp", "spectator"];
const TITLES: Record<string, string> = {
  corroder: "Corroder",
  "gordian-blade": "Gordian Blade",
  "sure-gamble": "Sure Gamble",
};

function driver(caseId: string): Driver {
  return (r) => {
    const p = played(caseId);
    for (const [title, id] of p.r.ids) r.ids.set(title, id);
    for (const t of p.r.duplicates) r.duplicates.add(t);
    for (const [step, s] of p.states) {
      r.snap(step, s);
      const choice = s.pendingChoice;
      r.fact("choice.chooser", choice?.chooser ?? "none", step);
      r.fact("choice.offers(stop)", optionIds(s).includes(STOP), step);
      for (const title of Object.values(TITLES)) {
        const ids = p.grip.filter((id) => s.cards[id]?.title === title);
        r.fact(
          `choice.offers(${title})`,
          ids.some((id) => optionIds(s).includes(`choose-card:${id}`)),
          step,
        );
      }
      for (const seat of SEATS) {
        r.fact(
          `seen(${seat}).choiceOpen`,
          Boolean(engineIdView(s, seat).pendingChoice),
          step,
        );
        r.fact(`seen(${seat}).choiceCards`, choiceCards(p, step, seat), step);
        r.fact(`seen(${seat}).hosted(Madani)`, hostedSeen(p, step, seat), step);
        for (const other of Object.keys(GRIPS)) {
          const q = played(other);
          for (const otherStep of q.states.keys()) {
            r.fact(
              `sameView(${seat}, ${other}@${otherStep})`,
              view(p, step, seat) === view(q, otherStep, seat),
              step,
            );
          }
        }
      }
    }
    for (const [step, ok] of p.legal) r.fact(`legal(${step})`, ok, step);
    for (const [step, who] of p.chooser) r.fact(`chooser(${step})`, who, step);
  };
}

export const drivers: Record<string, Driver> = Object.fromEntries(
  Object.keys(GRIPS).map((id) => [id, driver(id)]),
);
