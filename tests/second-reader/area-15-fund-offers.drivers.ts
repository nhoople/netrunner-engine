/**
 * Second reader, area 15: one driver per case for the 4 cases of
 * `area-15.json` on being offered a payment that only the bad publicity fund
 * covers (slice 15b). A driver builds the position by legal moves, sets only
 * the credit pools, the Corp's bad publicity and the grip's size, plays the
 * listed steps and reports. It does not say what should happen.
 *
 * The keys `legal(<step>)` and `runner.badPublicityFund` are those of
 * `area-15-credits.drivers.ts`. `chooser(pay)` is the player who may take the
 * step that pays, and `known(runner,corp-bid)` whether the Runner's own view
 * names the Corp's bid while they choose how to pay their own.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { getPublicView } from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { corpInstall, rez } from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
import { walk } from "../helpers/walk.js";
import {
  corpBid,
  legal,
  names,
  onHq,
  option,
  playStep,
  reportFund,
  runnerAction,
  runnerBid,
  runOn,
  use,
} from "./area-15-credits.drivers.js";
import type { Driver } from "./driving.js";
import { raw } from "./driving.js";
import { offered } from "./harness.js";
import type { Report } from "./harness.js";

/** Four cards that do nothing about damage or being trashed. */
const FILLER = ["sure-gamble", "easy-mark", "infiltration", "dirty-laundry"];

/** A run on HQ, the ice rezzed as it is approached, to `stop` or its end. */
const runInto = (
  s: GameState,
  iceId: string,
  stop: (x: GameState) => boolean,
): GameState =>
  walk(runOn(s, "hq"), (x) => !x.run || stop(x), { rez: [iceId] });

function netShield(r: Report): void {
  const id = "net-shield-1";
  let s = runnerAction(
    { hq: ["neural-katana"], grip: ["net-shield", ...FILLER] },
    { runner: 0, badPublicity: 1 },
    onHq("neural-katana"),
    [id],
  );
  setZone(s, "runner:grip", s.runner.hand.slice(0, 4));
  if (s.runner.hand.length !== 4) throw new Error("the grip is not 4 cards");
  names(r, s, id);
  const hit = (x: GameState) => x.runner.hand.length < 4;
  s = runInto(s, "neural-katana-1", (x) => !!x.pendingDamage || hit(x));
  reportFund(r, "encounter", s);
  const prevent = use(id, "net-shield-prevent");
  r.fact("legal(net-shield)", legal(s, prevent), "encounter");
  r.snap("encounter", s);
  s = playStep(r, "net-shield", s, prevent);
  reportFund(r, "net-shield", s);
  if (s.pendingDamage) s = raw(s, { type: "accept_damage" });
  r.snap("damage", s);
}

function cityHall(r: Report): void {
  const id = "new-angeles-city-hall-1";
  let s = runnerAction(
    { hq: ["bandwidth"], grip: ["new-angeles-city-hall"] },
    { runner: 0, badPublicity: 2 },
    onHq("bandwidth"),
    [id],
  );
  names(r, s, id);
  s = runInto(s, "bandwidth-1", (x) => !!x.pendingTags || x.runner.tags > 0);
  reportFund(r, "encounter", s);
  const prevent = use(id, "nach-prevent-tag");
  r.fact("legal(city-hall)", legal(s, prevent), "encounter");
  r.snap("encounter", s);
  s = playStep(r, "city-hall", s, prevent);
  reportFund(r, "city-hall", s);
  r.snap(
    "tag",
    walk(s, (x) => !x.run || !x.pendingTags),
  );
}

function fairchild(r: Report): void {
  const id = "net-shield-1";
  let s = runnerAction(
    { hq: ["fairchild-1-0"], grip: ["net-shield"] },
    { runner: 0, badPublicity: 1 },
    onHq("fairchild-1-0"),
    [id],
  );
  names(r, s, id);
  // With one way out the engine takes it without asking, or asks only which
  // card to trash.
  s = runInto(
    s,
    "fairchild-1-0-1",
    (x) => !!x.pendingChoice || !x.runner.installed.includes(id),
  );
  reportFund(r, "encounter", s);
  const pay = option(s, /^Pay/);
  const canTrash = !!option(s, /trash/i) || !s.runner.installed.includes(id);
  r.fact("legal(trash)", canTrash, "encounter");
  r.fact("legal(pay)", !!pay && legal(s, pay), "encounter");
  r.fact(
    "chooser(pay)",
    pay ? (s.pendingChoice?.chooser ?? null) : null,
    "encounter",
  );
  r.snap("encounter", s);
  s = playStep(r, "pay", s, pay);
  reportFund(r, "pay", s);
  r.cannotObserve(
    "installed(Net Shield)",
    "with nothing left to pay, the second subroutine trashes the only installed card in the same step",
  );
}

// The engine starts no psi game when no ice protects the server (filed, with
// a skipped test in `rulings-2-upgrade-1.test.ts`): an unrezzed Ice Wall the
// Runner passes stands in, and changes no credits.
function capriceTwoSources(r: Report): void {
  const id = "caprice-nisei-1";
  let s = runnerAction(
    { hq: ["caprice-nisei", "ice-wall"] },
    { runner: 2, corp: 5, badPublicity: 2 },
    (c) => rez(corpInstall(onHq("ice-wall")(c), id, { root: "hq" }), id),
  );
  const onePool = /^1 from bad publicity$/;
  s = walk(
    runOn(s, "hq"),
    (x) => !x.run || offered(x, "psi_runner_bid").length > 0,
  );
  r.snap("run", s);
  reportFund(r, "run", s);
  r.fact("legal(pay)", !!option(s, onePool), "run");
  s = r.snap("bids", raw(raw(s, runnerBid(2)), corpBid(1)));
  reportFund(r, "bids", s);
  const seen = getPublicView(s, "runner").pendingChoice?.prompt ?? "";
  r.fact("known(runner,corp-bid)", /Corp bid 1\b/.test(seen), "bids");
  r.fact("chooser(pay)", s.pendingChoice?.chooser ?? null, "bids");
  const pay = option(s, onePool);
  r.fact("legal(pay)", !!pay && legal(s, pay), "bids");
  s = playStep(r, "pay", s, pay);
  reportFund(r, "pay", s);
}

export const drivers: Record<string, Driver> = {
  "10.6.2-net-shield-fund": netShield,
  "10.6.2-new-angeles-city-hall-fund": cityHall,
  "10.6.2-fairchild-fund": fairchild,
  "10.14.4c-caprice-two-sources": capriceTwoSources,
};
