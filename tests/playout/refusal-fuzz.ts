/**
 * The refusal fuzz (TL-rulings): at every position the seeded playouts
 * reach, try plays the rules forbid there (an action outside the action
 * phase, a cost the player cannot pay, a card in the wrong zone, a
 * once-per-turn ability used a second time) and check the engine refuses
 * each: `applyAction` returns an error and the legal-action list leaves it
 * out.
 *
 * Each forbidden play names the CR rule that forbids it and why, from what
 * the position shows. A play is offered only when the position settles it
 * whatever the cards in play say: a card that makes the play legal (a
 * printed "you are tagged", a card that says it can be advanced) keeps it
 * out.
 *
 * It plays the seeded games with the playouts' own runner (`playout`,
 * tests/playout/harness.ts). What a format's seeds find is recorded in
 * `tests/baselines/refusal-fuzz.json`, one entry per key with the area that
 * owns its rule and a first example. The baseline only shrinks: a new key
 * fails, and so does a recorded key that no longer happens.
 */
import { applyAction } from "../../src/actions/apply.js";
import { findPaidAbility } from "../../src/actions/paidAbility.js";
import { setApplyHook } from "../../src/debug/applyHook.js";
import { hasAbilityFlag } from "../../src/effects/abilityRecord.js";
import type { Action } from "../../src/state/types/actions.js";
import type { CardInstance } from "../../src/state/types/card.js";
import type { GameState } from "../../src/state/types/game.js";
import type { ApplyHook } from "../../src/debug/applyHook.js";
import {
  PLAYOUT_STEPS,
  playout,
  type Format,
  type LegalMoves,
} from "./harness.js";
import { printedText } from "./timing-walk.js";

/** A play the rules forbid in a position, and the rule that forbids it. */
interface ForbiddenPlay {
  action: Action;
  /** The CR rule number. */
  rule: string;
  /** What in the position makes it forbidden. */
  why: string;
}

/**
 * How the engine took a forbidden play. Baselines key on these, so never
 * rename one.
 */
type RefusalCode =
  /** `applyAction` accepted it. */
  | "ACCEPTED"
  /** The legal-action list offered it (apply refused). */
  | "LISTED"
  /** `applyAction` threw instead of refusing. */
  | "THREW";

interface RefusalFinding {
  code: RefusalCode;
  play: ForbiddenPlay;
  timingKey: string;
  defId: string | null;
}

/**
 * The open area (tests/known-failures/areas.ts) that owns a rule's
 * failures: the area of its CR section (tests/cr-citations/cr-section-owners.json),
 * or, for a section whose area is done, where its leftovers move.
 */
function refusalArea(rule: string): string {
  if (rule.startsWith("1.18")) return "area 12";
  // CR 9.3.6g, an ability flag (fidelity's section): card flags.
  if (rule.startsWith("9.3")) return "area 10";
  // CR 6 (area 14), 7 (area 8) and 8.1 (area 7) are done: cut C.
  if (/^(6|7|8)\./.test(rule)) return "cut C";
  // CR 1.16, 1.17 and chapter 5: area 11.
  return "area 11";
}

function refusalKey(f: RefusalFinding): string {
  return [
    f.code,
    `CR ${f.play.rule}`,
    f.play.action.type,
    f.timingKey,
    f.defId ?? "-",
  ].join(" ");
}

const HIDDEN = new Set([
  "corp:rd",
  "corp:hq",
  "corp:archives",
  "runner:stack",
  "runner:grip",
  "runner:heap",
]);

/** Cards in play: installed, identities, current and play area. */
function inPlay(state: GameState): CardInstance[] {
  return Object.values(state.cards).filter(
    (c) =>
      !HIDDEN.has(c.zone) &&
      !c.zone.includes("score") &&
      !c.zone.includes("removed"),
  );
}

/** Credits a side could spend on anything: its pool and every credit hosted on its cards in play. */
function spendableCredits(state: GameState, side: "corp" | "runner"): number {
  let total = state[side].credits;
  for (const c of inPlay(state)) {
    if (c.side !== side) continue;
    total += (c.hostedCredits ?? 0) + (c.recurringCredits ?? 0);
  }
  return total;
}

