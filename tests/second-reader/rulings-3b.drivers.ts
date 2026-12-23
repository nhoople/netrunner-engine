/**
 * Second reader, TL-rulings-3b: one driver per case in `rulings-3b.json`.
 * Four positions met while testing official rulings that no ruling settles.
 * A driver builds the position by legal moves (tests/helpers/game.ts), sets
 * only the credit pools, plays the listed steps and reports. It does not say
 * what should happen.
 *
 * The batch's own keys (each explained in its `why`):
 * - `triggered(Cloud Eater)`: whether the game waits on a choice whose source
 *   is Cloud Eater after the bypass.
 * - `run.attackedServer`: the server the run in progress is against.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import type { Driver } from "./driving.js";
import { drive, go, raw, rezOnApproach, runOver } from "./driving.js";
import { hasOption, take } from "./harness.js";

const SERVER_NAMES: Record<string, string> = {
  hq: "HQ",
  rd: "R&D",
  archives: "Archives",
};

/** The Runner's first action after this turn, taken from the Corp's. */
const nextRunnerTurn = (s: GameState): GameState => toRunnerAction(endTurn(s));

/**
 * The Corp uses MCA Austerity Policy's first ability with its first click,
 * gains 2 credits and ends its turn. Reported: the Runner's clicks in the
 * first window of the Runner's turn, and at the Runner's first action.
 */
const mcaAusterityClicks: Driver = (r) => {
  let s = newGame({ hq: ["mca-austerity-policy"] });
  s = corpInstall(s, "mca-austerity-policy-1", "new");
  s = rez(s, "mca-austerity-policy-1");
  s = toCorpAction(nextRunnerTurn(s));
  s.corp.credits = 5;
  s = act(s, {
    type: "use_paid_ability",
    cardId: "mca-austerity-policy-1",
    abilityId: "mca-place-power",
  });
  s = act(s, { type: "basic_gain_credit" });
  s = act(s, { type: "basic_gain_credit" });
  s = go(s, (x) => x.activeSide === "runner" && x.runner.clicks > 0);
  r.snap("window", s);
  r.snap("action", toRunnerAction(s));
};

/**
 * The Runner plays Inside Job on HQ, the Corp rezzes Cloud Eater on the
 * approach, and the encounter is bypassed. The game is read at the first
 * choice after that, or when the run is over if there is none.
 */
const cloudEaterBypassed: Driver = (r) => {
  let s = newGame({
    hq: ["cloud-eater"],
    grip: ["inside-job", "access-to-globalsec", "diesel", "diesel", "diesel"],
  });
  r.ids.set("Cloud Eater", "cloud-eater-1");
  r.ids.set("Access to Globalsec", "access-to-globalsec-1");
  s = corpInstall(s, "cloud-eater-1", { ice: "hq" });
  s = runnerInstall(toRunnerAction(s), "access-to-globalsec-1");
  s = nextRunnerTurn(toCorpAction(s));
  s.corp.credits = 12;
  s.runner.credits = 5;
  s = act(s, { type: "play_event", cardId: "inside-job-1", serverId: "hq" });
  s = rezOnApproach(s, "cloud-eater-1");
  if (!s.cards["cloud-eater-1"]!.rezzed) throw new Error("not rezzed");
  s = drive(s, runOver);
  r.snap("bypassed", s);
  const choice = s.pendingChoice;
  r.fact("triggered(Cloud Eater)", choice?.sourceId === "cloud-eater-1");
  r.fact("chooser(bypassed)", choice?.chooser ?? "none");
};

/**
 * Baker's run on Archives, whose one piece of ice stays unrezzed. The run is
 * walked until Baker asks or the breach is reached; if Baker asks, the
 * Runner pays from Ghost Runner and picks HQ.
 */
const bakerUnrezzedIce: Driver = (r) => {
  let s = newGame({
    hq: ["ice-wall", "hedge-fund"],
    grip: ["baker", "ghost-runner"],
  });
  r.ids.set("Ghost Runner", "ghost-runner-1");
  s = corpInstall(s, "ice-wall-1", { ice: "archives" });
  s = toRunnerAction(s);
  s = runnerInstall(s, "baker-1");
  s = runnerInstall(s, "ghost-runner-1");
  s = nextRunnerTurn(toCorpAction(s));
  s.corp.credits = 5;
  s.runner.credits = 2;
  s = take(s, "use_paid_ability", "baker-1");
  const asked = (x: GameState) =>
    x.pendingChoice?.sourceId === "baker-1" && hasOption(x, "HQ");
  const last = s;
  s = drive(s, runOver);
  r.snap("approach server", s);
  r.fact("legal(approach)", asked(s), "approach server");
  if (asked(s)) {
    const hq = s.pendingChoice!.options.find((o) => o.label.includes("HQ"))!;
    s = raw(s, { type: "choose_option", optionId: hq.id });
  }
  r.snap("after", s);
  const server = (s.run ?? last.run)?.attackedServerId ?? "none";
  r.fact("run.attackedServer", SERVER_NAMES[server] ?? server, "after");
};

/**
 * The Corp plays Extract with a rezzed Architect as its only installed card.
 * With nothing to choose the engine may finish Extract by itself. `done` is
 * reached by declining the trash.
 */
const extractArchitect: Driver = (r) => {
  let s = newGame({ hq: ["architect", "extract"], grip: ["inside-job"] });
  r.ids.set("Architect", "architect-1");
  s = corpInstall(s, "architect-1", { ice: "hq" });
  s = toRunnerAction(s);
  s.corp.credits = 20; // for Architect's rez
  s = act(s, { type: "play_event", cardId: "inside-job-1", serverId: "hq" });
  s = rezOnApproach(s, "architect-1");
  if (!s.cards["architect-1"]!.rezzed) throw new Error("not rezzed");
  s = toCorpAction(s);
  s.corp.credits = 5;
  s = play(s, "extract-1");
  r.snap("resolve", s);
  r.fact("legal(resolve)", hasOption(s, "architect-1"), "resolve");
  if (s.pendingChoice) {
    const decline = s.pendingChoice.options.find(
      (o) => !o.id.includes("architect-1"),
    );
    if (!decline) throw new Error("Extract cannot be declined");
    s = raw(s, { type: "choose_option", optionId: decline.id });
  }
  r.snap("done", s);
};

export const drivers: Record<string, Driver> = {
  "mca-austerity-clicks": mcaAusterityClicks,
  "cloud-eater-bypassed": cloudEaterBypassed,
  "baker-unrezzed-ice": bakerUnrezzedIce,
  "extract-architect": extractArchitect,
};
