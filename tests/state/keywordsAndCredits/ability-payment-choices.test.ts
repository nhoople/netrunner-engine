/**
 * The choices a card's ability gives a player who may pay for it: who
 * chooses, what is offered, and what each option reads. X goes only as high
 * as that player can pay (CR 1.16.1), and "may" lets them decline.
 *
 * Set directly: credits and tags, since how a player came by them is not what
 * these tests are about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const read = (s: GameState) => ({
  who: s.pendingChoice?.chooser,
  labels: s.pendingChoice?.options.map((o) => o.label),
});

const asked = (s: GameState) => !!s.pendingChoice;

const use = (s: GameState, cardId: string, abilityId: string) =>
  act(s, { type: "use_paid_ability", cardId, abilityId });

/** The Runner's turn, with `cards` in their grip and `credits` to spend. */
function runnerTurn(cards: string[], credits: number): GameState {
  const s = toRunnerAction(endTurn(newGame({ grip: cards })));
  s.runner.credits = credits;
  return s;
}

/** A run on HQ in an encounter with `ice`, the Runner's `card` installed. */
function encounterWith(ice: string, cards: string[]): GameState {
  let s = newGame({ hq: [ice], grip: cards });
  s = toRunnerAction(endTurn(corpInstall(s, `${ice}-1`, { ice: "hq" })));
  s.runner.credits = 12;
  for (const card of new Set(cards)) s = runnerInstall(s, `${card}-1`);
  return s;
}

const meet = (s: GameState, ice: string) =>
  startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });

/** Run HQ and come back to the Runner's next action. */
function runHq(s: GameState, rezzing: string[] = []): GameState {
  const after = walk(
    act(s, { type: "basic_run", serverId: "hq" }),
    (x) => !x.run,
    { rez: rezzing },
  );
  return toRunnerAction(after);
}

