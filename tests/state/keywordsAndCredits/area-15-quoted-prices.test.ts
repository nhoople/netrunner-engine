/**
 * The prices the engine quotes for a move are the prices it then takes
 * (CR 1.16.1, 1.16.2, 1.16.10b), so a table can label a move without
 * working out a price of its own.
 */
import { describe, expect, it } from "vitest";
import {
  additionalClicksToPlay,
  additionalCreditsToPlay,
  basicRemoveTagCreditCost,
  basicTrashResourceCost,
  breakActionPrice,
  corpInstallCostToPay,
  legalActions,
  playActionPrice,
  playPrice,
  quoteRezCost,
  rezActionPrice,
  runActionPrice,
  runnerInstallCostToPay,
  withGripTrashDiscount,
} from "../../../src/index.js";
import { loadCardCatalog } from "../../../src/cards/load.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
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
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { putCard } from "../../helpers/setup.js";

const WALL = "ice-wall-1";
const onHq = { kind: "protect", serverId: "hq" } as const;
const wallOnHq: Action = {
  type: "basic_install",
  cardId: WALL,
  destination: onHq,
};

/** What playing each event and operation in the catalog is quoted at, in its owner's hand. */
function everyPlayQuoted() {
  const board = newGame({});
  return [...loadCardCatalog().values()]
    .filter((def) => def.type === "event" || def.type === "operation")
    .map(({ id, side }) => {
      const s = structuredClone(board);
      const card = putCard(s, id, side === "corp" ? "corp:hq" : "runner:grip");
      return { id, price: playActionPrice(s, card.id) };
    });
}

/** Eden Fragment scored, ice already on HQ, and Diwan on HQ if asked for. */
function edenTurn(diwan: boolean): GameState {
  let s = newGame({
    corpIdentity: "nbn-making-news",
    hq: ["eden-fragment", "enigma", "ice-wall"],
    grip: ["diwan"],
  });
  s = toCorpAction(corpInstall(s, "enigma-1", { ice: "hq" }));
  s = toCorpAction(installAndScore(s, "eden-fragment-1"));
  s = toRunnerAction(endTurn(s));
  if (diwan) {
    s = toRunnerAction(takeOffer(runnerInstall(s, "diwan-1"), "diwan:hq"));
  }
  return toCorpAction(endTurn(s));
}

