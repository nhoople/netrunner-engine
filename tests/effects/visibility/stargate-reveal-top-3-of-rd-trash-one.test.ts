/**
 * Stargate: once per turn, a click runs R&D; if successful, instead of
 * breaching R&D the top 3 cards of R&D are revealed and the Runner trashes 1
 * of them. Expected values come from the printed text and the Comprehensive
 * Rules (v26.03) alone.
 *
 * - Stargate: "Once per turn → [click]: Run R&D. If successful, instead of
 *   breaching R&D, reveal the top 3 cards of R&D. Trash 1 of the revealed
 *   cards." Install cost 4.
 * - Hostile Infrastructure: "Whenever the Runner trashes a Corp card
 *   (including Hostile Infrastructure), do 1 net damage."
 * - CR 1.2.4: "If an instruction does not include the words "if able," as
 *   much of that instruction as possible is carried out. Any parts of the
 *   instruction that are not possible to carry out are ignored."
 * - CR 1.21.3: "To reveal a card is to show its front face to all players,
 *   then return it to its previous state." The cards not trashed stay where
 *   they were.
 * - CR 10.2.2a: hidden information includes "cards in HQ or R&D".
 *
 * Set up by legal play: Hostile Infrastructure is the Corp's first-turn
 * draw, then R&D holds, top first, Hedge Fund, Ice Wall, Enigma, Hostile
 * Takeover and PAD Campaign. The Corp installs and rezzes Hostile
 * Infrastructure; the Runner installs Stargate and uses it. The Runner's
 * grip then holds only the card dealt by default (Marjanah), so 1 net damage
 * trashes it.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { drive } from "../../rulings/rulings-helpers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

const STARGATE = "stargate-1";
const INFRASTRUCTURE = "hostile-infrastructure-1";
const MARJANAH = "runner-program-1";
const USE_STARGATE = {
  type: "use_paid_ability",
  cardId: STARGATE,
  abilityId: "stargate-run-rd",
  serverId: "rd",
} as const;

function revealsSince(before: GameState, after: GameState, viewer: Viewer) {
  const last = Math.max(
    0,
    ...getPublicView(before, viewer).reveals.map((r) => r.seq),
  );
  return getPublicView(after, viewer).reveals.filter((r) => r.seq > last);
}

function revealedTitles(before: GameState, after: GameState, viewer: Viewer) {
  return revealsSince(before, after, viewer).flatMap((r) =>
    r.cards.map((c) => c.title),
  );
}

function optionId(s: GameState, label: RegExp): string {
  const all = (s.pendingChoice?.options ?? []).map((o) => o.label);
  const found = (s.pendingChoice?.options ?? []).filter((o) =>
    label.test(o.label),
  );
  expect(found, `${String(label)} among ${all.join(" | ")}`).toHaveLength(1);
  return found[0]!.id;
}

const rdTitles = (s: GameState) => s.corp.deck.map((id) => s.cards[id]!.title);

/**
 * Walk on passively until a choice opens or the run ends, noting whether
 * the Runner was ever offered to access a card (a breach).
 */
function walk(s: GameState): { s: GameState; accessOffered: boolean } {
  let accessOffered = false;
  s = drive(s, (x) => {
    if (legalActions(x).some((a) => a.type === "access_card")) {
      accessOffered = true;
    }
    return !x.run || accessOffered;
  });
  return { s, accessOffered };
}

/** The Runner's action with Stargate installed, Hostile Infrastructure rezzed. */
function stargateReady(rd?: string[]): GameState {
  let s = newGame({
    rd: [
      "hostile-infrastructure",
      "hedge-fund",
      "ice-wall",
      "enigma",
      "hostile-takeover",
      "pad-campaign",
    ],
    grip: ["stargate"],
  });
  s = corpInstall(s, INFRASTRUCTURE, "new");
  s = rez(s, INFRASTRUCTURE);
  s = toRunnerAction(s);
  s = runnerInstall(s, STARGATE);
  // R&D is cut to the cards named: how it came to hold them is not what
  // this test is about.
  if (rd) setZone(s, "corp:rd", rd);
  s = toRunnerAction(s);
  expect(s.runner.hand).toEqual([MARJANAH]);
  return s;
}

/** Use Stargate and walk the run to the choice it opens, or its end. */
function useStargate(s: GameState): { s: GameState; accessOffered: boolean } {
  return walk(act(s, USE_STARGATE));
}

