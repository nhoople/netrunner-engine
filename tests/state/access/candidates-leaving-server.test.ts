/**
 * FX-breach: a candidate that leaves the breached server ceases to be a
 * candidate (CR 7.4.5), however it left. One check,
 * `src/state/access/candidateZones.ts`, read by the breach's "are there
 * candidates" step, `access_card`, `finish_breach` and the legal-move list.
 * The moved card is a new object that is a candidate again only where a
 * rule says so: entering Archives during a breach of Archives (CR 7.4.6d).
 *
 * FX-hq-draw: a breach of HQ offers its hand as one choice, "a random card
 * from HQ" (`HQ_RANDOM_CANDIDATE`), and draws the card only when the Runner
 * takes it (CR 7.3.4a), so no seat learns the card before it is accessed.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  HQ_RANDOM_CANDIDATE,
  legalActions,
} from "../../../src/index.js";
import { seedRng } from "../../../src/state/rng.js";
import { accessFromHq } from "../../helpers/setup.js";
import type { GameState } from "../../../src/state/types/game.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import { uninstallCard } from "../../../src/state/uninstallAndPosition/uninstall.js";
import { moveCard } from "../../../src/state/zones.js";
import { Board, Report, offered } from "../../second-reader/harness.js";
import {
  accessedSince,
  drive,
  go,
  idle,
  playRun,
  raw,
  run,
} from "../../second-reader/driving.js";
import type { Hook } from "../../second-reader/driving.js";
import { engineIdView } from "../../helpers/seatView.js";

const accessChoices = (s: GameState): string[] =>
  legalActions(s)
    .filter((a) => a.type === "access_card")
    .map((a) => (a as { cardId: string }).cardId);

const toAccessChoice = (s: GameState): GameState =>
  drive(s, (x) => accessChoices(x).length > 0);

/** A remote server with no ice, holding two unrezzed assets. */
function remoteWithTwoAssets() {
  const b = new Board(new Report(), "runner", 5);
  const [pad, remote] = b.remote("pad-campaign");
  const melange = b.root("melange-mining-corp", remote);
  return { b, remote, pad, melange };
}

