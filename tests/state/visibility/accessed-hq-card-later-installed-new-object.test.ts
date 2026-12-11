/**
 * CR 1.12.1: "An object is an occurrence of a card or counter existing in a
 * particular zone. When a card or counter moves from one zone to another,
 * it becomes a new object."
 *
 * The Runner accesses a card in HQ during a run, and the run ends. On its
 * next turn the Corp installs that card facedown: it is a new object, and a
 * facedown installed card is hidden from the Runner (CR 1.21.1, 10.2.2a).
 * The Runner saw the old object only while accessing it (CR 7.1.2; it stays
 * visible no longer than the breach, CR 7.3.1a), so nothing in the
 * Runner's view of the installed card matches what it saw of the card in
 * HQ: the Runner cannot follow it (CR 10.2.2b).
 *
 * HQ holds PAD Campaign (`seen`) and Marilyn Campaign (`unseen`). The
 * Runner runs HQ and accesses one of them as the random card from HQ
 * (CR 7.3.4a); next turn the Corp installs `seen` in a new remote.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { accessFromHq, putCard } from "../../helpers/setup.js";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return result.state;
}

/** Walk the run passively until the Runner may access a card in the breach. */
function toAccess(s: GameState): GameState {
  for (let i = 0; i < 100; i++) {
    if (!s.run) throw new Error("the run ended before the breach");
    const legal = legalActions(s);
    if (!s.pendingChoice && legal.some((a) => a.type === "access_card")) {
      return s;
    }
    const choice = s.pendingChoice;
    if (choice) {
      if (choice.options.length !== 1) {
        throw new Error(
          `a choice opened at ${s.timingKey}: ${choice.options.map((o) => o.id).join(", ")}`,
        );
      }
      s = step(s, { type: "choose_option", optionId: choice.options[0]!.id });
      continue;
    }
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    s = step(s, next);
  }
  throw new Error("the breach was not reached");
}

/** Walk the run passively to its end, accessing nothing more. */
function toRunEnd(s: GameState): GameState {
  for (let i = 0; i < 100 && s.run; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = step(s, next);
  }
  if (s.run) throw new Error("the run did not end");
  return s;
}

interface Played {
  /** The Runner's view while it accessed the card in HQ. */
  atAccess: ReturnType<typeof getPublicView>;
  /** The state after the Corp installed `seen`. */
  installed: GameState;
  remote: string;
}

/** The Runner accesses `accessed` from HQ; next turn the Corp installs `seen`. */
function play(accessed: "seen" | "unseen"): Played {
  let s = newGame();
  putCard(s, "pad-campaign", "corp:hq", { id: "seen" });
  putCard(s, "marilyn-campaign", "corp:hq", { id: "unseen" });
  s = endTurn(s);
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = toAccess(s);
  s = accessFromHq(s, accessed);
  const atAccess = getPublicView(s, "runner");
  s = toRunEnd(s);
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, "seen", "new");
  return { atAccess, installed: s, remote: serverOf(s, "seen") };
}

function rootOf(s: GameState, viewer: "corp" | "runner", remote: string) {
  const server = getPublicView(s, viewer).servers.find((x) => x.id === remote);
  if (!server) throw new Error(`${viewer} does not see ${remote}`);
  return server.root;
}

describe("a card accessed in HQ and later installed facedown is a new object the Runner cannot follow (CR 1.12.1, 10.2.2a)", () => {
  it("control: while accessing it, the Runner's view names the card it accesses (CR 7.1.2)", () => {
    const { atAccess } = play("seen");
    expect(atAccess.run?.accessingCardId).toEqual(expect.any(String));
  });

  it("the card the Runner accessed in HQ is named nowhere in the Runner's view once the Corp installs it (CR 1.12.1)", () => {
    const { atAccess, installed } = play("seen");
    const seenAs = atAccess.run?.accessingCardId;
    expect(seenAs).toEqual(expect.any(String));
    expect(JSON.stringify(getPublicView(installed, "runner"))).not.toContain(
      seenAs!,
    );
  });

  it("the Runner's view of the installed card shows no face: no title and no type (CR 1.21.1, 10.2.2a)", () => {
    const { installed, remote } = play("seen");
    const root = rootOf(installed, "runner", remote);
    expect(root).toHaveLength(1);
    expect(root[0]!.title).toBeNull();
    expect(root[0]!.type).toBeNull();
  });

  it("the Runner's view of the installed card is the same whether the Runner accessed that card or another (CR 1.12.1, 10.2.2b)", () => {
    const followed = play("seen");
    const other = play("unseen");
    expect(rootOf(followed.installed, "runner", followed.remote)).toEqual(
      rootOf(other.installed, "runner", other.remote),
    );
  });

  it("control: the Corp's view of the installed card names it (CR 1.21.2a)", () => {
    const { installed, remote } = play("seen");
    expect(rootOf(installed, "corp", remote)[0]!.title).toBe("PAD Campaign");
  });
});
