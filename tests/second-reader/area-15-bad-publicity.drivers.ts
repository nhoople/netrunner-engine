/**
 * Second reader, CR audit area 15 (keywords and credits): one driver per case
 * of `area-15.json` about taking bad publicity in the middle of something
 * else, the identities that change how the game starts, and the fund. The
 * keys the batch adds are explained in `area-15-keywords.drivers.ts`.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { Driver } from "./driving.js";
import {
  atAction,
  corpWindow,
  dealGame,
  debug,
  go,
  handOver,
  raw,
  rezOnApproach,
  run,
} from "./driving.js";
import { accepts, Board, offered, take } from "./harness.js";

type Stop = (s: GameState) => boolean;

const EDITORIAL = "editorial-division-ad-nihilum";
const OUTFIT = "the-outfit-family-owned-and-operated";
const GRNDL = "grndl-power-unleashed";
const KATE = "kate-mac-mccaffrey-digital-tinker";
const VALENCIA = "valencia-estevez-the-angel-of-cayambe";
const NO_LINK = "gabriel-santiago-consummate-professional";

/** Play the obvious steps on to `stop`, to a choice, or to the next action. */
const on = (s: GameState, stop: Stop = atAction): GameState =>
  go(s, (x) => Boolean(x.pendingChoice) || stop(x) || (atAction(x) && !x.run));

const option = (s: GameState, part: string) =>
  s.pendingChoice?.options.find(
    (o) => o.id.includes(part) || (o.label ?? "").includes(part),
  );

function choose(s: GameState, part: string): GameState {
  const found = option(s, part);
  debug(
    `choice[${s.pendingChoice?.chooser}] ${s.pendingChoice?.prompt ?? ""}: ${(
      s.pendingChoice?.options ?? []
    )
      .map((o) => `${o.id} "${o.label}"`)
      .join(" | ")} -> ${found?.id ?? "(none)"}`,
  );
  if (!found) throw new Error(`no answer "${part}" at ${s.timingKey}`);
  return raw(s, { type: "choose_option", optionId: found.id });
}

/** Whether the open choice is Editorial Division's search of R&D. */
const searchOpen = (s: GameState): boolean =>
  s.pendingChoice?.chooser === "corp" &&
  Boolean(option(s, "Punitive Counterstrike") ?? option(s, "earch"));

/** Whether the engine both lists such a move and accepts it. */
const legal = (s: GameState, type: Action["type"], cardId: string): boolean =>
  offered(s, type, cardId).some((a) => accepts(s, a));

/** Editorial Division finds Punitive Counterstrike. */
function search(s: GameState): GameState {
  if (!option(s, "Punitive Counterstrike")) s = choose(s, "earch");
  return choose(s, "Punitive Counterstrike");
}

/** The game's own set-up, from two decks of cards that do nothing in it. */
const setup =
  (corp: string, runner: string): Driver =>
  (r) => {
    let s = dealGame(r, {
      corp: {
        identityId: corp,
        cards: Array<string>(45).fill("hedge-fund"),
      },
      runner: {
        identityId: runner,
        cards: Array<string>(50).fill("sure-gamble"),
      },
    });
    for (let i = 0; i < 2; i++) {
      if (legalActions(s).some((a) => a.type === "keep_starting_hand")) {
        s = raw(s, { type: "keep_starting_hand" });
      }
    }
    r.snap("setup", on(s));
  };

const editorialValentao: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  b.identity("corp", EDITORIAL);
  b.s.corp.credits = 10;
  b.rd("punitive-counterstrike", "hedge-fund", "hedge-fund");
  const ice = b.ice("valentao", "hq", false);
  let s = rezOnApproach(run(b.s, "hq"), ice);
  if (!s.corp.badPublicity && option(s, "ad publicity")) {
    s = choose(s, "ad publicity");
  }
  r.snap("pay", s);
  r.fact("legal(search)", searchOpen(s), "pay");
  s = search(s);
  r.snap("search", s);
};

const editorialDirectAccess: Driver = (r) => {
  const b = new Board(r, "runner", 6);
  b.identity("corp", EDITORIAL);
  b.identity("runner", NO_LINK);
  b.s.corp.credits = 20;
  b.rd("punitive-counterstrike", "hedge-fund", "hedge-fund");
  const first = b.ice("valentao", "hq", false);
  const second = b.ice("valentao", "rd", false);
  const [event] = b.grip("direct-access");
  let s = take(b.s, "play_event", event, (a) =>
    JSON.stringify(a).includes('"hq"'),
  );
  r.snap("direct-access", s);
  const rez = (at: GameState, ice: string, step: string) => {
    let x = rezOnApproach(at, ice);
    if (!x.cards[ice]!.rezzed && option(x, "ad publicity")) {
      x = choose(x, "ad publicity");
    }
    r.snap(`${step}-rez`, x);
    r.snap(`${step}-search`, x);
    r.fact(`legal(${step}-search)`, searchOpen(x), `${step}-search`);
    return x;
  };
  s = on(rez(s, first, "first"));
  if (s.pendingChoice) s = on(choose(s, "decline"));
  r.snap("end-run", s);
  rez(run(s, "rd"), second, "second");
};

