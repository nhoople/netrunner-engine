/**
 * Drivers for the cases of `area-15.json` whose ability pays part of its cost
 * with a card on the table: AgInfusion trashes the approached ice, Rosetta 2.0
 * removes an installed program (CR 9.5.7b, 9.5.6b, 1.16.1). A driver builds
 * the position, plays the listed steps and reports. It does not say what
 * should happen.
 *
 * The batch's own keys used here:
 * - `legal(<step>)`: whether the engine lists and accepts that step's move.
 * - `chooser(choose-rd)`: the player who was asked to choose the server.
 * - `run.server`: the attacked server's name.
 * - `run.encountering`: the title of the ice being encountered.
 * - `runner.stack`: how many cards the stack holds.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { currentPriorityWindow } from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { setZone } from "../helpers/setup.js";
import {
  attempt,
  legal,
  option,
  playStep,
  use,
} from "./area-15-credits.drivers.js";
import { atApproach, go, handOver, raw, run } from "./driving.js";
import type { Driver } from "./driving.js";
import { Board, type Report } from "./harness.js";

const SERVER: Record<string, string> = {
  hq: "HQ",
  rd: "R&D",
  archives: "Archives",
};

function runFacts(r: Report, s: GameState, label: string): void {
  const at = s.run?.attackedServerId;
  r.fact("run.server", at ? (SERVER[at] ?? at) : null, label);
  const ice = s.run?.encounter?.iceId;
  r.fact("run.encountering", ice ? s.cards[ice]!.title : null, label);
}

/** The Runner runs HQ, and the Corp has priority where it may use AgInfusion. */
const aginfusion =
  (hq: "unrezzed" | "rezzed" | "none"): Driver =>
  (r) => {
    const b = new Board(r, "runner", 5);
    b.s.corp.credits = 5;
    const identity = b.identity(
      "corp",
      "aginfusion-new-miracles-for-a-new-world",
    );
    if (hq !== "none") b.ice("enigma", "hq", hq === "rezzed");
    b.ice("ice-wall", "rd", true);
    const window = hq === "none" ? "run.jackOutWindow" : "run.approachPaw";
    let s = go(run(b.s, "hq"), (x) => atApproach(x) || x.timingKey === window);
    if (currentPriorityWindow(s)?.priorityHolder === "runner") s = handOver(s);
    const using = use(identity, "aginfusion-redirect");
    r.fact("legal(use)", legal(s, using), "use");
    s = r.snap("use", attempt(s, using));
    runFacts(r, s, "use");
    const rd = option(s, /^R&D$|server:rd|:rd$/);
    if (!rd) return;
    r.fact("chooser(choose-rd)", s.pendingChoice!.chooser, "choose-rd");
    s = r.snap("choose-rd", raw(s, rd));
    runFacts(r, s, "choose-rd");
  };

/** Rosetta 2.0 beside these programs, over this stack. */
function rosetta(r: Report, programs: string[], stack: string[]) {
  const b = new Board(r, "runner", 5);
  setZone(b.s, "runner:grip", []);
  setZone(b.s, "runner:stack", []);
  b.s.runner.clicks = 4;
  const source = b.rig("rosetta-2-0");
  for (const program of programs) b.rig(program);
  b.stack(...stack);
  return { s: b.s, using: use(source, "rosetta-2-0-search") };
}

const SURE_GAMBLES = Array<string>(3).fill("sure-gamble");

const rosettaUse =
  (programs: string[], stack: string[]): Driver =>
  (r) => {
    const { s, using } = rosetta(r, programs, stack);
    r.fact("legal(use)", legal(s, using), "use");
    const after = r.snap("use", attempt(s, using));
    r.fact("runner.stack", after.runner.deck.length, "use");
  };

const rosettaSwap: Driver = (r) => {
  const { s, using } = rosetta(
    r,
    ["corroder", "gordian-blade"],
    ["femme-fatale", ...SURE_GAMBLES],
  );
  const asked = legal(s, using) ? raw(s, using) : s;
  const found = playStep(r, "pay", asked, option(asked, /Gordian Blade/));
  const femme = option(found, /Femme Fatale/);
  const picked = femme ? attempt(found, femme) : found;
  // The Runner may trash programs to make room before the install, and does not.
  const none = option(picked, /^None$/);
  const done = r.snap("install", none ? raw(picked, none) : picked);
  r.fact("runner.stack", done.runner.deck.length, "install");
};

export const drivers: Record<string, Driver> = {
  "9.5.7b-aginfusion-redirect#a": aginfusion("unrezzed"),
  "9.5.7b-aginfusion-redirect#b": aginfusion("rezzed"),
  "9.5.7b-aginfusion-redirect#c": aginfusion("none"),
  "9.5.7b-rosetta-2-0#a": rosettaUse([], ["femme-fatale", ...SURE_GAMBLES]),
  "9.5.7b-rosetta-2-0#b": rosettaSwap,
  "9.5.7b-rosetta-2-0#c": rosettaUse(["corroder"], SURE_GAMBLES),
};
