/**
 * Drivers for the cases of `area-15.json` about a "first time", a choice of
 * 0, and an ability read once its card has moved: Hippo, Chiyashi, C.I. Fund,
 * Sealed Vault, Bank Job, Clyde Van Rite, Fully Operational and Hyperloop
 * Extension. A driver builds the position, plays the listed steps and
 * reports. It does not say what should happen.
 *
 * The batch's own keys used here:
 * - `legal(<step>)`: whether the engine lists and accepts that step's move.
 * - `runner.stack`: the number of cards in the stack.
 * - `accessed`: the titles accessed in the run, in order.
 * - `repetitions(Fully Operational)`: how many more times the operation asks
 *   for one of its two effects after the first resolution.
 * - `subroutines(<ice>)`, `brokenSubroutines(<ice>)`, `broken(<ice>,<n>)` and
 *   `fullyBroken(<ice>)`: the encountered ice's subroutines, and whether the
 *   Runner has fully broken it.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { GameState } from "../../src/index.js";
import { setZone } from "../helpers/setup.js";
import { walk } from "../helpers/walk.js";
import {
  attempt,
  breakWith,
  inEncounter,
  legal,
  option,
  playStep,
  use,
} from "./area-15-credits.drivers.js";
import {
  accessedAfter,
  accessing,
  accessMark,
  corpTurnBegins,
  corpWindow,
  go,
  idle,
  legalAction,
  psi,
  pump,
  run,
  runnerTurnBegins,
  stackOf,
} from "./driving.js";
import type { Driver } from "./driving.js";
import { Board, offered } from "./harness.js";
import type { Report } from "./harness.js";

/** The run on HQ through Konjin's Psi Game to R&D's Ice Wall, broken. */
function konjinToIceWall(r: Report) {
  const b = new Board(r, "runner", 10);
  const konjin = b.ice("konjin", "hq");
  const iceWall = b.ice("ice-wall", "rd");
  b.rig("hippo");
  const corroder = b.rig("corroder");
  let s = walk(run(b.s, "hq"), (x) => !!x.psi);
  s = psi(s, 1, 0);
  s = attempt(s, option(s, /ice wall/i)!);
  s = walk(s, inEncounter(iceWall));
  s = r.snap("break", attempt(s, breakWith(corroder)));
  return { s, konjin };
}

const hippoOffTheServer: Driver = (r) => {
  const { s } = konjinToIceWall(r);
  r.fact("legal(hippo-ice-wall)", !!option(s, /hippo/i), "break");
};

const hippoKonjin: Driver = (r) => {
  const { s: broken, konjin } = konjinToIceWall(r);
  const resumed = (x: GameState) =>
    !x.run || !!option(x, /hippo/i) || inEncounter(konjin)(x);
  const no = option(broken, /decline/i);
  const s = r.snap("resume", walk(no ? attempt(broken, no) : broken, resumed));
  const hippo = option(s, /hippo/i);
  r.fact("legal(hippo-konjin)", !!hippo && legal(s, hippo), "resume");
  r.snap("hippo-konjin", hippo ? attempt(s, hippo) : s);
};

const hippoInstalledLate: Driver = (r) => {
  const b = new Board(r, "runner", 10);
  const onRd = b.ice("ice-wall", "rd");
  const onHq = b.ice("ice-wall", "hq");
  setZone(b.s, "corp:rd", []);
  b.rd("hedge-fund");
  const corroder = b.rig("corroder");
  const [hippo] = b.grip("hippo");
  let s = walk(run(b.s, "rd"), inEncounter(onRd));
  s = r.snap("run-rd", go(attempt(s, breakWith(corroder)), idle));
  s = go(attempt(s, legalAction(s, "basic_install", hippo!)!), idle);
  r.snap("install-hippo", s);
  s = walk(run(s, "hq"), inEncounter(onHq));
  s = r.snap("run-hq", attempt(s, breakWith(corroder)));
  r.fact("legal(hippo)", !!option(s, /hippo/i), "run-hq");
};

const chiyashi: Driver = (r) => {
  const b = new Board(r, "corp", 5);
  b.identity("runner", "apex-invasive-predator");
  const ice = b.ice("chiyashi", "hq");
  const corroder = b.rig("corroder");
  const [crypsis] = b.grip("crypsis");
  b.s = runnerTurnBegins(b.s, ["accept", crypsis!]);
  if (b.card(crypsis!).faceup) throw new Error("not facedown");
  stackOf(b, 10);
  setZone(b.s, "runner:heap", []);
  b.s.runner.credits = 10;
  const s = pump(walk(run(b.s, "hq"), inEncounter(ice)), corroder, 6);
  const broken = r.snap("break", attempt(s, breakWith(corroder)));
  r.fact("runner.stack", broken.runner.deck.length, "break");
};

