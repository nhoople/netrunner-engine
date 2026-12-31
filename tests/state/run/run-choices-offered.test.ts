/**
 * Who is asked, and exactly what they are offered, in the choices a run opens
 * about a card it remembers (the ice passed, encountered, rezzed or derezzed).
 *
 * The field check (docs/field-check.md) listed these settings as caught by no
 * test: the player asked, whether they may decline, and what each answer
 * costs. Each game is played with legal actions; credits, and in one test
 * tags, are set, since how the players came by them is not what is tested.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Side } from "../../../src/state/types/shared.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { walk } from "../../helpers/walk.js";
import { optionIds, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function rich(s: GameState): GameState {
  s.corp.credits = 40;
  s.runner.credits = 40;
  return s;
}

/** `side` is asked, and is offered these options and no other. */
function expectAsked(s: GameState, side: Side, ids: readonly string[]): void {
  expect(s.pendingChoice?.chooser).toBe(side);
  expect(anyOrder(optionIds(s))).toEqual(anyOrder([...ids]));
}

/** What each option's button says, in the order they are offered. */
function expectLabels(s: GameState, labels: readonly string[]): void {
  expect(s.pendingChoice!.options.map((o) => o.label)).toEqual(labels);
}

const asks = (sourceId: string) => (s: GameState) =>
  !s.run || s.pendingChoice?.sourceId === sourceId;

const inPaidWindow = (iceId: string) => (s: GameState) =>
  !s.run ||
  (s.run.encounter?.iceId === iceId &&
    s.timingKey === "run.encounterPaw" &&
    !s.pendingChoice);

/** The run is over, or got past the ice and succeeded. */
const settled = (s: GameState): boolean => !s.run || !!s.run.successful;

