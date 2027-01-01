/**
 * Drivers for the cases of `area-15.json` that play The Future Perfect's psi
 * game from HQ (CR 10.14). A driver builds the position, plays the listed
 * steps and reports. It does not say what should happen.
 *
 * The batch's own keys used here:
 * - `chooser(<side>-bid)`: whose move the legal-move list says that bid is.
 * - `legal(<side>-bid-N)`: whether the engine lists or accepts that amount
 *   when it is that side's turn to bid.
 * - `legal(steal)`: whether the Runner was offered the steal, or took it.
 * - `known(<seat>,<side>-bid)`: whether that seat's own view differs when the
 *   bid is another amount.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { getPublicView, queryLegality } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { corpBid, runnerBid } from "./area-15-credits.drivers.js";
import {
  accessedSince,
  idle,
  raw,
  run,
  through,
  toAccessOf,
} from "./driving.js";
import type { Driver } from "./driving.js";
import { accepts, Board, offered } from "./harness.js";
import type { Report } from "./harness.js";

type Side = "runner" | "corp";

/** Report one side's bids, read where that side is asked for them. */
function reportBids(r: Report, s: GameState, side: Side): void {
  const bid = side === "runner" ? runnerBid : corpBid;
  const owners = new Set(
    queryLegality(s)
      .legal.filter(({ action }) => action.type === bid(0).type)
      .map(({ actor }) => actor),
  );
  r.fact(`chooser(${side}-bid)`, [...owners].join(" and "), "run");
  for (const amount of [0, 1, 2, 3]) {
    const listed = offered(s, bid(0).type).some(
      (a) => (a as { amount: number }).amount === amount,
    );
    r.fact(
      `legal(${side}-bid-${amount})`,
      listed || accepts(s, bid(amount)),
      "run",
    );
  }
}

/** Whether `seat` is shown anything that tells the states apart. */
const tells = (seat: Side, states: GameState[]): boolean =>
  new Set(states.map((s) => JSON.stringify(getPublicView(s, seat)))).size > 1;

const futurePerfect =
  (credits: Record<Side, number>, bids: Record<Side, number>): Driver =>
  (r) => {
    const b = new Board(r, "runner", credits.runner);
    b.s.corp.credits = credits.corp;
    const [agenda] = b.hq("the-future-perfect");
    const start = toAccessOf(run(b.s, "hq"), agenda!);
    r.fact("accessed", accessedSince(start, 0), "run");
    reportBids(r, start, "runner");

    const chosen = r.snap("runner-bid", raw(start, runnerBid(bids.runner)));
    reportBids(r, chosen, "corp");
    // Each other amount the player could have bid, in the same position.
    const others = (s: GameState, bid: (n: number) => Action): GameState[] =>
      [0, 1, 2].filter((n) => accepts(s, bid(n))).map((n) => raw(s, bid(n)));
    const unseen = others(start, runnerBid);
    r.fact("known(corp,runner-bid)", tells("corp", unseen), "runner-bid");

    let s = r.snap("corp-bid", raw(chosen, corpBid(bids.corp)));
    r.fact(
      "known(corp,runner-bid)",
      tells(
        "corp",
        unseen.map((x) => raw(x, corpBid(bids.corp))),
      ),
      "corp-bid",
    );
    r.fact(
      "known(runner,corp-bid)",
      tells("runner", others(chosen, corpBid)),
      "corp-bid",
    );

    const [stealing] = offered(s, "steal_agenda");
    if (stealing) s = raw(s, stealing);
    s = r.snap("finish", through(s, idle));
    r.fact(
      "legal(steal)",
      !!stealing || s.cards[agenda!]!.zone === "runner:score",
      "finish",
    );
  };

export const drivers: Record<string, Driver> = {
  "10.14.6-future-perfect-bids-differ": futurePerfect(
    { runner: 5, corp: 5 },
    { runner: 1, corp: 2 },
  ),
  "10.14.3-future-perfect-bids-match": futurePerfect(
    { runner: 1, corp: 0 },
    { runner: 0, corp: 0 },
  ),
};
