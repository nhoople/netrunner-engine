/**
 * FX-breach: a candidate that leaves the breached server ceases to be a
 * candidate (CR 7.4.5), however it left. One check,
 * `src/state/access/candidateZones.ts`, read by the breach's "are there
 * candidates" step, `access_card`, `finish_breach` and the legal-move list.
 * The moved card is a new object that is a candidate again only where a
 * rule says so: entering Archives during a breach of Archives (CR 7.4.6d).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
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
    // Legwork accesses 2 more cards: with 2 cards in HQ, both are candidates.
    expect(accessChoices(s).sort()).toEqual([takeover!, wall!].sort());
    let installed = false;
    const hook: Hook = (x) => {
      if (!installed && offered(x, "access_card", takeover!).length) {
        return raw(x, { type: "access_card", cardId: takeover! });
      }
      if (x.pendingChoice?.options.some((o) => o.id === `hq-install:${wall}`)) {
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
      [`hq-install:${wall}`, "install-dest:__new_remote__"],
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

  it("when the card drawn at random from HQ leaves before it is accessed, the Runner still accesses a random card from HQ (CR 7.3.4a, 7.4.5)", () => {
    const b = new Board(new Report(), "runner", 5);
    const grid = b.root("hokusai-grid", "hq");
    const hand = b.hq("hedge-fund", "pad-campaign", "ice-wall");
    let s = toAccessChoice(run(b.s, "hq"));
    const drawn = accessChoices(s).find((id) => id !== grid)!;
    expect(hand).toContain(drawn);
    s = raw(s, { type: "access_card", cardId: grid });
    // While the Runner accesses Hokusai Grid, the HQ card drawn for this
    // breach leaves HQ.
    trashCard(s, drawn, { by: "corp" });
    const from = s.log.length;
    s = go(s, idle);
    const accessed = accessedSince(s, from);
    expect(accessed).toHaveLength(1);
    // Which HQ card the engine drew is not for the Runner to learn: no log
    // line says the drawn card left (CR 7.3.4a, 10.2.2a).
    expect(s.log.slice(from).join("\n")).not.toMatch(
      /left the breached server|drawn at random/,
    );
    expect(accessed[0]).not.toBe(s.cards[drawn]!.title);
    expect(
      hand.filter((id) => id !== drawn).map((id) => s.cards[id]!.title),
    ).toContain(accessed[0]);
  });

  for (const decision of ["yes", "no"] as const) {
    it(`a candidate that moves from HQ into HQ's root mid-breach is a new object, accessed only if the Runner declares it a candidate (${decision}; CR 1.12.1, 7.4.6a, 10.3.1j)`, () => {
      const b = new Board(new Report(), "runner", 5);
      const grid = b.root("hokusai-grid", "hq");
      const [georgia] = b.hq("georgia-emelyov");
      let s = toAccessChoice(run(b.s, "hq"));
      expect(accessChoices(s).sort()).toEqual([grid, georgia!].sort());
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
    const drawn = accessChoices(s).find((id) => id !== grid)!;
    // The card drawn from HQ for this breach moves into HQ's root.
    const other = drawn === georgia ? fund! : georgia!;
    s = raw(s, { type: "access_card", cardId: grid });
    moveCard(s, drawn, "server:hq:root");
    const from = s.log.length;
    s = go(s, idle, [`root-access:yes:${drawn}`]);
    expect(accessedSince(s, from).sort()).toEqual(
      [s.cards[drawn]!.title, s.cards[other]!.title].sort(),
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