/** A rezzed asset with credits on it, in the Corp's paid ability window. */
function hostedCredits(r: Report, defId: string, on: number, pool: number) {
  const b = new Board(r, "corp", pool);
  const [id] = b.remote(defId, true);
  b.loaded(id, "hostedCredits", on);
  return { id, s: corpWindow(b.s) };
}

const ciFund: Driver = (r) => {
  const { id, s } = hostedCredits(r, "c-i-fund", 3, 4);
  const all = offered(s, "use_paid_ability", id).at(-1);
  playStep(r, "take", s, all);
};

const sealedVault =
  (label: string, amount: number): Driver =>
  (r) => {
    const { id, s: start } = hostedCredits(r, "sealed-vault", 5, 1);
    const s = attempt(start, use(id, "sealed-vault-take-trash"));
    playStep(r, label, s, option(s, new RegExp(`^take ${amount}\\b`, "i")));
  };

const bankJob: Driver = (r) => {
  const b = new Board(r, "runner", 3);
  const [, server] = b.remote("pad-campaign");
  const bank = b.rig("bank-job");
  b.loaded(bank, "hostedCredits", 8);
  const mark = accessMark(b.s);
  let s = walk(run(b.s, server), (x) => !x.run || !!x.pendingChoice);
  r.snap("run", s);
  const yes = option(s, /bank job/i);
  if (yes && !option(s, /^take 0\b/i)) s = attempt(s, yes);
  s = playStep(r, "take-zero", s, option(s, /^take 0\b/i));
  s = r.snap("take-zero", accessing(s).s);
  r.fact("accessed", accessedAfter(s, mark), "take-zero");
};

const clyde =
  (credits: number): Driver =>
  (r) => {
    const b = new Board(r, "runner", credits);
    b.remote("clyde-van-rite", true);
    stackOf(b, 0);
    setZone(b.s, "runner:heap", []);
    const asked = (x: GameState) =>
      !!option(x, /top card of/i) || !!option(x, /pay 1/i);
    let s = b.s;
    let open: GameState | undefined;
    s = corpTurnBegins(s, [], (x) => {
      if (!asked(x) || open) return undefined;
      open = x;
      const pay = option(x, /pay 1/i);
      return pay && attempt(x, pay);
    });
    const at = r.snap("turn-begins", open ?? s);
    const can = (match: RegExp) => {
      const found = option(at, match);
      return !!found && legal(at, found);
    };
    r.fact("legal(choose-trash)", can(/top card of/i), "turn-begins");
    r.fact("legal(choose-pay)", can(/pay 1/i), "turn-begins");
    r.snap("choose-pay", s);
  };

const fullyOperational: Driver = (r) => {
  const b = new Board(r, "corp", 5);
  b.remote("jinja-city-grid", true);
  setZone(b.s, "corp:rd", []);
  b.rd(
    "ice-wall",
    "hedge-fund",
    ...Array.from({ length: 8 }, () => "pad-campaign"),
  );
  const [operation] = b.hq("fully-operational");
  let s = attempt(b.s, legalAction(b.s, "play_operation", operation!)!);
  s = r.snap("play", attempt(s, option(s, /^draw 2/i)!));
  let repetitions = 0;
  let installed = false;
  s = go(s, idle, ["install-dest"], (x) => {
    const gain = option(x, /^gain 2/i);
    if (gain) {
      repetitions += 1;
      return attempt(x, gain);
    }
    const ice = option(x, /ice wall/i);
    if (!ice || installed) return undefined;
    installed = true;
    return attempt(x, ice);
  });
  r.snap("jinja", s);
  r.snap("repeat", s);
  r.fact("repetitions(Fully Operational)", repetitions, "repeat");
};

const hyperloopScored: Driver = (r) => {
  const b = new Board(r, "corp", 5);
  const [id] = b.remote("hyperloop-extension");
  b.card(id).advancementCounters = 3;
  const s = corpWindow(b.s);
  r.snap("score", go(attempt(s, legalAction(s, "score_agenda", id)!), idle));
};

const hyperloopStolen: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  const [, server] = b.remote("hyperloop-extension");
  r.snap("steal", accessing(run(b.s, server)).s);
};

/** The marks of the encounter in progress, under the ice's title. */
function encounterFacts(r: Report, label: string, s: GameState, id: string) {
  const enc = s.run?.encounter;
  if (enc?.iceId !== id) return;
  const { title, subroutines } = s.cards[id]!;
  r.fact(`subroutines(${title})`, subroutines?.length ?? 0, label);
  r.fact(
    `brokenSubroutines(${title})`,
    enc.broken.filter(Boolean).length,
    label,
  );
  enc.broken.forEach((broken, i) =>
    r.fact(`broken(${title},${i + 1})`, broken, label),
  );
  r.fact(`fullyBroken(${title})`, enc.fullyBrokenByRunner === true, label);
}

