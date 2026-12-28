/**
 * Drivers for the cases of `area-15.json` where an ability plays an event or
 * operation: its play cost and additional costs are paid as the ability
 * resolves (CR 1.16.4a, 1.16.4b, 1.16.10b). A driver builds the position,
 * plays the listed steps and reports. It does not say what should happen.
 *
 * The batch's own key used here:
 * - `legal(<step>)`: whether the engine lists and accepts that step's move.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { evalEffect, legalActions } from "../../src/index.js";
import type { Effect, GameState } from "../../src/index.js";
import { toCorpAction } from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
import {
  attempt,
  legal,
  option,
  playStep,
  use,
} from "./area-15-credits.drivers.js";
import { raw } from "./driving.js";
import type { Driver } from "./driving.js";
import { Board } from "./harness.js";

/** Same Old Thing plays `title` out of a heap holding `heap`. */
const sameOldThing =
  (at: {
    clicks: number;
    credits: number;
    heap: string[];
    donut?: boolean;
    step: string;
    title: RegExp;
  }): Driver =>
  (r) => {
    const b = new Board(r, "runner", at.credits);
    setZone(b.s, "runner:grip", []);
    b.s.runner.clicks = at.clicks;
    const sot = b.rig("same-old-thing");
    if (at.donut) b.rig("donut-taganes");
    b.heap(...at.heap);
    b.stack(...Array<string>(5).fill("corroder"));
    const using = use(sot, "sot-play");
    r.fact("legal(use)", legal(b.s, using), "use");
    const s = r.snap("use", attempt(b.s, using));
    playStep(r, at.step, s, option(s, at.title));
  };

const donut = (credits: number, step: string, title: RegExp): Driver =>
  sameOldThing({
    clicks: 4,
    credits,
    heap: ["diesel", "sure-gamble"],
    donut: true,
    step,
    title,
  });

const luckyFind = (clicks: number): Driver =>
  sameOldThing({
    clicks,
    credits: 10,
    heap: ["lucky-find"],
    step: "play-lucky-find",
    title: /Lucky Find/,
  });

const suddenCommandment =
  (credits: number): Driver =>
  (r) => {
    const b = new Board(r, "corp", credits);
    setZone(b.s, "corp:hq", []);
    b.s.corp.clicks = 3;
    b.rig("donut-taganes");
    const [playing] = b.hq("sudden-commandment", "hedge-fund");
    b.rd(...Array<string>(5).fill("ice-wall"));
    let s = raw(b.s, { type: "play_operation", cardId: playing! });
    s = r.snap("play-sc", s);
    const hedge = option(s, /Hedge Fund/);
    r.fact(
      "legal(play-hedge-fund)",
      !!hedge && legal(s, hedge),
      "play-hedge-fund",
    );
    const next = hedge ?? option(s, /decline/i);
    r.snap("play-hedge-fund", next ? raw(s, next) : s);
  };

/**
 * Synchrocyclotron and the turn's first double operation. After the first
 * operation in HQ resolves, Corporate Shuffle is played, or only looked at.
 */
const firstDouble =
  (at: {
    clicks: number;
    first: string;
    step: string;
    unrezzed?: boolean;
    top?: string;
    lookOnly?: boolean;
    credits?: number;
  }): Driver =>
  (r) => {
    const b = new Board(r, "corp", at.credits ?? 20);
    setZone(b.s, "corp:hq", []);
    b.s.corp.clicks = at.clicks;
    const [synchro] = b.remote("synchrocyclotron", !at.unrezzed);
    const [first, shuffle] = b.hq(at.first, "corporate-shuffle");
    b.rd(at.top ?? "ice-wall", ...Array<string>(12).fill("ice-wall"));
    const basic = (cardId: string) =>
      ({ type: "play_operation", cardId }) as const;
    let s = at.top ? diagnosed(b.s, first!, /^Play /) : raw(b.s, basic(first!));
    // Ultraviolet Clearance may install a card; it is declined.
    while (s.pendingChoice) s = raw(s, option(s, /decline|done/i)!);
    s = r.snap(at.step, s);
    if (at.unrezzed) {
      s = r.snap("rez-synchro", raw(s, { type: "rez_asset", cardId: synchro }));
    }
    s = toCorpAction(s);
    if (at.lookOnly) {
      r.fact("legal(play-shuffle)", legal(s, basic(shuffle!)), "play-shuffle");
      r.snap("play-shuffle", s);
    } else {
      playStep(r, "play-shuffle", s, basic(shuffle!));
    }
  };