const editorialBroadcastSquareGrim: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  b.identity("corp", EDITORIAL);
  b.identity("runner", NO_LINK);
  b.s.corp.credits = 10;
  b.rd("punitive-counterstrike", "hedge-fund", "hedge-fund");
  b.remote("broadcast-square", true);
  const [campaign] = b.remote("pad-campaign");
  const ice = b.ice("grim", "hq", false);
  const guy = b.rig("fall-guy");
  let s = rezOnApproach(run(b.s, "hq"), ice);
  s = on(s, (x) => Boolean(x.trace));
  r.snap("rez", s);
  if (!s.trace) throw new Error("no trace");
  s = raw(s, { type: "boost_trace", credits: 0 });
  s = raw(s, { type: "spend_link", amount: 3 });
  s = raw(s, { type: "resolve_trace" });
  for (const step of ["trace", "search-offer", "probe-rez", "probe-fall-guy"]) {
    r.snap(step, s);
  }
  r.fact("legal(search-offer)", searchOpen(s), "search-offer");
  r.fact(
    "chooser(search-offer)",
    s.pendingChoice?.chooser ?? "none",
    "search-offer",
  );
  r.fact("legal(probe-rez)", legal(s, "rez_asset", campaign), "probe-rez");
  r.fact(
    "legal(probe-fall-guy)",
    legal(s, "use_paid_ability", guy),
    "probe-fall-guy",
  );
  s = choose(s, "decline");
  r.snap("decline", s);
  if (!legal(s, "rez_asset", campaign)) s = handOver(s);
  const can = legal(s, "rez_asset", campaign);
  r.fact("legal(rez-after)", can, "rez-after");
  if (can) s = take(s, "rez_asset", campaign);
  r.snap("rez-after", s);
};

const tallieOutfit: Driver = (r) => {
  const b = new Board(r, "corp", 10);
  b.identity("corp", OUTFIT);
  b.s.corp.credits = 5;
  b.s.runner.credits = 10;
  b.s.turn.successfulRunLastTurn = true;
  b.rig("tallie-perrault");
  const [op] = b.hq("economic-warfare");
  let s = on(take(b.s, "play_operation", op), () => false);
  r.snap("play", s);
  const offered = Boolean(s.pendingChoice);
  r.fact("legal(tallie)", offered, "tallie");
  if (offered) s = choose(s, "ive the Corp");
  r.snap("tallie", on(s));
};

const corporateScandalFund =
  (counters: number): Driver =>
  (r) => {
    const b = new Board(r, "runner", 20);
    const [current] = b.grip("corporate-scandal");
    let s = on(take(b.s, "play_event", current));
    s.runner.credits = 5;
    s.corp.badPublicity = counters;
    if (s.runner.clicks !== 3) throw new Error("not 3 clicks");
    s = run(s, "archives");
    r.snap("run", s);
    r.fact("runner.badPublicityFund", s.badPublicityFund ?? 0, "run");
  };

const exposeMoreCounters: Driver = (r) => {
  const b = new Board(r, "corp", 5);
  b.s.corp.credits = 5;
  b.s.corp.badPublicity = 1;
  const [expose] = b.remote("expose", true);
  b.card(expose).advancementCounters = 3;
  let s = corpWindow(b.s);
  const can = legal(s, "use_paid_ability", expose);
  r.fact("legal(use)", can, "use");
  if (can) s = take(s, "use_paid_ability", expose);
  r.snap("use", s);
};

export const drivers: Record<string, Driver> = {
  "1.6.2-valencia-outfit-setup": setup(OUTFIT, VALENCIA),
  "1.6.1a-grndl-setup": setup(GRNDL, KATE),
  "1.6.2-grndl-valencia-setup": setup(GRNDL, VALENCIA),
  "8.1.2e-editorial-valentao-rez": editorialValentao,
  "9.6.5c-editorial-direct-access": editorialDirectAccess,
  "10.3.2-editorial-broadcast-square-grim": editorialBroadcastSquareGrim,
  "10.6.1-tallie-outfit-give": tallieOutfit,
  "1.9.4-corporate-scandal-fund#a": corporateScandalFund(0),
  "1.9.4-corporate-scandal-fund#b": corporateScandalFund(2),
  "1.2.4-expose-more-counters": exposeMoreCounters,
};
