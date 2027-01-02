/**
 * Choices of which card's counters are placed, moved or removed (CR 1.9.2,
 * 1.15.2b): who chooses, every card offered and how it is named, whether the
 * player may decline, and that the counters go where the answer says. Each
 * test reads the whole choice, so a card offered by mistake, a wrong count in
 * a label or a choice handed to the other player fails it.
 *
 * Every board is reached by legal moves from `newGame`; credits are set once.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { countersOn } from "../../../src/state/counters/counters.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const virus = (s: GameState, id: string) => countersOn(s, id, "virus");
const adv = (s: GameState, id: string) => countersOn(s, id, "advancement");

/** The open choice as its player reads it: who chooses, then each option. */
const asked = (s: GameState) => [
  s.pendingChoice?.chooser,
  ...(s.pendingChoice?.options ?? []).map((o) => o.label),
];
const pick = (s: GameState, label: string): GameState => {
  const found = s.pendingChoice!.options.filter((o) => o.label === label);
  expect(found, label).toHaveLength(1);
  return act(s, { type: "choose_option", optionId: found[0]!.id });
};

const installCredits = (s: GameState, id: string) =>
  s.cards[id]!.installCost ?? 0;

/** The Runner's first action, `cards` installed in order, both players with 40 credits. */
function rig(deal: Deal, cards: string[], corp?: (s: GameState) => GameState) {
  let s = newGame({
    rd: Array<string>(8).fill("hedge-fund"),
    stack: Array<string>(8).fill("sure-gamble"),
    ...deal,
  });
  s.corp.credits = 40;
  s = endTurn(corp ? corp(s) : s);
  s.runner.credits = 40;
  s.runner.clicks = 8;
  return cards.reduce(runnerInstall, s);
}

const runArchives = (s: GameState) =>
  passRun(startRun(s, "archives", "initiation", null));

describe("virus counters: which card gets them or loses them (CR 1.9.2, 1.15.2b)", () => {
  it("Knobkierie: the Runner chooses between both installed virus programs, and no other program is offered", () => {
    const grip = ["knobkierie", "medium", "imp", "gordian-blade"];
    let s = rig(
      { grip },
      grip.map((id) => `${id}-1`),
    );
    s = takeOffer(runArchives(s));
    expect(asked(s)).toEqual([
      "runner",
      "Place 1 virus on Medium",
      "Place 1 virus on Imp",
    ]);
    s = pick(s, "Place 1 virus on Imp");
    expect([virus(s, "medium-1"), virus(s, "imp-1")]).toEqual([0, 3]);
  });

  it("Contaminate: the Runner chooses between the installed cards with no virus counter, so Imp with 2 is not offered", () => {
    let s = rig({ grip: ["contaminate", "imp", "gordian-blade", "medium"] }, [
      "imp-1",
      "gordian-blade-1",
      "medium-1",
    ]);
    s = play(s, "contaminate-1");
    expect(asked(s)).toEqual([
      "runner",
      "Place 3 virus on Gordian Blade",
      "Place 3 virus on Medium",
    ]);
    s = pick(s, "Place 3 virus on Gordian Blade");
    expect([virus(s, "gordian-blade-1"), virus(s, "medium-1")]).toEqual([3, 0]);
  });

  it("Surge: with counters placed on Medium and Imp this turn, the Runner chooses one, and Gordian Blade, which got none, is not offered", () => {
    let s = rig(
      { grip: ["surge", "knobkierie", "medium", "gordian-blade", "imp"] },
      ["knobkierie-1", "medium-1", "gordian-blade-1", "imp-1"],
    );
    s = takeOffer(runArchives(s));
    s = toRunnerAction(pick(s, "Place 1 virus on Medium"));
    s = play(s, "surge-1");
    expect(asked(s)).toEqual([
      "runner",
      "Place 2 virus on Medium",
      "Place 2 virus on Imp",
    ]);
    s = pick(s, "Place 2 virus on Medium");
    expect([virus(s, "medium-1"), virus(s, "imp-1")]).toEqual([3, 2]);
  });

  it('The Nihilist: after removing 1 of "any 2 virus counters", the Runner chooses where the second comes from and cannot decline it', () => {
    let s = rig({ grip: ["the-nihilist", "imp"] }, ["the-nihilist-1", "imp-1"]);
    s = toTurnBeginChoice(toCorpAction(endTurn(s)), "runner");
    s = pick(s, "Remove 1 virus from Imp");
    expect(asked(s)).toEqual([
      "runner",
      "Remove 1 virus from The Nihilist",
      "Remove 1 virus from Imp",
    ]);
    const other = pick(s, "Remove 1 virus from The Nihilist");
    expect([virus(other, "the-nihilist-1"), virus(other, "imp-1")]).toEqual([
      1, 1,
    ]);
    s = pick(s, "Remove 1 virus from Imp");
    expect([virus(s, "the-nihilist-1"), virus(s, "imp-1")]).toEqual([2, 0]);
    // The 2 are removed: the Corp now decides about the top card of R&D.
    expect(s.pendingChoice?.chooser).toBe("corp");
  });
});