describe("choices a run opens about its ice: who is asked, and what they may answer", () => {
  it("Sisyphus Protocol: the Corp picks the card trashed from HQ, and once it is to be trashed one must be (CR 1.15.2)", () => {
    let s = rich(newGame({ hq: ["sisyphus-protocol", "pup", "hedge-fund"] }));
    s = pick(installAndScore(s, "sisyphus-protocol-1"), "decline");
    s = rich(corpInstall(toCorpAction(s), "pup-1", { ice: "rd" }));
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "rd" });
    s = walk(s, asks("sisyphus-protocol-1"), {
      rez: ["pup-1"],
      answer: (x) => optionIds(x)[0],
    });
    s = pick(s, "trash-hq");
    const { hand } = s.corp;
    expect(hand.length).toBeGreaterThan(1);
    expectAsked(
      s,
      "corp",
      hand.map((id) => `sisyphus-hq:${id}`),
    );
    s = pick(s, "sisyphus-hq:hedge-fund-1");
    expect(s.corp.hand).toEqual(hand.filter((id) => id !== "hedge-fund-1"));
  });

  it("Greasing the Palm: the Corp may remove 1 tag, not all of them, or may decline (CR 1.2.1)", () => {
    let s = newGame({ hq: ["greasing-the-palm", "pad-campaign"] });
    s.runner.tags = 2;
    s = play(s, "greasing-the-palm-1");
    s = pick(s, "choose-card:pad-campaign-1");
    s = pick(s, "install-dest:__new_remote__");
    expectAsked(s, "corp", ["decline", "tag-advance"]);
    const declined = pick(s, "decline");
    expect(declined.runner.tags).toBe(2);
    expect(declined.cards["pad-campaign-1"]!.advancementCounters ?? 0).toBe(0);
    const paid = pick(s, "tag-advance");
    expect(paid.runner.tags).toBe(1);
    expect(paid.cards["pad-campaign-1"]!.advancementCounters).toBe(1);
  });

  it("Brasília Government Grid: the Corp may derez another piece of rezzed ice, not an unrezzed one (CR 1.15.2)", () => {
    const grid = "brasilia-government-grid-1";
    let s = rich(
      newGame({
        hq: ["brasilia-government-grid", "ice-wall", "enigma", "pup"],
      }),
    );
    s = rez(corpInstall(s, grid, { root: "hq" }), grid);
    s = corpInstall(s, "pup-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = rich(toCorpAction(endTurn(s)));
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "rd" });
    s = walk(s, (x) => !x.run, { rez: ["enigma-1"] });
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, asks(grid), { rez: ["ice-wall-1"] });
    // Pup is installed too, but it is not rezzed.
    expectAsked(s, "corp", ["decline-brasilia", "brasilia-derez:enigma-1"]);
    expect(pick(s, "decline-brasilia").cards["enigma-1"]!.rezzed).toBe(true);
    expect(pick(s, "brasilia-derez:").cards["enigma-1"]!.rezzed).toBe(false);
  });

  it("Window of Opportunity: when the run ends the Corp may rez the derezzed ice, ignoring all costs (CR 1.16.5c)", () => {
    const window = "window-of-opportunity-1";
    let s = rich(
      newGame({ hq: ["ice-wall"], grip: ["window-of-opportunity"] }),
    );
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = act(endTurn(s), { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => !x.run, { rez: ["ice-wall-1"] });
    s = act(s, { type: "play_event", cardId: window, serverId: "hq" });
    s = walk(s, (x) => optionIds(x).includes("decline-window-rez"), {
      answer: (x) =>
        optionIds(x).find((id) => id.includes("ice-wall-1")) ?? "decline",
    });
    expectAsked(s, "corp", ["decline-window-rez", "window-rez:ice-wall-1"]);
    s.corp.credits = 0;
    expect(pick(s, "decline-window-rez").cards["ice-wall-1"]!.rezzed).toBe(
      false,
    );
    expect(pick(s, "window-rez:").cards["ice-wall-1"]!.rezzed).toBe(true);
  });

  it("Always Have a Backup Plan: the Runner may run again without Ruhr Valley's additional [click] (CR 1.16.5)", () => {
    const plan = "always-have-a-backup-plan-1";
    let s = rich(
      newGame({
        hq: ["ruhr-valley", "ice-wall"],
        grip: ["always-have-a-backup-plan"],
      }),
    );
    s = rez(corpInstall(s, "ruhr-valley-1", { root: "hq" }), "ruhr-valley-1");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = act(endTurn(s), { type: "play_event", cardId: plan, serverId: "hq" });
    // The event's click, and the additional one.
    expect(s.runner.clicks).toBe(2);
    s = walk(s, (x) => optionIds(x).includes("backup-rerun"), {
      rez: ["ice-wall-1"],
    });
    expectAsked(s, "runner", ["decline-backup", "backup-rerun"]);
    expect(pick(s, "decline-backup").runner.clicks).toBe(2);
    s = pick(s, "backup-rerun");
    expect(s.run?.attackedServerId).toBe("hq");
    expect(s.runner.clicks).toBe(2);
  });

  it("S-Dobrado at threat 4: the Runner may spend [click] to bypass the second ice, or not (CR 9.3.6f)", () => {
    let s = rich(
      newGame({
        hq: ["ice-wall", "enigma", "project-atlas", "project-atlas"],
        grip: ["s-dobrado"],
      }),
    );
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    for (const id of ["project-atlas-1", "project-atlas-2"]) {
      s = pick(installAndScore(rich(s), id), "decline");
    }
    s = rich(toRunnerAction(s));
    s = act(s, { type: "play_event", cardId: "s-dobrado-1", serverId: "hq" });
    s = walk(s, asks("s-dobrado-1"), { rez: ["enigma-1", "ice-wall-1"] });
    expectAsked(s, "runner", ["bypass-click", "decline"]);
    expectLabels(s, ["Spend [click]: bypass this ice", "Decline"]);
    const { clicks } = s.runner;
    const bypassed = walk(pick(s, "bypass-click"), settled);
    expect(bypassed.run).not.toBeNull();
    expect(bypassed.runner.clicks).toBe(clicks - 1);
    const declined = walk(pick(s, "decline"), settled);
    expect(declined.run).toBeNull();
    expect(declined.runner.clicks).toBe(clicks);
  });

  it("Alarm Clock: the Runner may spend [click][click] to bypass the first ice, or not (CR 1.2.1)", () => {
    let s = rich(newGame({ hq: ["ice-wall"], grip: ["alarm-clock"] }));
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = runnerInstall(endTurn(s), "alarm-clock-1");
    s = toCorpAction(s);
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = walk(s, (x) => optionIds(x).includes("run:hq"));
    s = pick(s, "run:hq");
    s = walk(s, (x) => !x.run || !!x.pendingChoice, { rez: ["ice-wall-1"] });
    expectAsked(s, "runner", ["bypass-clicks", "decline"]);
    expectLabels(s, ["Spend 2 [click]: bypass this ice", "Decline"]);
    const { clicks } = s.runner;
    const bypassed = walk(pick(s, "bypass-clicks"), settled);
    expect(bypassed.run).not.toBeNull();
    expect(bypassed.runner.clicks).toBe(clicks - 2);
    const declined = walk(pick(s, "decline"), settled);
    expect(declined.run).toBeNull();
    expect(declined.runner.clicks).toBe(clicks);
  });

  it("Rigged Results: bypassing the chosen ice is not optional (CR 1.2.1)", () => {
    let s = rich(newGame({ hq: ["ice-wall"], grip: ["rigged-results"] }));
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = play(endTurn(s), "rigged-results-1");
    s = act(s, { type: "psi_runner_bid", amount: 2 });
    s = act(s, { type: "psi_corp_bid", amount: 1 });
    s = pick(s, "ice-wall-1");
    s = walk(s, (x) => !x.run || optionIds(x).includes("rr-bypass"), {
      rez: ["ice-wall-1"],
    });
    expectAsked(s, "runner", ["rr-bypass"]);
    expectLabels(s, ["Bypass Ice Wall (Rigged Results)"]);
    s = walk(pick(s, "rr-bypass"), settled);
    expect(s.run).not.toBeNull();
  });

  it("Femme Fatale: the Runner may pay 1[credit] for each subroutine of the chosen ice to bypass it (CR 1.2.1)", () => {
    let s = rich(newGame({ hq: ["enigma"], grip: ["femme-fatale"] }));
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = rich(runnerInstall(endTurn(s), "femme-fatale-1"));
    if (s.pendingChoice) s = pick(s, "enigma-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, asks("femme-fatale-1"), { rez: ["enigma-1"] });
    expectAsked(s, "runner", ["bypass", "decline"]);
    expectLabels(s, ["Bypass Enigma for 2¢", "Decline"]);
    const bypassed = walk(pick(s, "bypass"), settled);
    expect(bypassed.run).not.toBeNull();
    // Enigma has two subroutines.
    expect(bypassed.runner.credits).toBe(38);
    const declined = walk(pick(s, "decline"), settled);
    expect(declined.run).toBeNull();
    expect(declined.runner.credits).toBe(40);
  });

  it("Security Nexus: the Runner may have the Corp trace, or not (CR 1.2.1)", () => {
    let s = rich(newGame({ hq: ["ice-wall"], grip: ["security-nexus"] }));
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = runnerInstall(endTurn(s), "security-nexus-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, asks("security-nexus-1"), { rez: ["ice-wall-1"] });
    expectAsked(s, "runner", ["nexus-trace", "decline"]);
    expectLabels(s, [
      "Trace 5 — success gives a tag and ends the run",
      "Decline",
    ]);
    expect(pick(s, "nexus-trace").trace).toBeTruthy();
    expect(inPaidWindow("ice-wall-1")(pick(s, "decline"))).toBe(true);
  });

  it("Mumbad City Grid: the Corp may swap the passed ice with another protecting this server, or not (CR 8.8.3)", () => {
    const grid = "mumbad-city-grid-1";
    let s = rich(
      newGame({ hq: ["mumbad-city-grid", "pup", "ice-wall", "enigma"] }),
    );
    s = rez(corpInstall(s, grid, { root: "hq" }), grid);
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = rich(toCorpAction(endTurn(s)));
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "pup-1", { ice: "hq" });
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
    s = walk(s, asks(grid));
    expectAsked(s, "corp", ["mumbad-swap:ice-wall-1", "decline"]);
    expectLabels(s, ["Swap with Ice Wall", "Decline"]);
    const before = s.servers.hq!.ice;
    expect(before).toHaveLength(2);
    expect(pick(s, "mumbad-swap:").servers.hq!.ice).toEqual(
      [...before].reverse(),
    );
    expect(pick(s, "decline").servers.hq!.ice).toEqual(before);
  });

  it("Cayambe Grid: the Runner pays 2[credit] for each advanced ice or the run ends, and is offered nothing else (CR 1.2.1)", () => {
    const grid = "cayambe-grid-1";
    let s = rich(newGame({ hq: ["cayambe-grid", "ice-wall"] }));
    s = rez(corpInstall(s, grid, { root: "hq" }), grid);
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = act(s, { type: "advance", cardId: "ice-wall-1" });
    s = rich(toRunnerAction(s));
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, asks(grid));
    expectAsked(s, "runner", ["pay-credits", "etr"]);
    expectLabels(s, ["Spend 2¢", "End the run"]);
    expect(pick(s, "pay-credits").runner.credits).toBe(38);
    const ended = walk(pick(s, "etr"), (x) => !x.run);
    expect(ended.runner.credits).toBe(40);
  });

  it.each([
    { credits: 1, offered: ["etr"] },
    { credits: 2, offered: ["pay-credits", "etr"] },
  ])(
    "Cayambe Grid: with $credits credits and 1 advanced ice, the Runner is offered $offered (CR 1.16.1)",
    ({ credits, offered }) => {
      const grid = "cayambe-grid-1";
      let s = rich(newGame({ hq: ["cayambe-grid", "ice-wall"] }));
      s = rez(corpInstall(s, grid, { root: "hq" }), grid);
      s = corpInstall(s, "ice-wall-1", { ice: "hq" });
      s = act(s, { type: "advance", cardId: "ice-wall-1" });
      s = toRunnerAction(s);
      s.runner.credits = credits;
      s = act(s, { type: "basic_run", serverId: "hq" });
      expectAsked(walk(s, asks(grid)), "runner", offered);
    },
  );

  it("Zahya Sadeghi: the Runner may gain 1[credit] for each access, or not (CR 1.2.1)", () => {
    let s = rich(
      newGame({
        runnerIdentity: "zahya-sadeghi-versatile-smuggler",
        rd: ["hedge-fund", "hedge-fund"],
      }),
    );
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "rd" });
    s = walk(s, (x) => optionIds(x).includes("zahya-gain"));
    expectAsked(s, "runner", ["zahya-gain", "zahya-decline"]);
    expect(s.pendingChoice?.options.map((o) => o.label)).toEqual([
      "Gain 1¢",
      "Decline",
    ]);
    const { credits } = s.runner;
    expect(pick(s, "zahya-decline").runner.credits).toBe(credits);
    expect(pick(s, "zahya-gain").runner.credits).toBe(credits + 1);
  });
});