describe("paying X credits for an ability (CR 1.16.1)", () => {
  it("Fawkes: the Runner chooses X from 1, as high as they can pay with a stealth card's credit, or declines", () => {
    let s = meet(
      encounterWith("neural-katana", ["fawkes", "cloak"]),
      "neural-katana",
    );
    s.runner.credits = 2;
    s = use(s, "fawkes-1", "fawkes-pump");
    expect(read(s)).toEqual({
      who: "runner",
      labels: [
        "Spend 1¢ (≥1 stealth): +1 strength this run",
        "Spend 2¢ (≥1 stealth): +2 strength this run",
        "Spend 3¢ (≥1 stealth): +3 strength this run",
        "Decline",
      ],
    });
  });

  it("Paperclip: the Runner chooses X, no higher than their credits, or declines", () => {
    let s = meet(encounterWith("ice-wall", ["paperclip"]), "ice-wall");
    s.runner.credits = 2;
    s = use(s, "paperclip-1", "paperclip-x");
    expect(read(s)).toEqual({
      who: "runner",
      labels: [
        "Spend 0¢: +0 strength, break up to 0",
        "Spend 1¢: +1 strength, break up to 1",
        "Spend 2¢: +2 strength, break up to 2",
        "Decline",
      ],
    });
  });

  it("Matryoshka: the Runner chooses how many subroutines to break", () => {
    let s = encounterWith("enigma", ["matryoshka", "matryoshka"]);
    s = use(toRunnerAction(s), "matryoshka-1", "matryoshka-host");
    s = meet(s, "enigma");
    s.runner.credits = 2;
    s = use(s, "matryoshka-1", "matryoshka-break");
    expect(read(s)).toEqual({
      who: "runner",
      labels: [
        "Pay 1¢, turn hosted facedown, break 1",
        "Pay 2¢, turn hosted facedown, break 2",
      ],
    });
  });

  it("Corporate Troubleshooter: the Corp chooses X, no higher than their credits", () => {
    let s = newGame({ hq: ["corporate-troubleshooter", "ice-wall"] });
    s = corpInstall(s, "corporate-troubleshooter-1", { root: "hq" });
    s = rez(s, "corporate-troubleshooter-1");
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "hq" }));
    s = act(meet(s, "ice-wall"), { type: "pass_window" });
    s.corp.credits = 2;
    s = use(s, "corporate-troubleshooter-1", "ct-fortify");
    expect(read(s)).toEqual({
      who: "corp",
      labels: [
        "Spend 1¢: Ice Wall +1 strength this turn",
        "Spend 2¢: Ice Wall +2 strength this turn",
      ],
    });
  });

  it("Misdirection: the Runner chooses how many tags to remove, no more than they can pay for, or declines", () => {
    let s = toRunnerAction(
      runnerInstall(runnerTurn(["misdirection"], 5), "misdirection-1"),
    );
    s.runner.tags = 3;
    s.runner.credits = 2;
    s = use(s, "misdirection-1", "misdirection-remove-tags");
    expect(read(s)).toEqual({
      who: "runner",
      labels: [
        "Spend 1¢: remove 1 tag(s)",
        "Spend 2¢: remove 2 tag(s)",
        "Decline",
      ],
    });
  });

  it("Political Operative: the Runner chooses any X they can pay, and each choice names the card it would trash (CR 1.16.2c)", () => {
    let s = newGame({
      hq: ["pad-campaign", "adonis-campaign"],
      grip: ["political-operative"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "adonis-campaign-1", "new");
    s = rez(s, "pad-campaign-1");
    s.corp.credits = 9;
    s = runHq(toRunnerAction(endTurn(s)), ["adonis-campaign-1"]);
    s = runnerInstall(s, "political-operative-1");
    const trash = (credits: number) => {
      const at = structuredClone(s);
      at.runner.credits = credits;
      return read(
        use(at, "political-operative-1", "political-operative-trash"),
      );
    };
    expect(trash(4)).toEqual({
      who: "runner",
      labels: [
        "X = 0: pay 0[credit], trash nothing",
        "X = 1: pay 1[credit], trash nothing",
        "X = 2: pay 2[credit], trash nothing",
        "X = 3: pay 3[credit], trash Adonis Campaign",
        "X = 4: pay 4[credit], trash PAD Campaign",
      ],
    });
    expect(trash(3).labels?.at(-1)).toBe(
      "X = 3: pay 3[credit], trash Adonis Campaign",
    );
  });

  it("Rubicon Switch: the Runner is offered the ice rezzed this turn, at its printed rez cost", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["rubicon-switch"] });
    s = toRunnerAction(endTurn(corpInstall(s, "ice-wall-1", { ice: "hq" })));
    s = runHq(runnerInstall(s, "rubicon-switch-1"), ["ice-wall-1"]);
    s = use(s, "rubicon-switch-1", "rubicon-switch-derez");
    expect(read(s)).toEqual({
      who: "runner",
      labels: ["Pay 1¢: Derez Ice Wall"],
    });
  });

  it("Angel Arena: the Runner chooses X as it is installed (CR 8.5.11b)", () => {
    const s = runnerInstall(runnerTurn(["angel-arena"], 2), "angel-arena-1");
    expect(read(s)).toEqual({
      who: "runner",
      labels: [
        "Place 0 power counter(s) (pay 0¢)",
        "Place 1 power counter(s) (pay 1¢)",
        "Place 2 power counter(s) (pay 2¢)",
      ],
    });
  });

  it("Brain Rewiring: the Corp may spend credits, and chooses how many, no more than they have", () => {
    let s = newGame({
      hq: ["brain-rewiring"],
      grip: ["sure-gamble", "diesel", "dirty-laundry"],
    });
    s = installAndScore(s, "brain-rewiring-1");
    expect(read(s)).toEqual({
      who: "corp",
      labels: [
        "Spend credits; Runner bottoms that many then draws 1",
        "Decline",
      ],
    });
    s.corp.credits = 2;
    s = takeOffer(s);
    expect(read(s)).toEqual({ who: "corp", labels: ["Spend 1¢", "Spend 2¢"] });
  });

  it("Counter Surveillance: the Runner chooses how many cards to access, no more than they paid for", () => {
    let s = runnerInstall(
      runnerTurn(["counter-surveillance"], 5),
      "counter-surveillance-1",
    );
    s = toRunnerAction(s);
    s.runner.tags = 2;
    s = use(s, "counter-surveillance-1", "counter-surveillance-run");
    s = walk(act(s, { type: "choose_option", optionId: "run:hq" }), asked);
    s = takeOffer(s, "Counter Surveillance");
    expect(read(s)).toEqual({
      who: "runner",
      labels: ["Access 0 cards", "Access 1 card(s)", "Access 2 card(s)"],
    });
  });

  it("Alexa Belsky: the Runner pays 2 credits for each random card that stays in HQ, or declines", () => {
    let s = newGame({ hq: ["alexa-belsky", "hedge-fund", "ice-wall"] });
    s = rez(corpInstall(s, "alexa-belsky-1", "new"), "alexa-belsky-1");
    s = use(s, "alexa-belsky-1", "alexa-shuffle");
    expect(read(s)).toEqual({
      who: "runner",
      labels: [
        "Decline (shuffle all HQ into R&D)",
        "Pay 2¢: 1 random HQ card(s) stay in HQ",
        "Pay 4¢: 2 random HQ card(s) stay in HQ",
      ],
    });
  });
});

