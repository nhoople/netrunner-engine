/**
 * Second reader, FX-facedown-upgrades: one driver per case in
 * `fx-facedown-upgrades.json`. Daniela Jorge Inácio in the root of a remote
 * server, rezzed or not, and the Runner with two, one or no cards in the
 * grip, stealing an agenda beside her or trashing her; and Azef Protocol
 * scored with a SanSan City Grid in another server. A driver builds the
 * position, plays the listed steps and reports. It does not say what should
 * happen.
 *
 * The batch's own keys:
 * - `legal(steal)`, `legal(trash)`: whether the engine offers that move for
 *   the card being accessed.
 * - `legal(score)`: whether the engine carries out the score.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { must } from "../rulings/rulings-helpers.js";
import { accepts, Board, offered } from "./harness.js";
import {
  accessedAfter,
  accessMark,
  corpWindow,
  drive,
  idle,
  run,
  stackOf,
  toAccessOf,
} from "./driving.js";
import type { Driver } from "./driving.js";

const DANIELA = "daniela-jorge-inacio";

/** Access `move`'s card with `grip` cards in the grip, make the move if offered, and end the access. */
function daniela(
  move: "steal" | "trash",
  { rezzed, grip }: { rezzed: boolean; grip: number },
): Driver {
  return (r) => {
    const b = new Board(r, "runner", 10);
    const [upgrade, server] = b.remote(DANIELA, rezzed);
    const agenda =
      move === "steal" ? b.root("project-atlas", server) : undefined;
    b.grip(...Array.from({ length: grip }, () => "sure-gamble"));
    stackOf(b, 5);

    const accessed = agenda ?? upgrade;
    const started = run(b.s, server);
    let s = r.snap("access", toAccessOf(started, accessed));
    const { title } = s.cards[accessed]!;
    // With no move to make on the card, the engine ends the access itself.
    const ended =
      !s.run && accessedAfter(s, accessMark(started)).includes(title);
    if (!ended && s.run?.accessingCardId !== accessed) {
      throw new Error(`${accessed} is not being accessed at ${s.timingKey}`);
    }
    const type = move === "steal" ? "steal_agenda" : "trash_accessed";
    const [action] = offered(s, type, accessed);
    r.fact(`legal(${move})`, Boolean(action), move);
    if (!ended) s = must(s, action ?? { type: "finish_access" });
    // The rest of the breach: any other card is left alone.
    r.snap(
      move,
      drive(s, (x) => idle(x) || offered(x, "access_card").length > 0),
    );
  };
}

export const drivers: Record<string, Driver> = {
  "1.16.10b-daniela-steal-one-card": daniela("steal", {
    rezzed: true,
    grip: 1,
  }),
  "1.16.10-daniela-steal-two-cards": daniela("steal", {
    rezzed: true,
    grip: 2,
  }),
  "1.16.10b-daniela-trash-one-card": daniela("trash", {
    rezzed: true,
    grip: 1,
  }),
  "1.16.10-daniela-trash-two-cards": daniela("trash", {
    rezzed: true,
    grip: 2,
  }),
  "9.1.7-daniela-unrezzed-trash-no-cards": daniela("trash", {
    rezzed: false,
    grip: 0,
  }),
  "9.1.7-daniela-unrezzed-steal-no-cards": daniela("steal", {
    rezzed: false,
    grip: 0,
  }),
  "1.16.1c-azef-cost-trashes-other-server-sansan": (r) => {
    const b = new Board(r, "corp", 30);
    b.remote("sansan-city-grid", true);
    const [azef] = b.remote("azef-protocol");
    b.card(azef).advancementCounters = 3;
    b.grip("sure-gamble", "sure-gamble", "sure-gamble");
    let s = corpWindow(b.s);
    const score = { type: "score_agenda", cardId: azef } as const;
    const legal = accepts(s, score);
    r.fact("legal(score)", legal);
    if (legal) s = drive(must(s, score), idle);
    r.snap("score", s);
  },
};