describe("advancement counters: which card gets them (CR 1.9.2, 1.18.2)", () => {
  it("Mumbad Construction Co.: the Corp chooses between the faceup cards, and a facedown one is not offered", () => {
    let s = newGame({
      hq: [
        "mumbad-construction-co",
        "oaktown-renovation",
        "pad-campaign",
        "ice-wall",
      ],
    });
    s.corp.credits = 40;
    s = corpInstall(s, "mumbad-construction-co-1", "new");
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = rez(s, "mumbad-construction-co-1");
    s = startRun(endTurn(s), "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = toCorpAction(endTurn(toRunnerAction(passRun(s))));
    s = corpInstall(s, "oaktown-renovation-1", "new");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "mumbad-construction-co-1",
      abilityId: "mcc-move-adv",
    });
    expect(asked(s)).toEqual([
      "corp",
      "Move advancement to Ice Wall",
      "Move advancement to Oaktown Renovation",
    ]);
    s = pick(s, "Move advancement to Ice Wall");
    expect(
      ["mumbad-construction-co-1", "oaktown-renovation-1", "ice-wall-1"].map(
        (id) => adv(s, id),
      ),
    ).toEqual([0, 0, 1]);
  });

  it("Mumbad Construction Co.: with one faceup card to choose, its counter moves there from Mumbad Construction Co., not from the bank (CR 1.9.2b)", () => {
    let s = newGame({ hq: ["mumbad-construction-co", "oaktown-renovation"] });
    s.corp.credits = 40;
    s = corpInstall(s, "mumbad-construction-co-1", "new");
    s = rez(s, "mumbad-construction-co-1");
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    s = corpInstall(s, "oaktown-renovation-1", "new");
    const moved = applyAction(s, {
      type: "use_paid_ability",
      cardId: "mumbad-construction-co-1",
      abilityId: "mcc-move-adv",
    });
    if (!moved.ok) throw new Error(moved.error);
    expect(
      ["mumbad-construction-co-1", "oaktown-renovation-1"].map((id) =>
        adv(moved.state, id),
      ),
    ).toEqual([0, 1]);
    expect(moved.events.filter((e) => e.kind === "place_counters")).toEqual([
      expect.objectContaining({
        card: "oaktown-renovation-1",
        counter: "advancement",
        amount: 1,
        from: "mumbad-construction-co-1",
      }),
    ]);
  });

  it("Oduduwa: with its new counter it has 1, and the Corp may place 1 on either other piece of ice or decline", () => {
    let s = newGame({ hq: ["oduduwa", "ice-wall", "enigma"] });
    s.corp.credits = 40;
    s = corpInstall(s, "oduduwa-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "enigma-1", { ice: "archives" });
    s = startRun(endTurn(s), "hq", "encounter_ice", 0, { rez: ["oduduwa-1"] });
    expect(asked(s)[0]).toBe("corp");
    expect(asked(s).slice(1).sort()).toEqual([
      "Decline",
      "Place 1 advancement on Enigma",
      "Place 1 advancement on Ice Wall",
    ]);
    const placed = pick(s, "Place 1 advancement on Enigma");
    expect(
      ["oduduwa-1", "ice-wall-1", "enigma-1"].map((id) => adv(placed, id)),
    ).toEqual([1, 0, 1]);
    const declined = pick(s, "Decline");
    expect(
      ["oduduwa-1", "ice-wall-1", "enigma-1"].map((id) => adv(declined, id)),
    ).toEqual([1, 0, 0]);
  });

  it("Trick of Light: the Corp chooses how many of Ice Wall's 3 counters move, 1 or 2", () => {
    let s = newGame({
      hq: ["trick-of-light", "ice-wall", "project-atlas"],
      rd: Array<string>(8).fill("hedge-fund"),
    });
    s.corp.credits = 40;
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "project-atlas-1", "new");
    s = toCorpAction(endTurn(s));
    for (let i = 0; i < 3; i++) s = advance(s, "ice-wall-1");
    s = play(toCorpAction(endTurn(s)), "trick-of-light-1");
    s = takeOffer(s, "move-adv-to:project-atlas-1");
    expect(asked(s)).toEqual(["corp", "Move counters from Ice Wall"]);
    s = pick(s, "Move counters from Ice Wall");
    expect(asked(s)).toEqual([
      "corp",
      "Move 1 counter(s)",
      "Move 2 counter(s)",
    ]);
    const one = pick(s, "Move 1 counter(s)");
    expect([adv(one, "ice-wall-1"), adv(one, "project-atlas-1")]).toEqual([
      2, 1,
    ]);
    const two = pick(s, "Move 2 counter(s)");
    expect([adv(two, "ice-wall-1"), adv(two, "project-atlas-1")]).toEqual([
      1, 2,
    ]);
  });
});

describe("power counters: how many (CR 1.9.2)", () => {
  it("Bug Out Bag: the Runner chooses X up to the 2 credits left, pays it and places that many", () => {
    let s = rig({ grip: ["bug-out-bag"] }, []);
    s.runner.credits = installCredits(s, "bug-out-bag-1") + 2;
    s = runnerInstall(s, "bug-out-bag-1");
    expect(asked(s)).toEqual(["runner", "X = 0", "X = 1", "X = 2"]);
    s = pick(s, "X = 2");
    expect(countersOn(s, "bug-out-bag-1", "power")).toBe(2);
    expect(s.runner.credits).toBe(0);
  });
});

describe("the log tells how many counters a card has, 0 included", () => {
  it("Project Atlas scored with exactly 3 advancement counters gets no agenda counter, and the log says it has 0", () => {
    let s = newGame({ hq: ["project-atlas"] });
    s.corp.credits = 40;
    s = installAndScore(s, "project-atlas-1");
    expect(countersOn(s, "project-atlas-1", "agenda")).toBe(0);
    const line = s.log.find((l) => l.includes("agenda counter(s) past 3"));
    expect(line).toMatch(/→ 0\.$/);
  });
});