describe("Stargate reveals the top 3 cards of R&D instead of breaching, and the Runner trashes 1 (card text, CR 1.2.4, 1.21.3, 10.2.2a)", () => {
  it.skip("exactly Hedge Fund, Ice Wall and Enigma are shown to both seats, and the Runner is offered to trash each of the 3, never Hostile Takeover or PAD Campaign (CR 1.21.3, 4.1.2b; filed, area 13)", () => {
    const start = stargateReady();
    expect(rdTitles(start).slice(0, 5)).toEqual([
      "Hedge Fund",
      "Ice Wall",
      "Enigma",
      "Hostile Takeover",
      "PAD Campaign",
    ]);
    const { s, accessOffered } = useStargate(start);
    expect(accessOffered).toBe(false);
    for (const viewer of ["corp", "runner"] as const) {
      expect(revealedTitles(start, s, viewer), `${viewer}'s view`).toEqual([
        "Hedge Fund",
        "Ice Wall",
        "Enigma",
      ]);
      for (const r of revealsSince(start, s, viewer)) {
        expect(r.by).toBe("corp");
        expect(r.revealedBy).toBe("runner");
      }
    }
    // Revealed cards return to their previous state (CR 1.21.3): while the
    // Runner chooses, both seats still count them in R&D.
    const rdCount = start.corp.deck.length;
    expect(getPublicView(s, "corp").self.deckCount).toBe(rdCount);
    expect(getPublicView(s, "runner").opponent.deckCount).toBe(rdCount);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options).toHaveLength(3);
    for (const title of ["Hedge Fund", "Ice Wall", "Enigma"]) {
      optionId(s, new RegExp(`trash.*${title}`, "i"));
    }
    const labels = s.pendingChoice!.options.map((o) => o.label).join(" | ");
    expect(labels).not.toMatch(/Hostile Takeover|PAD Campaign/);
  });

  it.skip("trashing Ice Wall, the second card, puts it in Archives, leaves R&D as Hedge Fund, Enigma, Hostile Takeover, PAD Campaign, does 1 net damage, and no card is accessed (CR 1.21.3, 4.1.2b; filed, area 13)", () => {
    const start = stargateReady();
    let { s } = useStargate(start);
    const rdBefore = start.corp.deck.length;
    const result = applyAction(s, {
      type: "choose_option",
      optionId: optionId(s, /trash.*Ice Wall/i),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const after = walk(result.state);
    s = after.s;
    expect(after.accessOffered, "no breach of R&D").toBe(false);
    expect(s.run).toBeNull();
    expect(s.cards["ice-wall-1"]!.zone).toBe("corp:archives");
    expect(s.corp.deck).toHaveLength(rdBefore - 1);
    expect(rdTitles(s).slice(0, 4)).toEqual([
      "Hedge Fund",
      "Enigma",
      "Hostile Takeover",
      "PAD Campaign",
    ]);
    // Hostile Infrastructure: the 1 net damage trashes the only grip card.
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).toEqual([MARJANAH]);
    expect(s.runner.scoreArea).toEqual([]);
  });

  it.skip("trashing Hedge Fund, the first card, leaves Ice Wall, Enigma, Hostile Takeover, PAD Campaign on top of R&D in that order (CR 1.21.3, 4.1.2b; filed, area 13)", () => {
    let { s } = useStargate(stargateReady());
    s = act(s, {
      type: "choose_option",
      optionId: optionId(s, /trash.*Hedge Fund/i),
    });
    s = walk(s).s;
    expect(s.cards["hedge-fund-1"]!.zone).toBe("corp:archives");
    expect(rdTitles(s).slice(0, 4)).toEqual([
      "Ice Wall",
      "Enigma",
      "Hostile Takeover",
      "PAD Campaign",
    ]);
  });

  it.skip("Stargate is used once per turn, and on the Runner's next turn it reveals 3 and offers the choice again (CR 1.21.3, 4.1.2b; filed, area 13)", () => {
    let { s } = useStargate(stargateReady());
    s = act(s, {
      type: "choose_option",
      optionId: optionId(s, /trash.*Ice Wall/i),
    });
    s = toRunnerAction(walk(s).s);
    expect(
      legalActions(s).some(
        (a) => a.type === "use_paid_ability" && a.cardId === STARGATE,
      ),
      "a second use this turn",
    ).toBe(false);
    s = endTurn(s);
    s = toRunnerAction(endTurn(s));
    // The Corp's mandatory draw took Hedge Fund.
    expect(rdTitles(s).slice(0, 3)).toEqual([
      "Enigma",
      "Hostile Takeover",
      "PAD Campaign",
    ]);
    const start = s;
    const next = useStargate(s);
    expect(next.accessOffered).toBe(false);
    for (const viewer of ["corp", "runner"] as const) {
      expect(revealedTitles(start, next.s, viewer)).toEqual([
        "Enigma",
        "Hostile Takeover",
        "PAD Campaign",
      ]);
    }
    expect(next.s.pendingChoice?.chooser).toBe("runner");
    expect(next.s.pendingChoice?.options).toHaveLength(3);
  });

  it("with exactly 1 card in R&D it is revealed and trashed with no choice (CR 1.2.4)", () => {
    const start = stargateReady(["hedge-fund-1"]);
    const { s, accessOffered } = useStargate(start);
    expect(accessOffered).toBe(false);
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
    for (const viewer of ["corp", "runner"] as const) {
      expect(revealedTitles(start, s, viewer)).toEqual(["Hedge Fund"]);
    }
    expect(s.cards["hedge-fund-1"]!.zone).toBe("corp:archives");
    expect(s.corp.deck).toEqual([]);
  });

  it("with R&D empty nothing is revealed, no choice opens, no card is accessed, and the run ends (CR 1.2.4)", () => {
    const start = stargateReady([]);
    const { s, accessOffered } = useStargate(start);
    expect(accessOffered).toBe(false);
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
    expect(revealsSince(start, s, "corp")).toEqual([]);
    expect(revealsSince(start, s, "runner")).toEqual([]);
    expect(s.corp.discardPile).toEqual(start.corp.discardPile);
    expect(s.runner.hand).toEqual([MARJANAH]);
  });
});
