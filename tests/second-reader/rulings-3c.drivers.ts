/**
 * Second reader, TL-rulings-3c: one driver per case in `rulings-3c.json`.
 * Four positions met while testing official rulings that no ruling settles.
 * A driver builds the position by legal moves (tests/helpers/game.ts), sets
 * only the credit pools and the cards that start in the grip, plays the
 * listed steps and reports. It does not say what should happen.
 *
 * The batch's own keys (each explained in its `why`):
 * - `triggered(<Card>)`: whether the game waits on a choice whose source is
 *   that card.
 * - `legal(break)`: whether N-Pot's own ability is offered each of the three
 *   times.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
import type { Driver } from "./driving.js";
import {
  ability,
  atEncounter,
  breakSubs,
  drive,
  go,
  raw,
  rezOnApproach,
  run,
  runOver,
  toAccessOf,
} from "./driving.js";
import { take } from "./harness.js";

/** The Runner's first action after this turn, taken from the Corp's. */
const nextRunnerTurn = (s: GameState): GameState => toRunnerAction(endTurn(s));

const waitsOn = (s: GameState, cardId: string): boolean =>
  s.pendingChoice?.sourceId === cardId;

/** Answer the open choice with its first option that is not a refusal. */
function accept(s: GameState): GameState {
  const yes = s.pendingChoice!.options.find((o) => !o.id.includes("decline"));
  if (!yes) throw new Error("the choice has nothing to accept");
  return raw(s, { type: "choose_option", optionId: yes.id });
}

/** Run `server`, rez `iceId` on the approach, and stop at its encounter. */
function encounter(s: GameState, server: string, iceId: string): GameState {
  s = rezOnApproach(run(s, server), iceId);
  if (!s.cards[iceId]!.rezzed) throw new Error("not rezzed");
  return drive(s, atEncounter);
}

/**
 * Pichação sits on an unrezzed Ice Wall protecting HQ, installed a turn
 * earlier. The run is walked until Pichação asks or the breach is reached.
 */
const pichacaoUnrezzedIce: Driver = (r) => {
  let s = newGame({ hq: ["ice-wall"], grip: ["pichacao"] });
  r.ids.set("Pichação", "pichacao-1");
  s = toRunnerAction(corpInstall(s, "ice-wall-1", { ice: "hq" }));
  s = act(s, {
    type: "basic_install",
    cardId: "pichacao-1",
    destination: { kind: "host_ice", iceId: "ice-wall-1" },
  });
  s = nextRunnerTurn(toCorpAction(s));
  s.corp.credits = 5;
  s.runner.credits = 5;
  s = r.snap("run", run(s, "hq"));
  s = drive(s, (x) => x.run?.phase === "success" || runOver(x));
  r.snap("norez", s);
  r.fact("triggered(Pichação)", waitsOn(s, "pichacao-1"), "norez");
  if (waitsOn(s, "pichacao-1")) s = accept(s);
  r.snap("take", s);
};

/**
 * Inversificator breaks Virtual Service Agent on R&D and swaps it with Ice
 * Wall as it is passed. Read at the first stop with nothing left to answer.
 */
const virtualServiceAgentSwap: Driver = (r) => {
  const vsa = "virtual-service-agent-1";
  let s = newGame({
    hq: ["virtual-service-agent", "ice-wall"],
    grip: ["inversificator"],
  });
  r.ids.set("Virtual Service Agent", vsa);
  r.ids.set("Ice Wall", "ice-wall-1");
  s = corpInstall(s, vsa, { ice: "rd" });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = toRunnerAction(s);
  s.runner.credits = 20; // for the install
  s = runnerInstall(s, "inversificator-1");
  s = nextRunnerTurn(toCorpAction(s));
  s.corp.credits = 5;
  s.runner.credits = 10;
  s = encounter(s, "rd", vsa);
  s = r.snap("break", breakSubs(s, "inversificator-1"));
  s = go(s, (x) => !!x.run && x.run.phase === "movement" && !x.pendingChoice, [
    "ice-wall-1",
  ]);
  r.snap("swap", s);
  r.snap("after", s);
};

/**
 * PAD Campaign, beside a rezzed Shackleton Grid, is trashed with Paricia's
 * 2 credits and 2 from the pool. The engine spends Paricia's credits first
 * without asking.
 */
const shackletonParicia: Driver = (r) => {
  const grid = "shackleton-grid-1";
  const pad = "pad-campaign-1";
  let s = newGame({
    hq: ["shackleton-grid", "pad-campaign"],
    grip: ["paricia", ...Array<string>(5).fill("diesel")],
  });
  r.ids.set("Shackleton Grid", grid);
  r.ids.set("PAD Campaign", pad);
  r.ids.set("Paricia", "paricia-1");
  s = rez(corpInstall(s, grid, "new"), grid);
  const remote = serverOf(s, grid);
  s = toRunnerAction(corpInstall(s, pad, { root: remote }));
  s = runnerInstall(s, "paricia-1");
  s = nextRunnerTurn(toCorpAction(s));
  // Five cards in the grip, whatever the deal and the turns drew.
  setZone(
    s,
    "runner:grip",
    Array.from({ length: 5 }, (_, i) => `diesel-${i + 1}`),
  );
  s.corp.credits = 5;
  s.runner.credits = 5;
  s = r.snap("access", toAccessOf(run(s, remote), pad));
  s = raw(s, { type: "trash_accessed", cardId: pad });
  r.snap("trash", s);
  r.fact("triggered(Shackleton Grid)", waitsOn(s, grid), "trash");
  if (waitsOn(s, grid)) {
    s = accept(s);
    if (s.pendingDamage) s = take(s, "accept_damage");
  }
  r.snap("damage", s);
};

/** The Runner breaks all three subroutines of N-Pot with its own ability. */
const nPotHippo: Driver = (r) => {
  let s = newGame({ hq: ["n-pot"], grip: ["hippo"] });
  r.ids.set("N-Pot", "n-pot-1");
  r.ids.set("Hippo", "hippo-1");
  s = toRunnerAction(corpInstall(s, "n-pot-1", { ice: "hq" }));
  s = runnerInstall(s, "hippo-1");
  s = nextRunnerTurn(toCorpAction(s));
  s.corp.credits = 20; // for the rez
  s.runner.credits = 12;
  s = r.snap("encounter", encounter(s, "hq", "n-pot-1"));
  s.corp.credits = 5;
  let legal = true;
  for (let i = 0; i < 3; i++) {
    const next = ability(s, "n-pot-1");
    if (!next) {
      legal = false;
      break;
    }
    s = raw(s, next);
    if (i < 2 && s.pendingChoice && !waitsOn(s, "hippo-1")) s = accept(s);
  }
  r.snap("break", s);
  r.fact("legal(break)", legal, "break");
  r.fact("triggered(Hippo)", waitsOn(s, "hippo-1"), "break");
  if (waitsOn(s, "hippo-1")) s = accept(s);
  r.snap("hippo", s);
};

export const drivers: Record<string, Driver> = {
  "pichacao-unrezzed-ice": pichacaoUnrezzedIce,
  "virtual-service-agent-decoder-swap": virtualServiceAgentSwap,
  "shackleton-grid-paricia": shackletonParicia,
  "n-pot-hippo": nPotHippo,
};
