/**
 * Reveals and exposes, as each seat sees them (TL-backfill-5, group B).
 *
 * CR 1.21.3: "To reveal a card is to show its front face to all players,
 * then return it to its previous state." CR 1.21.4: "To expose a card is to
 * reveal it, except that only installed, unrezzed cards can be exposed."
 * CR 1.21.6: a card a resolving ability reveals "remains visible to the
 * relevant player(s) until the entire ability is finished resolving or the
 * card moves to a different location". CR 1.14.5 / 1.14.5a: the player an
 * effect names carries it out, and a trigger that cares who performed an
 * effect is met only when that player did. A spectator sees open
 * information only (CR 10.2.3a); a revealed card is shown to all players.
 *
 * Every outcome is read from a seat's view (`getPublicView`,
 * `engineIdView`): a seat "names" a card when its view carries the card's
 * title (or, for a card the seat may hold by id, its id).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  corpInstall,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HARISHCHANDRA = "harishchandra-ent-where-youre-the-star";
const HYOUBU = "hyoubu-institute-absolute-clarity";

/** Take `action`, which `legalActions` must list, with no driver answering anything. */
function step(s: GameState, action: Action): GameState {
  const listed = legalActions(s).some(
    (a) => JSON.stringify(a) === JSON.stringify(action),
  );
  if (!listed) {
    throw new Error(
      `${JSON.stringify(action)} is not legal at ${s.timingKey}: ${legalActions(
        s,
      )
        .map((a) => JSON.stringify(a))
        .join(" | ")}`,
    );
  }
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/** Answer the open choice with the option whose label, as `viewer` sees it, is `label`. */
function chooseByLabel(s: GameState, viewer: Viewer, label: string) {
  const options = getPublicView(s, viewer).pendingChoice?.options ?? [];
  const option = options.find((o) => o.label === label);
  if (!option) {
    throw new Error(
      `no option "${label}" at ${s.timingKey}: ${options.map((o) => o.label).join(", ")}`,
    );
  }
  return step(s, { type: "choose_option", optionId: option.id });
}

/** Whether anything in `viewer`'s view carries `text` (a title or an engine id). */
function names(s: GameState, viewer: Viewer, text: string): boolean {
  return JSON.stringify(engineIdView(s, viewer)).includes(text);
}

/** The Corp's credits as a seat sees them (open information, CR 10.2.3a). */
function corpCredits(s: GameState): number {
  return getPublicView(s, "corp").self.credits;
}

/** In a run with no choice open, pass or continue until `stop` holds. */
function walkRun(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 60; i++) {
    if (stop(s)) return s;
    if (s.pendingChoice) {
      throw new Error(`walkRun: a choice opened at ${s.timingKey}`);
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`walkRun: stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  throw new Error(`walkRun: stop not reached (at ${s.timingKey})`);
}

describe("Harishchandra Ent.: the tagged Runner plays with the grip revealed (CR 1.21.3, 10.2.3b)", () => {
  function game(tags: number): GameState {
    const s = newGame({
      corpIdentity: HARISHCHANDRA,
      grip: ["sure-gamble", "infiltration"],
    });
    // Set directly: how the Runner came to hold the tag is not what this tests.
    s.runner.tags = tags;
    return s;
  }

  it("while the Runner is tagged, the Corp's and the spectator's views list every grip card", () => {
    const s = game(1);
    const grip = [...s.runner.hand];
    expect(grip).toEqual(
      expect.arrayContaining(["sure-gamble-1", "infiltration-1"]),
    );
    for (const viewer of ["corp", "spectator"] as const) {
      expect(
        anyOrder(engineIdView(s, viewer).opponent.revealedHand ?? []),
        viewer,
      ).toEqual(anyOrder(grip));
    }
  });

  it("control: with no tag, neither the Corp's nor the spectator's view names a grip card", () => {
    const s = game(0);
    for (const viewer of ["corp", "spectator"] as const) {
      expect(
        engineIdView(s, viewer).opponent.revealedHand,
        viewer,
      ).toBeUndefined();
      for (const id of s.runner.hand) {
        expect(names(s, viewer, id), `${viewer} names ${id}`).toBe(false);
      }
      expect(names(s, viewer, "Sure Gamble"), viewer).toBe(false);
    }
  });
});

describe("Invasion of Privacy: the grip is revealed while the ability resolves, then hidden again (CR 1.21.3, 1.21.6)", () => {
  // The Runner's grip: the default card (Marjanah) and the two dealt.
  const GRIP_TITLES = ["Marjanah", "Sure Gamble", "Infiltration"];

  function game(): GameState {
    const s = newGame({
      hq: ["invasion-of-privacy"],
      grip: ["sure-gamble", "infiltration"],
    });
    expect(s.runner.tags).toBe(0);
    return s;
  }

  function playIt(s: GameState): GameState {
    return step(s, {
      type: "play_operation",
      cardId: "invasion-of-privacy-1",
    });
  }

  it("control: before the operation, neither the Corp nor the spectator sees the grip's cards", () => {
    const s = game();
    for (const viewer of ["corp", "spectator"] as const) {
      for (const title of GRIP_TITLES) {
        expect(names(s, viewer, title), `${viewer}: ${title}`).toBe(false);
      }
    }
  });

  it("on a successful trace, the Corp and the spectator see every grip card while the Corp chooses what to trash", () => {
    const s = playIt(game());
    // Still inside the ability: the Corp's choice of what to trash is open.
    expect(s.pendingChoice?.chooser).toBe("corp");
    for (const viewer of ["corp", "spectator"] as const) {
      for (const title of GRIP_TITLES) {
        expect(names(s, viewer, title), `${viewer}: ${title}`).toBe(true);
      }
    }
  });

  it("after the ability finishes, the grip is hidden again: no view lists it and the Corp's and spectator's views hold no grip card id", () => {
    let s = playIt(game());
    s = step(s, { type: "choose_option", optionId: "done" });
    expect(s.pendingChoice).toBeNull();
    s = toCorpAction(s);
    for (const viewer of ["corp", "spectator"] as const) {
      expect(
        engineIdView(s, viewer).opponent.revealedHand,
        viewer,
      ).toBeUndefined();
      for (const id of s.runner.hand) {
        expect(names(s, viewer, id), `${viewer} names ${id}`).toBe(false);
      }
    }
  });
});

describe("Hyoubu Institute: the Corp's own reveals (CR 1.21.3, 1.14.5)", () => {
  function slashAndBurn(identity?: string) {
    let s = newGame({
      ...(identity ? { corpIdentity: identity } : {}),
      hq: ["slash-and-burn-agriculture", "hostile-takeover"],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = toCorpAction(s);
    const before = corpCredits(s);
    s = step(s, {
      type: "use_paid_ability",
      cardId: "slash-and-burn-agriculture-1",
      abilityId: "sab-expend",
    });
    return { s, before };
  }

  it("Slash and Burn Agriculture's reveal is seen by the Runner and the spectator, and Hyoubu gains 1 credit for it", () => {
    const { s: during, before } = slashAndBurn(HYOUBU);
    for (const viewer of ["runner", "spectator"] as const) {
      expect(names(during, viewer, "Slash and Burn Agriculture"), viewer).toBe(
        true,
      );
    }
    // Finish: place the counters on the only installed card it may advance.
    const option = during.pendingChoice?.options[0];
    const after = option
      ? step(during, { type: "choose_option", optionId: option.id })
      : during;
    // Paid 1 credit, gained 1 for the first reveal this turn.
    expect(corpCredits(after)).toBe(before);
  });

  it("control: as another identity, the same ability only costs its 1 credit", () => {
    const { s: during, before } = slashAndBurn();
    const option = during.pendingChoice?.options[0];
    const after = option
      ? step(during, { type: "choose_option", optionId: option.id })
      : during;
    expect(corpCredits(after)).toBe(before - 1);
  });

  it("Tocsin's reveals (Tocsin, then the barrier and sentry found) are seen by the Runner and the spectator, and Hyoubu gains 1 credit only once", () => {
    let s = newGame({
      corpIdentity: HYOUBU,
      hq: ["tocsin"],
      rd: ["hedge-fund", "pad-campaign", "ice-wall", "rototurret"],
    });
    for (const viewer of ["runner", "spectator"] as const) {
      for (const title of ["Tocsin", "Ice Wall", "Rototurret"]) {
        expect(names(s, viewer, title), `${viewer} before: ${title}`).toBe(
          false,
        );
      }
    }
    const before = corpCredits(s);
    s = step(s, {
      type: "use_paid_ability",
      cardId: "tocsin-1",
      abilityId: "tocsin-search",
    });
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      // Up to 1 barrier and up to 1 sentry: take each one offered.
      const take = s.pendingChoice.options.find(
        (o) => o.id.includes("ice-wall") || o.id.includes("rototurret"),
      );
      if (!take) break;
      s = step(s, { type: "choose_option", optionId: take.id });
    }
    for (const viewer of ["runner", "spectator"] as const) {
      for (const title of ["Tocsin", "Ice Wall", "Rototurret"]) {
        expect(names(s, viewer, title), `${viewer}: ${title}`).toBe(true);
      }
    }
    // Paid 1 credit; gained 1 for the first reveal this turn, none for the rest.
    expect(corpCredits(s)).toBe(before);
  });
});

describe("Runner cards that make the Corp reveal from HQ: the Corp reveals, so Hyoubu Institute gains (CR 1.14.5, 1.14.5a, 1.21.3)", () => {
  /**
   * Hyoubu Corp whose HQ holds only Hedge Fund (the default asset is
   * installed), at the Runner's first action with `install` installed.
   */
  function runnerTurn(grip: string[], install?: string): GameState {
    let s = newGame({ corpIdentity: HYOUBU, hq: ["hedge-fund"], grip });
    s = corpInstall(s, "corp-asset-1", "new");
    s = toRunnerAction(s);
    expect(s.corp.hand).toEqual(["hedge-fund-1"]);
    if (install) s = toRunnerAction(runnerInstall(s, install));
    return s;
  }

  it("Enhanced Vision: on the first successful run the Runner and the spectator see the revealed HQ card, and the Corp gains 1 credit", () => {
    let s = runnerTurn(["enhanced-vision"], "enhanced-vision-1");
    for (const viewer of ["runner", "spectator"] as const) {
      expect(names(s, viewer, "Hedge Fund"), `${viewer} before`).toBe(false);
    }
    const before = corpCredits(s);
    s = step(s, { type: "basic_run", serverId: "archives" });
    s = walkRun(s, (x) => !!x.pendingChoice);
    expect(s.run?.phase).toBe("success");
    s = chooseByLabel(s, "runner", "Enhanced Vision");
    for (const viewer of ["runner", "spectator"] as const) {
      expect(names(s, viewer, "Hedge Fund"), viewer).toBe(true);
    }
    expect(corpCredits(s)).toBe(before + 1);
  });

  it("Reflection: when the Runner jacks out the Runner and the spectator see the revealed HQ card, and the Corp gains 1 credit", () => {
    let s = runnerTurn(["reflection"], "reflection-1");
    for (const viewer of ["runner", "spectator"] as const) {
      expect(names(s, viewer, "Hedge Fund"), `${viewer} before`).toBe(false);
    }
    const before = corpCredits(s);
    s = step(s, { type: "basic_run", serverId: "archives" });
    s = walkRun(s, (x) => legalActions(x).some((a) => a.type === "jack_out"));
    s = step(s, { type: "jack_out" });
    expect(s.run).toBeNull();
    for (const viewer of ["runner", "spectator"] as const) {
      expect(names(s, viewer, "Hedge Fund"), viewer).toBe(true);
    }
    expect(corpCredits(s)).toBe(before + 1);
  });

  it("Shred: when the Corp reveals and trashes from HQ to end the run, the Runner and the spectator see the card, and the Corp gains 1 credit", () => {
    let s = newGame({
      corpIdentity: HYOUBU,
      hq: ["pad-campaign", "ice-wall", "hedge-fund"],
      grip: ["shred"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: "remote-1" });
    s = corpInstall(s, "corp-asset-1", "new");
    s = toRunnerAction(s);
    expect(s.corp.hand).toEqual(["hedge-fund-1"]);
    s = step(s, {
      type: "play_event",
      cardId: "shred-1",
      serverId: "remote-1",
    });
    s = walkRun(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1",
      ),
    );
    s = step(s, { type: "rez_ice", cardId: "ice-wall-1" });
    // The Runner breaks nothing: Ice Wall's subroutine would end the run.
    s = walkRun(s, (x) => x.pendingChoice?.chooser === "corp");
    for (const viewer of ["runner", "spectator"] as const) {
      expect(names(s, viewer, "Hedge Fund"), `${viewer} before`).toBe(false);
    }
    const before = corpCredits(s);
    s = chooseByLabel(
      s,
      "corp",
      "Reveal and trash 1 card(s) from HQ at random to end the run",
    );
    expect(s.run).toBeNull();
    for (const viewer of ["runner", "spectator"] as const) {
      expect(names(s, viewer, "Hedge Fund"), viewer).toBe(true);
    }
    expect(corpCredits(s)).toBe(before + 1);
  });
});

describe("Infiltration: an exposed card is shown, then returns facedown and unrezzed (CR 1.21.3, 1.21.4, 1.14.5a)", () => {
  function exposed(): { s: GameState; before: number } {
    let s = newGame({
      corpIdentity: HYOUBU,
      hq: ["pad-campaign"],
      grip: ["infiltration"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = toRunnerAction(s);
    for (const viewer of ["runner", "spectator"] as const) {
      expect(names(s, viewer, "PAD Campaign"), `${viewer} before`).toBe(false);
    }
    const before = corpCredits(s);
    s = step(s, { type: "play_event", cardId: "infiltration-1" });
    s = chooseByLabel(s, "runner", "Expose 1 card");
    // The Corp may be offered a rez before the expose; it declines.
    if (s.pendingChoice?.options.some((o) => o.id === "decline-rez")) {
      s = step(s, { type: "choose_option", optionId: "decline-rez" });
    }
    expect(s.pendingChoice).toBeNull();
    return { s, before };
  }

  it("the Runner and the spectator see the exposed card", () => {
    const { s } = exposed();
    for (const viewer of ["runner", "spectator"] as const) {
      expect(names(s, viewer, "PAD Campaign"), viewer).toBe(true);
    }
  });

  it("once Infiltration has finished, the card is in its server facedown and unrezzed in the Runner's and the spectator's views; the Corp still sees its title (CR 1.21.2a)", () => {
    const s = toRunnerAction(exposed().s);
    for (const viewer of ["runner", "spectator", "corp"] as const) {
      const root = engineIdView(s, viewer)
        .servers.flatMap((sv) => sv.root)
        .find((c) => c.id === "pad-campaign-1");
      expect(root, viewer).toBeDefined();
      expect(root!.rezzed, viewer).toBe(false);
      expect(root!.title, viewer).toBe(
        viewer === "corp" ? "PAD Campaign" : null,
      );
      if (viewer !== "corp") expect(root!.type, viewer).toBeNull();
    }
  });

  it("control: the Runner exposes, not the Corp, so Hyoubu Institute gains nothing (CR 1.14.5a)", () => {
    const { s, before } = exposed();
    expect(corpCredits(s)).toBe(before);
  });
});