describe("a quoted price is the price paid (CR 1.16.1, 1.16.2)", () => {
  it("Eden Fragment alone: the first ice each turn is quoted at 0 credits, and costs 0", () => {
    const s = edenTurn(false);
    expect(corpInstallCostToPay(s, WALL, "hq")).toBe(0);
    s.corp.credits = 0;
    const after = act(s, wallOnHq);
    expect(after.corp.credits).toBe(0);
    expect(after.servers.hq!.ice).toContain(WALL);
  });

  it("Eden Fragment with Diwan on HQ: Diwan's additional 1 credit is still quoted and paid, on HQ only (CR 1.16.5a)", () => {
    const s = edenTurn(true);
    expect(corpInstallCostToPay(s, WALL, "hq")).toBe(1);
    expect(corpInstallCostToPay(s, WALL, "rd")).toBe(0);
    expect(corpInstallCostToPay(s, WALL, null)).toBe(0);
    // An id that names no card has no price.
    expect(corpInstallCostToPay(s, "no-such-card", "hq")).toBe(0);
    s.corp.credits = 1;
    expect(act(s, wallOnHq).corp.credits).toBe(0);
    s.corp.credits = 0;
    expect(legalActions(s)).not.toContainEqual(wallOnHq);
  });

  it("with Xanadu installed, Ice Wall's rez is quoted at 2 credits and costs 2", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["xanadu"] });
    s = toCorpAction(corpInstall(s, WALL, { ice: "hq" }));
    s = toRunnerAction(endTurn(s));
    s = toRunnerAction(runnerInstall(s, "xanadu-1"));
    s = startRun(s, "hq", "approach_ice", 0);
    s = act(s, { type: "pass_window" }); // the Corp may rez it next
    expect(quoteRezCost(s, WALL).cost).toBe(2);
    const before = s.corp.credits;
    expect(rez(s, WALL).corp.credits).toBe(before - 2);
  });

  it("Kate's first program each turn is quoted and installed for 1 credit less, the second at its printed cost", () => {
    let s = newGame({
      runnerIdentity: "kate-mac-mccaffrey-digital-tinker",
      grip: ["corroder", "gordian-blade"],
    });
    s = toRunnerAction(endTurn(s));
    s.runner.credits = 10;
    const place = { kind: "installed" } as const;
    expect(runnerInstallCostToPay(s, "corroder-1", place)).toBe(1);
    s = toRunnerAction(runnerInstall(s, "corroder-1"));
    expect(s.runner.credits).toBe(9);
    expect(runnerInstallCostToPay(s, "gordian-blade-1", place)).toBe(4);
    s = toRunnerAction(runnerInstall(s, "gordian-blade-1"));
    expect(s.runner.credits).toBe(5);
  });

  it("SYNC: removing a tag is quoted and paid at 3 credits, and once SYNC is flipped trashing a resource at 0", () => {
    let s = newGame({
      corpIdentity: "sync-everything-everywhere",
      grip: ["daily-casts"],
    });
    s = toRunnerAction(endTurn(s));
    s = toRunnerAction(runnerInstall(s, "daily-casts-1"));
    s.runner.tags = 2;
    s.runner.credits = 3;
    expect(basicRemoveTagCreditCost(s)).toBe(3);
    s = toRunnerAction(act(s, { type: "basic_remove_tag" }));
    expect(s.runner).toMatchObject({ tags: 1, credits: 0 });

    s = toCorpAction(endTurn(s));
    expect(basicTrashResourceCost(s, "daily-casts-1")).toMatchObject({
      clicks: 1,
      credits: 2,
    });
    s = toCorpAction(
      act(s, {
        type: "use_identity_ability",
        abilityId: "sync-flip",
      }),
    );
    expect(basicTrashResourceCost(s, "daily-casts-1").credits).toBe(0);
    s.corp.credits = 0;
    s = act(s, { type: "basic_trash_resource", cardId: "daily-casts-1" });
    expect(s.runner.discardPile).toContain("daily-casts-1");
  });

  it("Cortez Chip on Tithonium: its rez is quoted at 11 credits, its rez cost of 9 and the additional 2, and takes 11 (CR 1.16.10b)", () => {
    const TITHONIUM = "tithonium-1";
    let s = newGame({ hq: ["tithonium"], grip: ["cortez-chip"] });
    s = toCorpAction(corpInstall(s, TITHONIUM, { ice: "hq" }));
    s = runnerInstall(endTurn(s), "cortez-chip-1");
    expect(rezActionPrice(s, TITHONIUM)).toEqual({ credits: 9, more: [] });
    s = act(s, {
      type: "use_paid_ability",
      cardId: "cortez-chip-1",
      abilityId: "cortez-chip-rez",
    });
    if (s.pendingChoice) s = takeOffer(s, TITHONIUM);
    expect(rezActionPrice(s, TITHONIUM)).toEqual({ credits: 11, more: [] });
    s.corp.credits = 12;
    s = startRun(s, "hq", "approach_ice", 0);
    s = act(s, { type: "pass_window" }); // the Runner has priority first
    expect(rez(s, TITHONIUM).corp.credits).toBe(1);
  });

  it("Bribery with X = 3: Ice Wall's rez is quoted at 4 credits, its rez cost of 1 and the additional 3, and takes 4 (CR 1.16.2b, 1.16.10b)", () => {
    const WALL = "ice-wall-1";
    let s = newGame({ hq: ["ice-wall"], grip: ["bribery"] });
    s = toRunnerAction(endTurn(corpInstall(s, WALL, { ice: "hq" })));
    s.runner.credits = 10;
    s.corp.credits = 10;
    expect(rezActionPrice(s, WALL)).toEqual({ credits: 1, more: [] });
    s = act(s, { type: "play_event", cardId: "bribery-1", serverId: "hq" });
    s = act(s, { type: "choose_option", optionId: "bribery-x:3" });
    expect(rezActionPrice(s, WALL)).toEqual({ credits: 4, more: [] });
    s = act(s, { type: "pass_window" }); // the Runner has priority first
    expect(rez(s, WALL).corp.credits).toBe(6);
  });

  it("Archer: its rez is quoted at 4 credits and an agenda to forfeit (CR 1.16.10b)", () => {
    const s = newGame({ hq: ["archer"] });
    expect(rezActionPrice(s, "archer-1")).toEqual({
      credits: 4,
      more: ["forfeit an agenda"],
    });
  });

  it("Student Loans: a second Sure Gamble is quoted at its play cost of 5 and 2 more, and takes 7 (CR 1.16.10)", () => {
    let s = newGame({
      hq: ["student-loans"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    s = rez(corpInstall(s, "student-loans-1", "new"), "student-loans-1");
    s = toRunnerAction(endTurn(s));
    const second = () => s.cards["sure-gamble-2"]!;
    const quoted = () => [
      playPrice(s, second()),
      additionalCreditsToPlay(s, second()),
      additionalClicksToPlay(s, second()),
    ];
    expect(quoted()).toEqual([5, 0, 0]);
    s = toRunnerAction(act(s, { type: "play_event", cardId: "sure-gamble-1" }));
    expect(quoted()).toEqual([5, 2, 0]);
    s.runner.credits = 7;
    s = act(s, { type: "play_event", cardId: "sure-gamble-2" });
    // 7 paid, then Sure Gamble's 9 gained.
    expect(s.runner.credits).toBe(9);
  });

  it("a double operation is quoted at its play cost and 1 additional click (CR 1.16.10)", () => {
    const s = newGame({ hq: ["blue-level-clearance", "hedge-fund"] });
    const price = (id: string) => [
      playPrice(s, s.cards[id]!),
      additionalClicksToPlay(s, s.cards[id]!),
    ];
    expect(price("blue-level-clearance-1")).toEqual([2, 1]);
    expect(price("hedge-fund-1")).toEqual([5, 0]);
  });

  it.each([
    ["24-7-news-cycle", "forfeit an agenda"],
    ["success", "forfeit an agenda"],
    ["sacrifice", "forfeit an agenda"],
    ["backroom-machinations", "remove 1 tag"],
    ["end-of-the-line", "remove 1 tag"],
    ["observe-and-destroy", "remove 1 tag"],
    ["unleash", "remove 1 tag"],
    ["ip-enforcement", "remove X tags"],
    ["hasty-relocation", "trash the top card of R&D"],
    ["mutate", "trash a rezzed piece of ice"],
    ["finality", "suffer 1 core damage"],
    ["running-hot", "suffer 1 core damage"],
    ["moshing", "trash 3 cards from the grip"],
    ["isolation", "trash an installed resource"],
    ["sell-out", "trash an installed resource"],
    ["the-price-of-freedom", "trash an installed connection resource"],
    ["scavenge", "trash an installed program"],
    ["spec-work", "trash an installed program"],
    ["trade-in", "trash an installed piece of hardware"],
  ])(
    "%s: the quote for playing it says to %s as well (CR 1.16.10)",
    (defId, words) => {
      const def = loadCardCatalog().get(defId)!;
      const s = newGame(
        def.side === "corp" ? { hq: [defId] } : { grip: [defId] },
      );
      expect(playActionPrice(s, `${defId}-1`)).toEqual({
        credits: def.playCost ?? 0,
        // Success is a triple event: 2 additional clicks.
        clicks: defId === "success" ? 3 : 1,
        more: [words],
        ...(defId === "ip-enforcement" && { plusX: true }),
      });
    },
  );

  it("a play cost of X is quoted as X, which its player still has to choose, and no other card's is (CR 8.6.2a)", () => {
    const quotedWithX = everyPlayQuoted()
      .filter(({ price }) => price.plusX)
      .map(({ id }) => id);
    expect(anyOrder(quotedWithX)).toEqual(
      anyOrder([
        "ad-blitz",
        "bribery",
        "brute-force-hack",
        "ip-enforcement",
        "psychographics",
        "recruiting-trip",
      ]),
    );
  });

  it("a cost added to a play cost of X is quoted beside it (CR 1.16.10, 8.6.2a)", () => {
    let s = newGame({
      hq: ["student-loans"],
      grip: ["brute-force-hack", "brute-force-hack"],
    });
    s = rez(corpInstall(s, "student-loans-1", "new"), "student-loans-1");
    s = toRunnerAction(endTurn(s));
    putCard(s, "brute-force-hack", "runner:heap");
    expect(playActionPrice(s, "brute-force-hack-1")).toEqual({
      credits: 2,
      // A double event.
      clicks: 2,
      more: [],
      plusX: true,
    });
  });

  // Rejig's cost, a card added to the grip, is not in this list because the
  // card data makes it an effect (filed for cut C).
  it("every additional cost to play a card is quoted in its own words (CR 1.16.10)", () => {
    const unnamed = everyPlayQuoted()
      .filter(({ price }) => price.more.includes("pay its own additional cost"))
      .map(({ id }) => id);
    expect(unnamed).toEqual([]);
  });

  it("the quote for playing a card adds its additional clicks and credits, and an event played for Comet costs no click", () => {
    let s = newGame({
      hq: ["student-loans", "blue-level-clearance"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    expect(playActionPrice(s, "blue-level-clearance-1")).toEqual({
      credits: 2,
      clicks: 2,
      more: [],
    });
    s = rez(corpInstall(s, "student-loans-1", "new"), "student-loans-1");
    s = toRunnerAction(endTurn(s));
    s = toRunnerAction(act(s, { type: "play_event", cardId: "sure-gamble-1" }));
    const second = { credits: 7, more: [] };
    expect(playActionPrice(s, "sure-gamble-2")).toEqual({
      ...second,
      clicks: 1,
    });
    s.turn.cometFreeEvent = true;
    expect(playActionPrice(s, "sure-gamble-2")).toEqual({
      ...second,
      clicks: 0,
    });
    // Comet's offer is for an event only.
    expect(playActionPrice(s, "blue-level-clearance-1").clicks).toBe(2);
    expect(playActionPrice(s, "no-such-card")).toEqual({
      credits: 0,
      clicks: 0,
      more: [],
    });
  });

  it("Patchwork: an event played with its discount is quoted 2 lower, and Student Loans counts the copy trashed for it (CR 1.16.2, 1.16.10)", () => {
    let s = newGame({
      hq: ["student-loans"],
      grip: ["patchwork", "sure-gamble", "sure-gamble", "daily-casts"],
    });
    s = rez(corpInstall(s, "student-loans-1", "new"), "student-loans-1");
    s = toRunnerAction(endTurn(s));
    s = toRunnerAction(runnerInstall(s, "patchwork-1"));
    const board = structuredClone(s);
    const price = (trashed?: string) =>
      playActionPrice(s, "sure-gamble-1", trashed).credits;
    expect([price(), price("daily-casts-1"), price("sure-gamble-2")]).toEqual([
      5, 3, 5,
    ]);
    // Daily Casts costs 3: installed with the discount it takes 1.
    const install = (at: GameState) =>
      runnerInstallCostToPay(at, "daily-casts-1", { kind: "installed" });
    expect([install(s), install(withGripTrashDiscount(s))]).toEqual([3, 1]);
    expect(s).toEqual(board);

    s.runner.credits = 5;
    const paid = (trashed: string) =>
      act(s, {
        type: "play_event",
        cardId: "sure-gamble-1",
        trashGripForDiscountCardId: trashed,
      }).runner.credits;
    // What is left of 5 credits, then Sure Gamble's 9.
    expect(paid("daily-casts-1")).toBe(5 - 3 + 9);
    expect(paid("sure-gamble-2")).toBe(5 - 5 + 9);
    expect(
      act(s, {
        type: "basic_install",
        cardId: "daily-casts-1",
        destination: { kind: "installed" },
        trashGripForDiscountCardId: "sure-gamble-2",
      }).runner.credits,
    ).toBe(5 - 1);
  });

  it("Enhanced Login Protocol and Reduced Service: the first basic run each turn is quoted with both additional costs, and takes them (CR 1.16.10b, 6.3.2b)", () => {
    let s = newGame({ hq: ["enhanced-login-protocol", "reduced-service"] });
    s = corpInstall(s, "reduced-service-1", { root: "hq" });
    s = toCorpAction(play(s, "enhanced-login-protocol-1"));
    s = toRunnerAction(endTurn(s));
    s = structuredClone(s);
    const upgrade = s.cards["reduced-service-1"]!;
    upgrade.rezzed = true;
    upgrade.faceup = true;
    upgrade.powerCounters = 1;
    s.runner.credits = 9;
    expect(runActionPrice(s, "hq")).toEqual({
      clicks: 2,
      credits: 2,
      more: [],
    });
    expect(runActionPrice(s, "rd")).toEqual({
      clicks: 2,
      credits: 0,
      more: [],
    });
    const after = act(s, { type: "basic_run", serverId: "hq" });
    expect(s.runner.clicks - after.runner.clicks).toBe(2);
    expect(s.runner.credits - after.runner.credits).toBe(2);
    expect(runActionPrice(after, "rd").clicks).toBe(1);
  });

  it("Cold Site Server: a run on its server is quoted with [click] and 1 credit for each of its power counters, and takes them (CR 1.16.10b, 6.3.2b)", () => {
    let s = newGame({ hq: ["cold-site-server"] });
    s = corpInstall(s, "cold-site-server-1", { root: "hq" });
    s = structuredClone(toRunnerAction(endTurn(s)));
    const upgrade = s.cards["cold-site-server-1"]!;
    upgrade.rezzed = true;
    upgrade.faceup = true;
    upgrade.powerCounters = 2;
    s.runner.credits = 9;
    expect(runActionPrice(s, "hq")).toEqual({
      clicks: 3,
      credits: 2,
      more: [],
    });
    const after = act(s, { type: "basic_run", serverId: "hq" });
    expect(s.runner.clicks - after.runner.clicks).toBe(3);
    expect(s.runner.credits - after.runner.credits).toBe(2);
  });

  it("Always Be Running and Enhanced Login Protocol: the first run is quoted with its additional click before the Runner is asked about it, and saying yes takes it (CR 1.16.10, 9.12.3e)", () => {
    let s = newGame({
      hq: ["enhanced-login-protocol"],
      grip: ["always-be-running"],
    });
    s = toRunnerAction(play(s, "enhanced-login-protocol-1"));
    s = runnerInstall(s, "always-be-running-1");
    s = toRunnerAction(endTurn(s));
    expect(s.runner.clicks).toBe(4);
    expect(runActionPrice(s, "hq")).toEqual({
      clicks: 2,
      credits: 0,
      more: [],
    });
    const asked = act(s, { type: "basic_run", serverId: "hq" });
    const ran = asked
      .pendingChoice!.options.map((o) =>
        act(asked, { type: "choose_option", optionId: o.id }),
      )
      .filter((x) => x.run);
    expect(ran.map((x) => x.runner.clicks)).toEqual([2]);
  });

  it("Hired Help: a run on its server is quoted with the agenda to trash (CR 6.3.2b)", () => {
    let s = newGame({ hq: ["hired-help"] });
    s = toCorpAction(corpInstall(s, "hired-help-1", "new"));
    s = structuredClone(toRunnerAction(endTurn(s)));
    const helper = s.cards["hired-help-1"]!;
    helper.rezzed = true;
    helper.faceup = true;
    const server = Object.values(s.servers).find((x) =>
      x.root.includes(helper.id),
    )!.id;
    expect(runActionPrice(s, server)).toEqual({
      clicks: 1,
      credits: 0,
      more: ["trash 1 agenda from the score area"],
    });
    expect(runActionPrice(s, "hq").more).toEqual([]);
  });

  it("Demara: its first break is quoted at 2 credits and takes 2, and the second subroutine of that use at 0 and takes nothing (CR 1.16.1)", () => {
    const DEMARA = "demara-1";
    let s = newGame({ hq: ["heimdall-1-0"], grip: ["demara"] });
    s = corpInstall(s, "heimdall-1-0-1", { ice: "hq" });
    s = runnerInstall(endTurn(s), DEMARA);
    s.corp.credits = 8;
    s.runner.credits = 6;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["heimdall-1-0-1"] });
    for (let i = 0; i < 2; i++)
      s = act(s, {
        type: "use_paid_ability",
        cardId: DEMARA,
        abilityId: "demara-pump",
      });
    const breakSub = (subIndex: number) =>
      act(s, { type: "break_subroutine", breakerId: DEMARA, subIndex });
    expect([breakActionPrice(s, DEMARA), s.runner.credits]).toEqual([2, 2]);
    s = breakSub(0);
    expect([breakActionPrice(s, DEMARA), s.runner.credits]).toEqual([0, 0]);
    s = breakSub(1);
    // Both are broken for the 2 credits; a third would be a new use.
    expect([breakActionPrice(s, DEMARA), s.runner.credits]).toEqual([2, 0]);
    expect(s.run!.encounter!.broken.filter(Boolean)).toHaveLength(2);
  });

  it("Demara's second subroutine is paid for only while Demara breaks it: Corroder is quoted its own 1 credit and takes it (CR 1.16.1)", () => {
    let s = newGame({ hq: ["heimdall-1-0"], grip: ["demara", "corroder"] });
    s = corpInstall(s, "heimdall-1-0-1", { ice: "hq" });
    s = runnerInstall(endTurn(s), "demara-1");
    s.runner.credits = 9;
    s = runnerInstall(s, "corroder-1");
    s.corp.credits = 8;
    s.runner.credits = 12;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["heimdall-1-0-1"] });
    for (const [cardId, abilityId, times] of [
      ["demara-1", "demara-pump", 2],
      ["corroder-1", "corroder-pump", 4],
    ] as const)
      for (let i = 0; i < times; i++)
        s = act(s, { type: "use_paid_ability", cardId, abilityId });
    const breakSub = (breakerId: string, subIndex: number) =>
      act(s, { type: "break_subroutine", breakerId, subIndex });
    expect(s.runner.credits).toBe(4);
    s = breakSub("demara-1", 0);
    expect(breakActionPrice(s, "corroder-1")).toBe(1);
    expect(s.runner.credits).toBe(2);
    s = breakSub("corroder-1", 1);
    // Corroder breaks 1 subroutine a use, so its next costs another credit.
    expect([breakActionPrice(s, "corroder-1"), s.runner.credits]).toEqual([
      1, 1,
    ]);
    s = breakSub("corroder-1", 2);
    expect(s.runner.credits).toBe(0);
  });

  it("Morning Star: 1 credit breaks all five of Hive's subroutines (CR 1.16.1)", () => {
    let s = newGame({ hq: ["hive"], grip: ["demara"] });
    s = corpInstall(s, "hive-1", { ice: "hq" });
    s = runnerInstall(endTurn(s), "demara-1");
    putCard(s, "morning-star", "runner:installed", { id: "star" });
    s.corp.credits = 8;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["hive-1"] });
    s.runner.credits = 1;
    for (const subIndex of [0, 1, 2, 3, 4])
      s = act(s, { type: "break_subroutine", breakerId: "star", subIndex });
    expect(s.runner.credits).toBe(0);
    expect(s.run!.encounter!.broken).toEqual(Array(5).fill(true));
  });

  it("a break is quoted at its full price with no run, and in a run before any encounter", () => {
    let s = newGame({ grip: ["demara"] });
    s = runnerInstall(endTurn(s), "demara-1");
    expect(breakActionPrice(s, "demara-1")).toBe(2);
    s = act(s, { type: "basic_run", serverId: "hq" });
    expect(s.run!.encounter).toBeFalsy();
    expect(breakActionPrice(s, "demara-1")).toBe(2);
  });
});