/** Reuse with one click left: can the Corp play it? */
const reuseOnLastClick =
  (synchro: boolean): Driver =>
  (r) => {
    const b = new Board(r, "corp", 10);
    setZone(b.s, "corp:hq", []);
    b.s.corp.clicks = 1;
    b.s.runner.credits = 3;
    if (synchro) b.remote("synchrocyclotron", true);
    const [reuse] = b.hq("reuse", "hedge-fund", "hedge-fund");
    const play = { type: "play_operation", cardId: reuse! } as const;
    r.fact("legal(play-reuse)", legal(b.s, play), "play-reuse");
    r.snap("play-reuse", b.s);
  };

/** Bryan Stinson plays a transaction, then Corporate Shuffle is played. */
const stinson =
  (transaction: string, step: string): Driver =>
  (r) => {
    const b = new Board(r, "corp", 10);
    setZone(b.s, "corp:hq", []);
    b.s.corp.clicks = 3;
    b.s.runner.credits = 3;
    b.remote("synchrocyclotron", true);
    const [bryan] = b.remote("bryan-stinson", true);
    b.archives(transaction);
    const [shuffle] = b.hq("corporate-shuffle", "ice-wall");
    b.rd(...Array<string>(12).fill("ice-wall"));
    const ability = legalActions(b.s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === bryan,
    );
    let s = raw(b.s, ability!);
    while (s.pendingChoice) s = raw(s, option(s, /^Play /)!);
    s = toCorpAction(r.snap(step, s));
    playStep(r, "play-shuffle", s, {
      type: "play_operation",
      cardId: shuffle!,
    });
  };

/**
 * Accelerated Diagnostics paid for, then its effect run on its own: played as
 * an action, the cards it looks at are in no zone list (filed, area 13).
 */
function diagnosed(before: GameState, ad: string, playing: RegExp): GameState {
  const s = structuredClone(before);
  s.corp.clicks -= 1;
  const run = (effect: Effect) => {
    s.pendingChoice = null;
    const done = evalEffect({ state: s, sourceId: ad }, effect);
    if (!done.ok) throw new Error(done.error);
  };
  const answer = (match: RegExp) =>
    run(s.pendingChoice!.options.find((o) => match.test(o.label))!.effect);
  run({ op: "do", action: { kind: "accelerated_diagnostics" } });
  answer(playing);
  if (s.pendingChoice) answer(/^Play no more/);
  return s;
}

export const drivers: Record<string, Driver> = {
  "1.16.4b-same-old-thing-donut#a": donut(5, "play-diesel", /Diesel/),
  "1.16.4b-same-old-thing-donut#b": donut(5, "play-sure-gamble", /Sure Gamble/),
  "1.16.4b-same-old-thing-donut#c": donut(6, "play-sure-gamble", /Sure Gamble/),
  "1.16.10b-same-old-thing-lucky-find#a": luckyFind(3),
  "1.16.10b-same-old-thing-lucky-find#b": luckyFind(2),
  "1.16.4b-sudden-commandment-donut#a": suddenCommandment(7),
  "1.16.4b-sudden-commandment-donut#b": suddenCommandment(8),
  "8.6.3-first-double#a": firstDouble({
    clicks: 4,
    first: "blue-level-clearance",
    step: "play-blc",
    unrezzed: true,
  }),
  "8.6.3-first-double#b": firstDouble({
    clicks: 4,
    first: "accelerated-diagnostics",
    step: "play-ad",
    top: "blue-level-clearance",
  }),
  "8.6.3-first-double#c": firstDouble({
    clicks: 4,
    first: "accelerated-diagnostics",
    step: "play-ad",
    top: "hedge-fund",
  }),
  "8.6.3-first-double#d": firstDouble({
    clicks: 4,
    first: "blue-level-clearance",
    step: "play-blc",
  }),
  "8.6.3-first-double#e": firstDouble({
    clicks: 3,
    first: "blue-level-clearance",
    step: "play-blc",
    unrezzed: true,
    lookOnly: true,
  }),
  "8.6.3-first-double#f": firstDouble({
    clicks: 6,
    first: "ultraviolet-clearance",
    step: "play-uvc",
  }),
  "8.6.3-first-double#g": firstDouble({
    clicks: 3,
    first: "reuse",
    step: "play-reuse",
    credits: 10,
  }),
  "8.6.3-first-double#h": reuseOnLastClick(true),
  "8.6.3-first-double#i": reuseOnLastClick(false),
  "8.6.3-first-double#j": stinson("blue-level-clearance", "stinson-blc"),
  "8.6.3-first-double#k": stinson("hedge-fund", "stinson-hedge"),
};