/**
 * A card in play prints that the Runner is tagged (Paparazzi, Acme
 * Consulting): "tagged" outside an "if"/"while" condition.
 */
function printedTagged(state: GameState): boolean {
  return inPlay(state).some((c) => {
    const text = printedText(c.defId).toLowerCase();
    return text
      .split(/(?<=[.\n])/)
      .some(
        (s) =>
          /\b(are|is) tagged\b/.test(s) && !/\b(if|while|unless)\b/.test(s),
      );
  });
}

function isActionPhase(state: GameState): boolean {
  return (
    state.turnPhase ===
    (state.activeSide === "corp" ? "corp_action" : "runner_action")
  );
}

/** A once-per-turn ability one object used this turn. */
interface Use {
  turn: string;
  cardId: string;
  objectNumber: number | undefined;
  action: Action;
}

function turnOf(state: GameState): string {
  return `${state.turnNumber}:${state.activeSide}`;
}

/** True when the card's ability carries the once-per-turn flag (CR 9.3.6g). */
function oncePerTurn(card: CardInstance, abilityId: string): boolean {
  if (card.paidAbilitiesOncePerTurn) return true;
  const ability = findPaidAbility(card, abilityId);
  return Boolean(ability && hasAbilityFlag(ability.flag, "once_per_turn"));
}

/**
 * Records each once-per-turn ability the playout uses, for the second-use
 * probe. Returns the apply hook to pass to `playout` and the uses.
 */
function onceTracker(): { hook: ApplyHook; uses: Use[] } {
  const uses: Use[] = [];
  const hook: ApplyHook = (_state, action, _events, before) => {
    let cardId: string | undefined;
    let abilityId: string | undefined;
    if (action.type === "use_paid_ability") {
      cardId = action.cardId;
      abilityId = action.abilityId;
    } else if (action.type === "use_identity_ability") {
      abilityId = action.abilityId;
      cardId = Object.values(before.cards).find(
        (c) =>
          c.type === "identity" &&
          c.side === before.activeSide &&
          (c.paidAbilities ?? []).some((a) => a.id === abilityId),
      )?.id;
    }
    if (!cardId || !abilityId) return;
    const card = before.cards[cardId];
    if (!card || !oncePerTurn(card, abilityId)) return;
    uses.push({
      turn: turnOf(before),
      cardId,
      objectNumber: card.objectNumber,
      action,
    });
  };
  return { hook, uses };
}

