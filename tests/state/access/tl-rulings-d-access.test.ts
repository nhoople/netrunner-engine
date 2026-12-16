/**
 * TL-rulings batch d: access an earlier session saw and did not test
 * (items 9 and 14 of the batch).
 *
 * Each expected value comes from the Comprehensive Rules (v26.03) and the
 * card's printed text, quoted at each describe.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  startRun,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { optionIds, pick, walkThrough } from "../../rulings/rulings-helpers.js";

// ---------------------------------------------------------------------------
// Item 9: Casting Call's tags when the agenda is accessed.
// Casting Call: "Install 1 agenda from HQ faceup and host this operation on
// that agenda as a condition counter with 'Whenever the Runner accesses
// host agenda, they take 2 tags.'"
// ---------------------------------------------------------------------------

describe("Casting Call gives the Runner 2 tags when they access its host agenda (printed text; CR 7.1.1)", () => {
  function runOnAgenda(withCastingCall: boolean): GameState {
    let s = newGame({ hq: ["casting-call", "hostile-takeover"] });
    if (withCastingCall) {
      s = play(s, "casting-call-1");
      if (s.pendingChoice) s = pick(s, "hostile-takeover-1");
      if (s.pendingChoice) s = pick(s, "__new_remote__");
    } else {
      s = corpInstall(s, "hostile-takeover-1", "new");
    }
    s = endTurn(s);
    s = startRun(s, "remote-1", "breach", null);
    return passRun(s);
  }

  it("the Runner takes 2 tags on accessing the agenda Casting Call is hosted on", () => {
    const s = runOnAgenda(true);
    expect(s.runner.tags).toBe(2);
    expect(engineIdView(s, "runner").self.tags).toBe(2);
  });

  it("control: accessing the same agenda without Casting Call gives no tags", () => {
    const s = runOnAgenda(false);
    expect(s.runner.tags).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Item 14: cards hosted on Full Immersion RecStudio.
// Full Immersion RecStudio: "can host up to 2 assets and/or agendas." CR
// 7.4.1a: "Each card in the root of the breached server is a candidate."
// CR 4.1.7c: "The location of a hosted object is its host card." So a card
// hosted on a card in the root is not itself in the root, and is not a
// candidate for access.
// ---------------------------------------------------------------------------

describe("an agenda hosted on Full Immersion RecStudio is not accessed when its server is breached (CR 7.4.1a, 4.1.7c)", () => {
  // TL-rulings question: is a card hosted on a card in a server root a candidate when that server is breached? CR 7.4.1a names only "each card in the root", and CR 4.1.7c puts a hosted object on its host, so this test reads it as no. No ruling settles it, and the Cerebral Overwriter ruling test (tests/rulings/tl-rulings-b-cards.test.ts) assumes the hosted card is accessed. The engine accesses it. Owner: cut C (access is area 8 and hosting area 1, both done).
  it.skip("question, CR 7.4.1a vs 4.1.7c: breaching the RecStudio's server accesses the RecStudio but not the agenda hosted on it (filed, cut C)", () => {
    let s = newGame({
      hq: ["full-immersion-recstudio", "hostile-takeover"],
    });
    s = corpInstall(s, "full-immersion-recstudio-1", "new");
    s = rez(s, "full-immersion-recstudio-1");
    s = act(s, {
      type: "basic_install",
      cardId: "hostile-takeover-1",
      destination: { kind: "host_card", hostId: "full-immersion-recstudio-1" },
    });
    expect(s.cards["hostile-takeover-1"]!.zone).toBe(
      "hosted:full-immersion-recstudio-1",
    );
    s = endTurn(s);
    s = startRun(s, "remote-1", "breach", null);
    const walked = walkThrough(s);
    expect(walked.accessed).toContain("full-immersion-recstudio-1");
    expect(walked.accessed).not.toContain("hostile-takeover-1");
    expect(walked.state.runner.scoreArea).not.toContain("hostile-takeover-1");
  });

  it("control: an agenda in the root of the breached server is accessed and stolen", () => {
    let s = newGame({ hq: ["hostile-takeover"] });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = endTurn(s);
    s = startRun(s, "remote-1", "breach", null);
    // The Runner steals when asked (CR 7.2.5a).
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      const steal = optionIds(s).find((id) => id.includes("steal"));
      s = pick(s, steal ?? optionIds(s)[0]!);
    }
    s = passRun(s);
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
  });
});