describe('The Back: "The first time you use a piece of hardware during a run each turn" (CR 1.10.4d, 9.1.6c)', () => {
  /** Demara, strong enough for Ice Wall, about to break it with `sources`' credits only. */
  function paidWith(sources: readonly string[]): GameState {
    let s = newGame({ hq: ["ice-wall"], grip: ["demara"] });
    s = corpInstall(s, WALL, { ice: "hq" });
    s = runnerInstall(endTurn(s), "demara-1");
    putCard(s, "the-back", "runner:installed", { id: "back" });
    for (const id of sources) {
      putCard(s, id, "runner:installed", { id });
      s.cards[id]!.recurringCredits = 1;
    }
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [WALL] });
    s.runner.credits = 2 - sources.length;
    return act(s, {
      type: "break_subroutine",
      breakerId: "demara-1",
      subIndex: 0,
    });
  }
  it.each([
    ["Cloak, a program", ["cloak"], 0],
    ["Cyberfeeder, a piece of hardware", ["cyberfeeder"], 1],
    ["Cloak and Cyberfeeder together", ["cloak", "cyberfeeder"], 1],
  ] as const)(
    "breaking a subroutine with credits from %s",
    (_, sources, counters) => {
      const s = paidWith(sources);
      expect(s.runner.credits).toBe(0);
      expect(sources.map((id) => s.cards[id]!.recurringCredits)).toEqual(
        sources.map(() => 0),
      );
      expect(s.cards["back"]!.powerCounters ?? 0).toBe(counters);
    },
  );
});

describe("a price with Patchwork's discount asked for and no Patchwork installed", () => {
  it("is the card's whole price (CR 1.16.2)", () => {
    const s = toRunnerAction(newGame({ grip: ["sure-gamble"] }));
    expect(
      playActionPrice(withGripTrashDiscount(s), "sure-gamble-1").credits,
    ).toBe(5);
  });
});