/** Every play the rules forbid in `state` that the fuzz tries. */
function forbiddenPlays(
  state: GameState,
  uses: readonly Use[] = [],
): ForbiddenPlay[] {
  const out: ForbiddenPlay[] = [];
  const add = (action: Action, rule: string, why: string) =>
    out.push({ action, rule, why });
  const side = state.activeSide;
  const player = state[side];
  const clickActions: Action[] = [
    { type: "basic_gain_credit" },
    { type: "basic_draw" },
  ];
  if (side === "runner")
    clickActions.push({ type: "basic_run", serverId: "hq" });

  // CR 5.2.4: actions only in your action phase, and not inside a run.
  if (!isActionPhase(state)) {
    for (const a of clickActions)
      add(
        a,
        "5.2.4",
        `${side} is in ${state.turnPhase}, not their action phase`,
      );
  } else if (state.run) {
    for (const a of clickActions)
      add(
        a,
        "5.2.4",
        "a run is in progress: the Runner's action has not ended",
      );
  } else if (player.clicks === 0) {
    // CR 1.16.1: a click action's cost is a click.
    for (const a of clickActions)
      add(a, "1.16.1", `${side} has no click to pay`);
  }

  if (isActionPhase(state) && !state.run && side === "corp") {
    if (player.clicks > 0 && player.clicks < 3)
      add(
        { type: "basic_purge_virus" },
        "1.16.1",
        `purging costs 3 clicks; the Corp has ${player.clicks}`,
      );
    const resources = state.runner.installed.filter(
      (id) => state.cards[id]?.type === "resource",
    );
    const resource = resources[0];
    if (resource && state.runner.tags === 0 && !printedTagged(state))
      add(
        { type: "basic_trash_resource", cardId: resource },
        "5.2.6g",
        "the Runner is not tagged",
      );
    else if (
      resource &&
      player.clicks > 0 &&
      spendableCredits(state, "corp") < 2
    )
      add(
        { type: "basic_trash_resource", cardId: resource },
        "1.16.1",
        "the Corp cannot pay 2 credits",
      );
    const inHq = state.corp.hand.find(
      (id) => state.cards[id]?.type === "agenda",
    );
    if (inHq)
      add(
        { type: "advance", cardId: inHq },
        "5.2.6f",
        "the agenda is in HQ, not installed",
      );
    // A card in play that lets other cards be advanced would make this
    // probe wrong; none in the seeded games does. If one does, its key
    // shows here as ACCEPTED and the probe needs that card left out.
    for (const c of inPlay(state)) {
      if (c.side !== "corp" || !c.zone.startsWith("server:")) continue;
      if (
        c.type !== "agenda" &&
        !printedText(c.defId).toLowerCase().includes("advance")
      ) {
        add(
          { type: "advance", cardId: c.id },
          "1.18.3",
          `${c.title} is not an agenda and does not say it can be advanced`,
        );
        break;
      }
    }
    const notOperation = state.corp.hand.find(
      (id) => state.cards[id]?.type !== "operation",
    );
    if (notOperation)
      add(
        { type: "play_operation", cardId: notOperation },
        "5.2.6e",
        "the card is not an operation",
      );
    const deckOp = state.corp.deck.find(
      (id) => state.cards[id]?.type === "operation",
    );
    if (deckOp)
      add(
        { type: "play_operation", cardId: deckOp },
        "5.2.6e",
        "the operation is in R&D, not HQ",
      );
  }

  if (isActionPhase(state) && !state.run && side === "runner") {
    const stackEvent = state.runner.deck.find(
      (id) => state.cards[id]?.type === "event",
    );
    if (stackEvent)
      add(
        { type: "play_event", cardId: stackEvent },
        "5.2.7e",
        "the event is in the stack, not the grip",
      );
    const stackInstall = state.runner.deck.find((id) =>
      ["program", "hardware", "resource"].includes(state.cards[id]?.type ?? ""),
    );
    if (stackInstall)
      add(
        {
          type: "basic_install",
          cardId: stackInstall,
          destination: { kind: "installed" },
        },
        "5.2.7d",
        "the card is in the stack, not the grip",
      );
    if (
      state.runner.tags > 0 &&
      player.clicks > 0 &&
      spendableCredits(state, "runner") < 2
    )
      add(
        { type: "basic_remove_tag" },
        "1.16.1",
        "the Runner cannot pay 2 credits",
      );
    const missing =
      `remote-${Object.keys(state.servers).length + 1000}` as const;
    if (!(missing in state.servers))
      add(
        { type: "basic_run", serverId: missing },
        "5.2.7f",
        "there is no such server",
      );
  }

  // CR 1.17.3: the Corp scores only on their turn.
  if (side === "runner") {
    const agenda = inPlay(state).find(
      (c) => c.type === "agenda" && c.zone.startsWith("server:"),
    );
    if (agenda)
      add(
        { type: "score_agenda", cardId: agenda.id },
        "1.17.3",
        "it is the Runner's turn",
      );
  }
  const ice = inPlay(state).find(
    (c) => c.type === "ice" && c.zone.startsWith("server:"),
  );
  if (ice)
    add(
      { type: "score_agenda", cardId: ice.id },
      "1.17.3",
      `${ice.title} is not an agenda`,
    );

  // CR 8.1.2: to rez is to turn an unrezzed card faceup.
  const rezzed = inPlay(state).find(
    (c) => c.side === "corp" && c.zone.startsWith("server:") && c.rezzed,
  );
  if (rezzed)
    add(
      rezzed.type === "ice"
        ? { type: "rez_ice", cardId: rezzed.id }
        : { type: "rez_asset", cardId: rezzed.id },
      "8.1.2",
      `${rezzed.title} is already rezzed`,
    );

  if (!state.run) {
    add({ type: "jack_out" }, "6.1.5", "there is no run");
    add({ type: "continue_run" }, "6.1.5", "there is no run");
  }
  if (!state.run?.accessingCardId) {
    const installedAgenda = inPlay(state).find(
      (c) => c.type === "agenda" && c.zone.startsWith("server:"),
    );
    if (installedAgenda)
      add(
        { type: "steal_agenda", cardId: installedAgenda.id },
        "7.1.6",
        "the Runner is not accessing it",
      );
  }

  // CR 9.3.6g: a once-per-turn ability, used this turn by this object.
  const turn = turnOf(state);
  const seen = new Set<string>();
  for (const use of uses) {
    if (use.turn !== turn) continue;
    const card = state.cards[use.cardId];
    if (!card || card.objectNumber !== use.objectNumber) continue;
    if (HIDDEN.has(card.zone)) continue;
    const key = JSON.stringify(use.action);
    if (seen.has(key)) continue;
    seen.add(key);
    add(use.action, "9.3.6g", `${card.title}'s ability was used this turn`);
  }
  return out;
}

