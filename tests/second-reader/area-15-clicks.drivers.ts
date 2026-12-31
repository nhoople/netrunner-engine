/**
 * Drivers for the cases of `area-15.json` about clicks spent or lost
 * (CR 1.11.3b, 1.11.4): Sundew, Early Bird, Seidr Laboratories and Heinlein
 * Grid. A driver builds the position, plays the listed steps and reports. It
 * does not say what should happen.
 *
 * The batch's own keys used here:
 * - `legal(<step>)`: whether the engine lists and accepts that step's move.
 * - `corp.rd`: how many cards are in R&D.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { Action, GameState } from "../../src/index.js";
import {
  legal,
  names,
  option,
  playStep,
  steal,
} from "./area-15-credits.drivers.js";
import {
  ability,
  atAction,
  go,
  raw,
  run,
  runnerTurnBegins,
  stackOf,
  toAccessOf,
} from "./driving.js";
import type { Driver } from "./driving.js";
import { Board } from "./harness.js";
import { setZone } from "../helpers/setup.js";

const GAIN_CREDIT: Action = { type: "basic_gain_credit" };

/** The Runner's next action window, with nothing used on the way. */
const nextAction = (s: GameState): GameState =>
  go(s, (x) => atAction(x) && !x.pendingChoice);

const sundewMagnumOpus: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  b.s.corp.credits = 5;
  const magnum = b.rig("magnum-opus");
  b.remote("sundew", true);
  let s = playStep(r, "ability", b.s, ability(b.s, magnum));
  s = nextAction(s);
  playStep(r, "credit", s, GAIN_CREDIT);
};

const earlyBird = (cardId: string): Action => ({
  type: "play_event",
  cardId,
  serverId: "hq",
});

const earlyBirdAfterAbility: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  const magnum = b.rig("magnum-opus");
  const [event] = b.grip("early-bird");
  r.fact("legal(before)", legal(b.s, earlyBird(event!)), "before");
  const s = nextAction(raw(b.s, ability(b.s, magnum)!));
  r.snap("after", s);
  r.fact("legal(after)", legal(s, earlyBird(event!)), "after");
};

const earlyBirdAfterQianju: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  b.rig("qianju-pt");
  const [event] = b.grip("early-bird");
  const s = r.snap("lose", runnerTurnBegins(b.s, ["accept"]));
  r.fact("legal(play)", legal(s, earlyBird(event!)), "play");
};

const seidrIkawah: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  b.identity("corp", "seidr-laboratories-destiny-defined");
  const [agenda, server] = b.remote("ikawah-project");
  const hedge = b.archives("hedge-fund");
  setZone(b.s, "corp:rd", b.rd("ice-wall", "ice-wall", "ice-wall"));
  names(r, b.s, hedge);
  let s = r.snap("run", toAccessOf(run(b.s, server), agenda));
  s = playStep(r, "steal", s, steal(agenda));
  const add = option(s, /hedge/i);
  if (add) s = r.snap("steal", raw(s, add));
  r.fact("corp.rd", s.corp.deck.length, "steal");
};

const heinleinWanton: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  b.root("heinlein-grid", "hq", true);
  b.hq("ice-wall", "hedge-fund", "ipo");
  const [event] = b.grip("wanton-destruction");
  stackOf(b, 3);
  let s = raw(b.s, {
    type: "play_event",
    cardId: event!,
    serverId: "hq",
  });
  s = r.snap(
    "play",
    go(s, (x) => x.pendingChoice?.sourceId === event || !x.run),
  );
  playStep(r, "spend", s, option(s, /wanton:2/));
};

export const drivers: Record<string, Driver> = {
  "1.11.3-sundew-magnum-opus": sundewMagnumOpus,
  "1.11.4-early-bird-after-ability": earlyBirdAfterAbility,
  "1.11.4-early-bird-after-qianju": earlyBirdAfterQianju,
  "1.11.3b-seidr-ikawah": seidrIkawah,
  "1.11.3b-heinlein-wanton": heinleinWanton,
};
