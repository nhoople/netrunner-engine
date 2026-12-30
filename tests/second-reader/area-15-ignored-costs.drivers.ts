/**
 * Drivers for the cases of `area-15.json` where a cost is ignored, or where
 * a chosen card leaves with another: Whistleblower's steal and Chain
 * Reaction (CR 1.16.5c, 1.15.2e). A driver builds the position, plays the
 * listed steps and reports. It does not say what should happen.
 *
 * The batch's own key used here is `legal(<step>)`: whether the engine lists
 * and accepts that step's move.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { attempt, legal, option, steal } from "./area-15-credits.drivers.js";
import { drive, idle, raw, run, toAccessOf, what } from "./driving.js";
import type { Driver } from "./driving.js";
import { Board } from "./harness.js";
import type { Report } from "./harness.js";

const settle = (s: GameState): GameState => drive(s, idle);

const listed = (s: GameState, type: Action["type"]): Action | undefined =>
  legalActions(s).find((a) => a.type === type);

/**
 * The Runner trashes Whistleblower to choose `name`, then accesses the
 * agenda. A steal with nothing to decline is part of the access step.
 */
const whistleblower =
  (agendaDef: string, name: string, credits: number): Driver =>
  (r) => {
    const b = new Board(r, "runner", credits);
    b.rig("whistleblower");
    const [agenda, server] = b.remote(agendaDef);
    b.grip("sure-gamble", "sure-gamble", "sure-gamble");
    let s = drive(run(b.s, server), (x) => !!x.pendingChoice);
    const choose = s.pendingChoice?.options.find((o) =>
      o.label.endsWith(`name ${name}`),
    );
    if (!choose) throw new Error(`no choice to name ${name}: ${what(s)}`);
    s = raw(s, { type: "choose_option", optionId: choose.id });
    s = r.snap("whistleblower", s);
    const accessing = toAccessOf(s, agenda);
    const decline = listed(accessing, "finish_access");
    r.snap(
      "access",
      decline ? accessing : settle(attempt(accessing, steal(agenda))),
    );
    r.fact("legal(decline)", !!decline && legal(accessing, decline), "decline");
    if (!decline) return;
    r.fact("legal(steal)", legal(accessing, steal(agenda)), "steal");
    r.snap("decline", settle(raw(accessing, decline)));
  };

/** The event is played with Awakening Center chosen first. */
const chainReaction =
  (withPad: boolean): Driver =>
  (r) => {
    const b = new Board(r, "runner", 5);
    b.s.runner.clicks = 1;
    b.s.turn.successfulRunServersThisTurn = ["hq", "rd", "archives"];
    b.s.turn.successfulHqRunThisTurn = true;
    b.s.turn.successfulRdRunThisTurn = true;
    b.s.turn.successfulArchivesRunThisTurn = true;
    const [center] = b.remote("awakening-center", true);
    // Installed onto its host, unrezzed and facedown (CR 8.5.1a, 1.13.12).
    const eli = b.hostedOn("eli-1-0", center);
    Object.assign(b.card(eli), { installedOnHost: true, faceup: false });
    const pad = withPad ? b.remote("pad-campaign", true)[0] : null;
    const corroder = b.rig("corroder");
    const [event] = b.grip("chain-reaction");

    const playing: Action = { type: "play_event", cardId: event! };
    r.fact("legal(play)", legal(b.s, playing), "play");
    const played = r.snap("play", attempt(b.s, playing));
    const pick = (s: GameState, id: string) => option(s, new RegExp(`:${id}$`));
    const first = r.snap("first", raw(played, pick(played, center)!));
    const asked = first.pendingChoice?.chooser === "runner";

    const probe = (label: string, move: Action | undefined): Action | null => {
      const ok = asked && !!move && legal(first, move);
      r.fact(`legal(${label})`, ok, label);
      return ok ? move : null;
    };
    probe("second-same", pick(first, center));
    probe("second-none", option(first, /done|decline|stop|none/i));
    finish(r, first, probe("second-eli", pick(first, eli)), {
      label: withPad ? "finish-eli" : "finish",
      corroder,
    });
    if (!pad) return;
    finish(r, first, probe("second-pad", pick(first, pad)), {
      label: "finish-pad",
      corroder,
    });
  };

/** Take the second pick; the Corp trashes Corroder; the event finishes. */
function finish(
  r: Report,
  first: GameState,
  second: Action | null,
  { label, corroder }: { label: string; corroder: string },
): void {
  let s = second ? raw(first, second) : first;
  const corpPick: Action =
    option(s, new RegExp(`${corroder}$`)) ??
    ({ type: "choose_trash_program", cardId: corroder } as const);
  s = attempt(s, corpPick);
  r.snap(label, s);
}

export const drivers: Record<string, Driver> = {
  "1.16.5c-whistleblower#a": whistleblower(
    "obokata-protocol",
    "Obokata Protocol",
    5,
  ),
  "1.16.5c-whistleblower#b": whistleblower(
    "obokata-protocol",
    "NAPD Contract",
    5,
  ),
  "1.16.5c-whistleblower#c": whistleblower("napd-contract", "NAPD Contract", 2),
  "1.2.4-chain-reaction#a": chainReaction(false),
  "1.2.4-chain-reaction#b": chainReaction(true),
};