/** Ashigaru with its first subroutine broken, then Utopia Shard used. */
function ashigaruAfterShard(r: Report): GameState {
  const b = new Board(r, "runner", 10);
  const ice = b.ice("ashigaru", "rd");
  setZone(b.s, "corp:hq", []);
  b.hq("hedge-fund", "hedge-fund", "hedge-fund");
  setZone(b.s, "corp:archives", []);
  setZone(b.s, "corp:rd", []);
  b.rd("hedge-fund");
  setZone(b.s, "runner:heap", []);
  b.rig("hippo");
  const shard = b.rig("utopia-shard");
  const curupira = b.rig("curupira");
  const report = (label: string, s: GameState) => {
    r.snap(label, s);
    encounterFacts(r, label, s, ice);
    r.fact("legal(hippo)", !!option(s, /hippo/i), label);
    return s;
  };
  let s = report("run", walk(run(b.s, "rd"), inEncounter(ice)));
  for (let i = 0; i < 3; i++) s = attempt(s, use(curupira, "curupira-pump"));
  s = report("break-first", attempt(s, use(curupira, "curupira-break")));
  s = attempt(s, offered(s, "use_paid_ability", shard).at(0)!);
  // Both abilities wait, and Curupira's resolves first in this case.
  const first = option(s, /curupira/i);
  if (first) s = attempt(s, first);
  return report("shard", s);
}

const ashigaruHippo: Driver = (r) => {
  const s = ashigaruAfterShard(r);
  const hippo = option(s, /hippo/i);
  r.fact("legal(hippo)", !!hippo && legal(s, hippo), "hippo");
  r.snap("hippo", hippo ? attempt(s, hippo) : s);
};

const ashigaruDecline: Driver = (r) => {
  let s = ashigaruAfterShard(r);
  const no = option(s, /decline/i);
  if (no) s = attempt(s, no);
  s = r.snap(
    "decline",
    walk(s, (x) => !x.run?.encounter),
  );
  r.snap("finish", accessing(s).s);
};

const massDriverNPot: Driver = (r) => {
  const b = new Board(r, "runner", 12);
  const nPot = b.ice("n-pot", "hq");
  const quandary = b.ice("quandary", "hq");
  setZone(b.s, "server:hq:ice", [quandary, nPot]);
  b.rig("hippo");
  const driver = b.rig("mass-driver");
  let s = walk(run(b.s, "hq"), inEncounter(quandary));
  s = attempt(s, breakWith(driver));
  s = walk(s, (x) => !!option(x, /hippo/i));
  s = attempt(s, option(s, /hippo/i)!);
  s = r.snap("reach", walk(s, inEncounter(nPot)));
  encounterFacts(r, "reach", s, nPot);
  for (let n = 1; n <= 4; n++) {
    const again = offered(s, "use_paid_ability", nPot).at(0);
    r.fact(`legal(use-${n})`, !!again && legal(s, again), `use-${n}`);
    if (again) s = attempt(s, again);
    r.snap(`use-${n}`, s);
    encounterFacts(r, `use-${n}`, s, nPot);
  }
};

export const drivers: Record<string, Driver> = {
  "9.3.2b-hippo-konjin#a": hippoOffTheServer,
  "9.3.2b-hippo-konjin#b": hippoKonjin,
  "9.3.2b-hippo-installed-after-first-break": hippoInstalledLate,
  "8.1.4a-chiyashi-facedown-crypsis": chiyashi,
  "9.5.5-ci-fund-take-all": ciFund,
  "9.5.5-sealed-vault-trash#a": sealedVault("take-two", 2),
  "9.5.5-sealed-vault-trash#b": sealedVault("take-zero", 0),
  "1.1.3-bank-job-take-zero": bankJob,
  "9.12.3c-clyde-van-rite-empty-stack#a": clyde(6),
  "9.12.3c-clyde-van-rite-empty-stack#b": clyde(0),
  "9.12.4b-fully-operational-jinja": fullyOperational,
  "9.6.5a-hyperloop-extension#a": hyperloopScored,
  "9.6.5a-hyperloop-extension#b": hyperloopStolen,
  "6.5.7a-ashigaru-utopia-shard#a": ashigaruHippo,
  "6.5.7a-ashigaru-utopia-shard#b": ashigaruDecline,
  "9.8.6-mass-driver-n-pot": massDriverNPot,
};