/**
 * The fields of `probe` match `listed` (the list may add a target or a
 * cost). An install's destination is left out: a listed install of the
 * same card anywhere is the finding.
 */
function sameShape(probe: Action, listed: Action): boolean {
  if (probe.type !== listed.type) return false;
  const l = listed as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(probe)) {
    if (key === "destination") continue;
    if (JSON.stringify(l[key]) !== JSON.stringify(value)) return false;
  }
  return true;
}

function defIdOf(state: GameState, action: Action): string | null {
  const id =
    "cardId" in action && typeof action.cardId === "string"
      ? action.cardId
      : null;
  return id ? (state.cards[id]?.defId ?? id) : null;
}

/** Applies an action; the engine's `applyAction` unless a test breaks it. */
export type Apply = (
  state: GameState,
  action: Action,
) => ReturnType<typeof applyAction>;

/**
 * Tries each forbidden play in `state` against apply and the list. `state`
 * is not changed; the apply hook is paused while probing.
 */
function refusalFindings(
  state: GameState,
  legal: LegalMoves,
  uses: readonly Use[] = [],
  apply: Apply = applyAction,
): RefusalFinding[] {
  if (state.done || state.winner) return [];
  const previous = setApplyHook(null);
  try {
    const out: RefusalFinding[] = [];
    for (const play of forbiddenPlays(state, uses)) {
      const note = (code: RefusalCode) =>
        out.push({
          code,
          play,
          timingKey: state.timingKey,
          defId: defIdOf(state, play.action),
        });
      let accepted: boolean;
      try {
        accepted = apply(state, play.action).ok;
      } catch {
        note("THREW");
        continue;
      }
      if (accepted) note("ACCEPTED");
      else if (legal.some((l) => sameShape(play.action, l.action)))
        note("LISTED");
    }
    return out;
  } finally {
    setApplyHook(previous);
  }
}

/** A key's area and first example. */
export interface Found {
  area: string;
  example: string;
}

/** Every refusal key `format`'s `seed` finds, with its area and a first example. */
export function fuzzSeed(
  format: Format,
  seed: number,
  apply: Apply = applyAction,
): Record<string, Found> {
  const found: Record<string, Found> = {};
  const { hook, uses } = onceTracker();
  playout(
    format,
    seed,
    PLAYOUT_STEPS,
    (state, step, legal) => {
      for (const f of refusalFindings(state, legal, uses, apply)) {
        found[refusalKey(f)] ??= {
          area: refusalArea(f.play.rule),
          example: `step ${step}: ${JSON.stringify(f.play.action)}: ${f.play.why}`,
        };
      }
    },
    hook,
  );
  return found;
}