describe("an ability a player may pay for (CR 9.6.9)", () => {
  it("Clyde Van Rite: the Runner chooses between paying 1 credit and trashing their top card", () => {
    let s = newGame({ hq: ["clyde-van-rite"] });
    s = rez(corpInstall(s, "clyde-van-rite-1", "new"), "clyde-van-rite-1");
    s = toTurnBeginChoice(toRunnerAction(endTurn(s)), "corp");
    expect(read(s)).toEqual({
      who: "runner",
      labels: ["Pay 1¢", "Trash the top card of the stack"],
    });
  });

  it("Clyde Van Rite: the credit the Runner pays leaves their pool, and the stack stays as it is", () => {
    let s = newGame({ hq: ["clyde-van-rite"] });
    s = rez(corpInstall(s, "clyde-van-rite-1", "new"), "clyde-van-rite-1");
    s = toTurnBeginChoice(toRunnerAction(endTurn(s)), "corp");
    const stack = [...s.runner.deck];
    s.runner.credits = 3;
    s = takeOffer(s, "Pay 1¢");
    expect(s.runner.credits).toBe(2);
    expect(s.runner.deck).toEqual(stack);
  });

  it("Algernon: with 1 credit the Runner is asked nothing", () => {
    let s = runnerInstall(runnerTurn(["algernon"], 5), "algernon-1");
    s = endTurn(s);
    s.runner.credits = 1;
    s = toRunnerAction(endTurn(toCorpAction(s)));
    expect(s.runner).toMatchObject({ credits: 1, clicks: 4 });
  });

  it("Darwin: with no credits the Runner can only decline", () => {
    const s = endTurn(runnerInstall(runnerTurn(["darwin"], 5), "darwin-1"));
    s.runner.credits = 0;
    expect(read(toTurnBeginChoice(s, "runner"))).toEqual({
      who: "runner",
      labels: ["Decline"],
    });
  });

  it("Algernon: the Runner may pay 2 credits to gain a click", () => {
    const s = runnerInstall(runnerTurn(["algernon"], 5), "algernon-1");
    expect(read(toTurnBeginChoice(s, "runner"))).toEqual({
      who: "runner",
      labels: ["Pay 2¢ to gain [click]", "Decline"],
    });
  });

  it("Darwin: the Runner may pay 1 credit to place a virus counter", () => {
    const s = runnerInstall(runnerTurn(["darwin"], 5), "darwin-1");
    expect(read(toTurnBeginChoice(s, "runner"))).toEqual({
      who: "runner",
      labels: ["Pay 1¢: place 1 virus counter(s)", "Decline"],
    });
  });

  it("Bug: the Runner may pay 2 credits to see the card the Corp drew", () => {
    const s = runnerInstall(runHq(runnerTurn(["bug"], 5)), "bug-1");
    s.runner.credits = 5;
    expect(read(toTurnBeginChoice(s, "corp"))).toEqual({
      who: "runner",
      labels: ["Pay 2¢ to reveal the card the Corp drew", "Decline"],
    });
  });

  it("Neurostasis: the Corp may pay 3 credits when it is accessed", () => {
    let s = newGame({ hq: ["neurostasis"], grip: ["corroder"] });
    s = advance(corpInstall(s, "neurostasis-1", "new"), "neurostasis-1");
    s = runnerInstall(toRunnerAction(endTurn(s)), "corroder-1");
    s = walk(act(s, { type: "basic_run", serverId: "remote-1" }), asked);
    expect(read(s)).toEqual({
      who: "corp",
      labels: ["Pay 3¢: shuffle 1 installed Runner card(s)", "Decline"],
    });
  });

  it.each([
    [2, 1, ["Decline"]],
    [3, 0, ["Pay 3¢: shuffle 0 installed Runner card(s)", "Decline"]],
  ])(
    "Neurostasis: a Corp with %i credits and %i advancements on it is offered %j (CR 1.16.1)",
    (credits, advancements, labels) => {
      let s = newGame({ hq: ["neurostasis"], grip: ["corroder"] });
      s = corpInstall(s, "neurostasis-1", "new");
      if (advancements > 0) s = advance(s, "neurostasis-1");
      s = runnerInstall(toRunnerAction(endTurn(s)), "corroder-1");
      s.corp.credits = credits;
      s = walk(act(s, { type: "basic_run", serverId: "remote-1" }), asked);
      expect(read(s)).toEqual({ who: "corp", labels });
    },
  );

  it("Nihongai Grid: the Corp may look at the top of R&D after a successful run by a poor Runner", () => {
    let s = newGame({ hq: ["nihongai-grid"] });
    s = rez(
      corpInstall(s, "nihongai-grid-1", { root: "hq" }),
      "nihongai-grid-1",
    );
    s = toRunnerAction(endTurn(s));
    s = walk(act(s, { type: "basic_run", serverId: "hq" }), asked);
    expect(read(s)).toEqual({
      who: "corp",
      labels: ["Look at top 5 of R&D and swap 1 with HQ", "Decline"],
    });
  });

  describe("Guru Davinder prevents Neural EMP's damage and must then be paid for or trashed", () => {
    const GURU = "guru-davinder-1";
    /** Guru Davinder used against Neural EMP, with `credits` in the Runner's pool. */
    function used(credits: number): GameState {
      let s = newGame({ hq: ["neural-emp"], grip: ["guru-davinder"] });
      s = runnerInstall(toRunnerAction(endTurn(s)), GURU);
      s = toCorpAction(endTurn(runHq(s)));
      s.runner.credits = credits;
      s = act(s, { type: "play_operation", cardId: "neural-emp-1" });
      return use(s, GURU, "guru-prevent-all");
    }

    it("with exactly 4 credits the Runner chooses, and paying keeps it", () => {
      const s = used(4);
      expect(read(s)).toEqual({
        who: "runner",
        labels: ["Pay 4¢ to keep Guru Davinder", "Trash Guru Davinder"],
      });
      const kept = takeOffer(s, "Pay 4¢ to keep Guru Davinder");
      expect(kept.runner.credits).toBe(0);
      expect(kept.cards[GURU]!.zone).toBe("runner:installed");
    });

    it("with 3 credits it is trashed and nothing is paid (CR 1.16.1)", () => {
      const s = used(3);
      expect(s.pendingChoice).toBeNull();
      expect(s.cards[GURU]!.zone).toBe("runner:heap");
      expect(s.runner.credits).toBe(3);
    });
  });
});