describe("a candidate that leaves the breached server is not accessed (CR 7.4.5)", () => {
  it("a card installed out of HQ during a breach is not accessed: Ice Wall installed by Poétrï Luxury Brands after a steal stays unseen (CR 7.4.5)", () => {
    const b = new Board(new Report(), "runner", 5);
    b.identity("corp", "poetri-luxury-brands-all-the-rage");
    const [takeover, wall] = b.hq("hostile-takeover", "ice-wall");
    const [legwork] = b.grip("legwork");
    const from = b.s.log.length;
    let s = toAccessChoice(playRun(b.s, legwork!, "hq"));
    // Legwork accesses 2 more cards: HQ is offered as one random choice.
    expect(accessChoices(s)).toEqual([HQ_RANDOM_CANDIDATE]);
    let installed = false;
    const hook: Hook = (x) => {
      if (!installed && offered(x, "access_card", HQ_RANDOM_CANDIDATE).length) {
        // The draw falls on Hostile Takeover.
        return accessFromHq(x, takeover!);
      }
      if (
        x.pendingChoice?.options.some((o) => o.id === `choose-card:${wall}`)
      ) {
        installed = true;
      }
      if (installed && x.run && x.timingKey === "breach.awaitAccess") {
        // Ice Wall is now installed: it is no longer offered.
        expect(accessChoices(x)).not.toContain(wall);
      }
      return undefined;
    };
    s = go(
      s,
      idle,
      [`choose-card:${wall}`, "install-dest:__new_remote__"],
      hook,
    );
    expect(installed).toBe(true);
    expect(s.runner.scoreArea).toContain(takeover);
    expect(s.cards[wall!]!.zone).toMatch(/^server:remote.*:ice$/);
    expect(s.cards[wall!]!.faceup).toBe(false);
    expect(accessedSince(s, from)).toEqual(["Hostile Takeover"]);
  });

  it("a candidate trashed mid-breach by something other than Mumbad Virtual Tour or MaW is not offered, and access_card refuses it citing CR 7.4.5", () => {
    const { b, remote, pad, melange } = remoteWithTwoAssets();
    let s = toAccessChoice(run(b.s, remote));
    expect(accessChoices(s).sort()).toEqual([pad, melange].sort());
    // The Corp trashes Melange Mining Corp through the shared trash
    // procedure while the Runner is choosing what to access.
    trashCard(s, melange, { by: "corp" });
    expect(s.cards[melange]!.zone).toBe("corp:archives");
    expect(accessChoices(s)).toEqual([pad]);
    const refused = applyAction(s, { type: "access_card", cardId: melange });
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.cites.map((c) => c.number)).toContain("7.4.5");
    }
    const from = s.log.length;
    s = go(s, idle);
    expect(accessedSince(s, from)).toEqual(["PAD Campaign"]);
  });

  it("a candidate returned to HQ mid-breach of a remote server is not offered, and the breach can finish without it (CR 7.4.5)", () => {
    const { b, remote, pad, melange } = remoteWithTwoAssets();
    let s = toAccessChoice(run(b.s, remote));
    s = raw(s, { type: "access_card", cardId: pad });
    uninstallCard(s, melange, "hand");
    expect(s.cards[melange]!.zone).toBe("corp:hq");
    const from = s.log.length;
    s = go(s, idle);
    expect(accessedSince(s, from)).toEqual([]);
    expect(s.log.slice(from).join("\n")).toMatch(
      /1 candidate\(s\) left the breached server and ceased to be candidates \(CR 7\.4\.5, 1\.12\.1\)/,
    );
  });

  it("an upgrade in Archives' root trashed mid-breach of Archives is still accessed, as a new object in Archives (CR 7.4.5, 7.4.6d)", () => {
    const b = new Board(new Report(), "runner", 5);
    const grid = b.root("hokusai-grid", "archives");
    const fund = b.archives("hedge-fund");
    let s = toAccessChoice(run(b.s, "archives"));
    expect(accessChoices(s).sort()).toEqual([fund, grid].sort());
    s = raw(s, { type: "access_card", cardId: fund });
    trashCard(s, grid, { by: "corp" });
    expect(s.cards[grid]!.zone).toBe("corp:archives");
    const from = s.log.length;
    s = go(s, idle);
    expect(accessedSince(s, from)).toContain("Hokusai Grid");
  });

  it("when a card leaves HQ before the Runner's random access, the access draws from the cards still in HQ, and no log line says which card left (CR 7.3.4a, 7.4.5)", () => {
    const b = new Board(new Report(), "runner", 5);
    const grid = b.root("hokusai-grid", "hq");
    const hand = b.hq("hedge-fund", "pad-campaign", "ice-wall");
    let s = toAccessChoice(run(b.s, "hq"));
    expect(accessChoices(s).sort()).toEqual([grid, HQ_RANDOM_CANDIDATE].sort());
    s = raw(s, { type: "access_card", cardId: grid });
    // While the Runner accesses Hokusai Grid, a card leaves HQ.
    const left = hand[0]!;
    trashCard(s, left, { by: "corp" });
    const from = s.log.length;
    s = go(s, idle);
    const accessed = accessedSince(s, from);
    expect(accessed).toHaveLength(1);
    expect(s.log.slice(from).join("\n")).not.toMatch(
      /left the breached server|drawn at random/,
    );
    expect(accessed[0]).not.toBe(s.cards[left]!.title);
    expect(hand.slice(1).map((id) => s.cards[id]!.title)).toContain(
      accessed[0],
    );
  });

  it("an upgrade in HQ's root returned to HQ mid-breach of HQ ceases to be a candidate, and the log says so (CR 7.4.5)", () => {
    const b = new Board(new Report(), "runner", 5);
    const grid = b.root("hokusai-grid", "hq");
    b.hq("pad-campaign");
    let s = toAccessChoice(run(b.s, "hq"));
    s = raw(s, { type: "access_card", cardId: HQ_RANDOM_CANDIDATE });
    // While the Runner accesses PAD Campaign, the grid returns to HQ.
    expect(s.run?.accessingCardId).toBeTruthy();
    uninstallCard(s, grid, "hand");
    expect(s.cards[grid]!.zone).toBe("corp:hq");
    const from = s.log.length;
    s = go(s, idle);
    expect(accessedSince(s, from)).toEqual([]);
    expect(s.log.slice(from).join("\n")).toMatch(
      /1 candidate\(s\) left the breached server and ceased to be candidates \(CR 7\.4\.5, 1\.12\.1\)/,
    );
  });

  it("a breach of HQ does not pick its random card before the Runner accesses it: the Corp's view holds no HQ hand id as a candidate (CR 7.3.4a, 10.2.2a)", () => {
    const b = new Board(new Report(), "runner", 5);
    b.root("hokusai-grid", "hq");
    const hand = b.hq("hedge-fund", "pad-campaign", "ice-wall");
    const s = toAccessChoice(run(b.s, "hq"));
    const view = engineIdView(s, "corp");
    const values: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === "string") values.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(view.run);
    expect(values.filter((v) => hand.includes(v))).toEqual([]);
    expect(view.run?.accessCandidates).toContain(HQ_RANDOM_CANDIDATE);
    // Nor does the engine's own run state.
    values.length = 0;
    walk(s.run);
    expect(values.filter((v) => hand.includes(v))).toEqual([]);
  });

  it("the Corp moving a hand card out of HQ mid-breach does not change what the Runner's view shows (CR 7.3.4a, 10.2.2a)", () => {
    const shown = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const b = new Board(new Report(), "runner", 5);
      const grid = b.root("hokusai-grid", "hq");
      const hand = b.hq("hedge-fund", "pad-campaign", "ice-wall");
      let s = toAccessChoice(run(b.s, "hq"));
      s = raw(s, { type: "access_card", cardId: grid });
      // The Corp moves one of its hand cards out of HQ: each in turn.
      trashCard(s, hand[i]!, { by: "corp" });
      s = drive(s, (x) => x.timingKey === "breach.awaitAccess");
      expect(s.timingKey).toBe("breach.awaitAccess");
      shown.add(
        JSON.stringify({
          choices: accessChoices(s),
          run: engineIdView(s, "runner").run,
        }),
      );
    }
    // Whichever card left, the Runner sees the same thing.
    expect(shown.size).toBe(1);
    expect([...shown][0]).toContain(HQ_RANDOM_CANDIDATE);
  });

  it("a random HQ access draws from the cards in HQ at the moment of access: a card that enters HQ mid-breach can be the one accessed (CR 7.3.4a, 7.4.6b)", () => {
    const accessed = new Set<string>();
    for (let seed = 1; seed <= 16; seed++) {
      const b = new Board(new Report(), "runner", 5);
      const grid = b.root("hokusai-grid", "hq");
      b.hq("hedge-fund");
      const [pad, wall] = b.rd("pad-campaign", "ice-wall");
      let s = toAccessChoice(run(b.s, "hq"));
      seedRng(s, seed);
      s = raw(s, { type: "access_card", cardId: grid });
      // While the Runner accesses Hokusai Grid, two cards enter HQ.
      moveCard(s, pad!, "corp:hq");
      moveCard(s, wall!, "corp:hq");
      const from = s.log.length;
      s = go(s, idle);
      const got = accessedSince(s, from);
      expect(got).toHaveLength(1);
      accessed.add(got[0]!);
    }
    expect(accessed.has("PAD Campaign") || accessed.has("Ice Wall")).toBe(true);
  });

  it("access_card naming a card in HQ is refused: the Runner chooses a random card from HQ, not a specific one (CR 7.3.4a)", () => {
    const b = new Board(new Report(), "runner", 5);
    const [fund] = b.hq("hedge-fund", "pad-campaign");
    const s = toAccessChoice(run(b.s, "hq"));
    expect(accessChoices(s)).toEqual([HQ_RANDOM_CANDIDATE]);
    expect(applyAction(s, { type: "access_card", cardId: fund! }).ok).toBe(
      false,
    );
  });

  for (const decision of ["yes", "no"] as const) {
    it(`a candidate that moves from HQ into HQ's root mid-breach is a new object, accessed only if the Runner declares it a candidate (${decision}; CR 1.12.1, 7.4.6a, 10.3.1j)`, () => {
      const b = new Board(new Report(), "runner", 5);
      const grid = b.root("hokusai-grid", "hq");
      const [georgia] = b.hq("georgia-emelyov");
      let s = toAccessChoice(run(b.s, "hq"));
      expect(accessChoices(s).sort()).toEqual(
        [grid, HQ_RANDOM_CANDIDATE].sort(),
      );
      s = raw(s, { type: "access_card", cardId: grid });
      moveCard(s, georgia!, "server:hq:root");
      const from = s.log.length;
      s = go(s, idle, [`root-access:${decision}:${georgia}`]);
      expect(s.log.slice(from).join("\n")).toMatch(
        /The Runner declares whether the card that entered the root becomes a candidate/,
      );
      expect(accessedSince(s, from)).toEqual(
        decision === "yes" ? ["Georgia Emelyov"] : [],
      );
    });
  }

  it("a card declared a candidate after moving from HQ into HQ's root does not cost the Runner their random access from HQ (CR 1.12.1, 7.3.4a, 7.4.6a)", () => {
    const b = new Board(new Report(), "runner", 5);
    const grid = b.root("hokusai-grid", "hq");
    const [georgia, fund] = b.hq("georgia-emelyov", "hedge-fund");
    let s = toAccessChoice(run(b.s, "hq"));
    // A card in HQ moves into HQ's root.
    s = raw(s, { type: "access_card", cardId: grid });
    moveCard(s, georgia!, "server:hq:root");
    const from = s.log.length;
    s = go(s, idle, [`root-access:yes:${georgia}`]);
    expect(accessedSince(s, from).sort()).toEqual(
      [s.cards[georgia!]!.title, s.cards[fund!]!.title].sort(),
    );
  });

  for (const server of ["hq", "rd"] as const) {
    it(`the run state holds card ids only as values, never as keys, so a seat view that hides the ids of cards in HQ and R&D hides them all (${server}; CR 10.2.2a)`, () => {
      const b = new Board(new Report(), "runner", 5);
      b.root("hokusai-grid", server);
      if (server === "hq") b.hq("hedge-fund", "pad-campaign", "ice-wall");
      else b.rd("hedge-fund", "pad-campaign", "ice-wall");
      const s = toAccessChoice(run(b.s, server));
      expect(s.run!.accessCandidateZones?.length).toBeGreaterThan(0);
      const keys: string[] = [];
      const walk = (v: unknown): void => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object") {
          for (const [k, x] of Object.entries(v)) {
            keys.push(k);
            walk(x);
          }
        }
      };
      walk(s.run);
      expect(keys.filter((k) => k in s.cards)).toEqual([]);
    });
  }
});
