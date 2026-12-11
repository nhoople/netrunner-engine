/**
 * A card the Runner accessed in HQ stays known to them for the rest of the
 * breach, even after the Corp installs it facedown (CR 7.3.1a and its
 * example; CR 1.12.2 for the new object it becomes).
 *
 * CR 7.3.1a: "After the Runner accesses a card during a breach, that object
 * remains visible to the Runner for the remainder of the breach." Its
 * example: the Corp installs a card from HQ after the Runner accessed
 * cards there, and "The Runner will know whether the Corp installs the
 * Scatter Field, the Palisade, or an unknown card from the rest of HQ."
 *
 * The install during the breach is by printed cards: the Runner accesses
 * Ganked! in the root of HQ, the Corp trashes it and the Runner encounters
 * Drafter, whose second subroutine installs 1 card from HQ.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { act, corpInstall, endTurn, newGame } from "../../helpers/game.js";
import { accessFromHq, putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return result.state;
}

function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

function choose(s: GameState, id: string): GameState {
  const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
  if (!ids.includes(id)) {
    throw new Error(
      `choose: no option ${id} at ${s.timingKey} (${ids.join(", ")})`,
    );
  }
  return step(s, { type: "choose_option", optionId: id });
}

function optionNaming(s: GameState, part: string): string {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(part));
  if (!option) {
    throw new Error(
      `no option names ${part} at ${s.timingKey} (${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")})`,
    );
  }
  return option.id;
}

function passUntil(s: GameState, until: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 50; i++) {
    if (until(s) || s.pendingChoice) return s;
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass) return s;
    s = step(s, pass);
  }
  throw new Error("passUntil: no stop");
}

/**
 * Walk the run to the breach's first access choice: windows passed, no
 * jack out, Drafter rezzed on approach, its "you may" subroutines declined.
 */
function walkToBreach(s: GameState): GameState {
  for (let i = 0; i < 100; i++) {
    if (s.run?.breaching && accessOffers(s).length > 0 && !s.pendingChoice) {
      return s;
    }
    if (!s.run) throw new Error("walkToBreach: the run ended");
    const choice = s.pendingChoice;
    if (choice) {
      const ids = choice.options.map((o) => o.id);
      const pick =
        ids.find((id) => id === "decline") ??
        ids.find((id) => id === "choose-cards-done") ??
        (ids.length === 1 && ids[0] === "breach" ? "breach" : undefined);
      if (!pick) throw new Error(`walkToBreach: choice ${ids.join(", ")}`);
      s = step(s, { type: "choose_option", optionId: pick });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && a.cardId === "drafter-1") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`walkToBreach: stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  throw new Error("walkToBreach: no breach");
}

/**
 * Drafter protects HQ and two Ganked! are in its root; HQ holds PAD Campaign
 * (`accessed-card`) and Marilyn Campaign (`other-card`). The Runner runs
 * HQ, accesses PAD Campaign as the random card from HQ, then Ganked!; the
 * Corp trashes Ganked! for the Runner to encounter Drafter, declines its
 * first subroutine and, with its second, installs `installed` from HQ in a
 * new remote. Returns the state right after that install, still in the
 * breach, and the new remote's id.
 */
function installDuringBreach(installed: "accessed-card" | "other-card"): {
  s: GameState;
  remote: string;
} {
  let s = newGame({ hq: ["drafter", "ganked", "ganked"] });
  setZone(s, "corp:hq", ["drafter-1", "ganked-1", "ganked-2"]);
  s = corpInstall(s, "drafter-1", { ice: "hq" });
  s = corpInstall(s, "ganked-1", { root: "hq" });
  // A second Ganked! in the root, not yet accessed, keeps the breach going
  // after the install.
  s = corpInstall(s, "ganked-2", { root: "hq" });
  putCard(s, "pad-campaign", "corp:hq", { id: "accessed-card" });
  putCard(s, "marilyn-campaign", "corp:hq", { id: "other-card" });
  s = endTurn(s);
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = walkToBreach(s);

  // The random card from HQ falls on PAD Campaign (CR 7.3.4a).
  s = accessFromHq(s, "accessed-card");
  expect(s.run?.accessingCardId).toBe("accessed-card");
  s = step(s, { type: "finish_access" });

  s = step(s, { type: "access_card", cardId: "ganked-1" });
  s = choose(s, "trash-encounter");
  if (s.pendingChoice?.options.some((o) => o.id.includes("drafter-1"))) {
    s = choose(s, optionNaming(s, "drafter-1"));
  }
  s = passUntil(s, () => false);
  s = choose(s, "decline");
  s = passUntil(s, () => false);
  s = choose(s, optionNaming(s, installed));
  s = choose(s, optionNaming(s, "new_remote"));
  const zone = s.cards[installed]?.zone ?? "";
  const remote = /^server:(.+):root$/.exec(zone)?.[1];
  if (!remote) throw new Error(`${installed} was not installed (${zone})`);
  s = passUntil(s, (x) => accessOffers(x).length > 0 || !x.run);
  // Still in the breach: the second Ganked! is a candidate.
  expect(accessOffers(s)).toEqual(["ganked-2"]);
  return { s, remote };
}

/** The new remote's root as the Runner's view shows it. */
function runnerSeesRoot(s: GameState, remote: string) {
  const server = engineIdView(s, "runner").servers.find((x) => x.id === remote);
  return server?.root.map((card) => ({
    title: card.title,
    rezzed: card.rezzed,
  }));
}

describe("a card accessed in HQ and then installed during the breach (CR 7.3.1a, 1.12.2)", () => {
  it("the Runner's view still shows the accessed card after the Corp installs it facedown (CR 7.3.1a)", () => {
    const { s, remote } = installDuringBreach("accessed-card");
    expect(s.cards["accessed-card"]?.faceup).toBe(false);
    expect(runnerSeesRoot(s, remote)).toEqual([
      { title: "PAD Campaign", rezzed: false },
    ]);
  });

  it("control: an HQ card the Runner did not access is hidden once installed facedown (CR 7.3.1a's example)", () => {
    const { s, remote } = installDuringBreach("other-card");
    expect(s.cards["other-card"]?.faceup).toBe(false);
    expect(runnerSeesRoot(s, remote)).toEqual([{ title: null, rezzed: false }]);
  });
});