describe("installing at a lower cost (CR 8.5.6b)", () => {
  /** Modded played with 9 credits, Gordian Blade chosen, `card` installed. */
  function modded(card: string): GameState {
    let s = runnerTurn(["modded", "gordian-blade", card, "sure-gamble"], 12);
    s = play(runnerInstall(s, `${card}-1`), "modded-1");
    return takeOffer(s, "Gordian Blade");
  }

  it("Dhegdheer: the Runner chooses where the program goes, each place with its cost", () => {
    const s = modded("dhegdheer");
    expect(s.pendingChoice?.prompt).toBe(
      "Choose where to install Gordian Blade.",
    );
    expect(read(s)).toEqual({
      who: "runner",
      labels: ["In the rig (1¢)", "On Dhegdheer (0¢)"],
    });
  });

  it("Patchwork: the Runner may trash a card from their grip to pay 2 less", () => {
    const s = modded("patchwork");
    expect(s.pendingChoice?.prompt).toBe(
      "Patchwork: trash a card from your grip to install Gordian Blade paying 2¢ less.",
    );
    expect(read(s).who).toBe("runner");
    expect(read(s).labels).toContain("Do not use Patchwork");
    expect(read(s).labels).toContain(
      "Trash Sure Gamble from the grip (2¢ less)",
    );
  });
});
