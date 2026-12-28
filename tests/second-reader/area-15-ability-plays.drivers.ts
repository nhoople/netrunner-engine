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

export const drivers: Record<string, Driver> = {
  "1.16.4b-same-old-thing-donut#a": donut(5, "play-diesel", /Diesel/),
  "1.16.4b-same-old-thing-donut#b": donut(5, "play-sure-gamble", /Sure Gamble/),
  "1.16.4b-same-old-thing-donut#c": donut(6, "play-sure-gamble", /Sure Gamble/),
  "1.16.10b-same-old-thing-lucky-find#a": luckyFind(3),
  "1.16.10b-same-old-thing-lucky-find#b": luckyFind(2),
  "1.16.4b-sudden-commandment-donut#a": suddenCommandment(7),
  "1.16.4b-sudden-commandment-donut#b": suddenCommandment(8),
};
