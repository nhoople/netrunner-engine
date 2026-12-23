/**
 * Blanked Personal Workshop, Oberth Protocol, Anson Rose, Estelle Moon and
 * The Archivist do nothing (CR 9.12.1d). Each test sets the game up by
 * legal actions (tests/helpers/game.ts), fires the card's real trigger with
 * the card as printed and then blanked (`unblankedThenBlanked`), and checks
 * what a player sees: counters, advancement counters, or bad publicity.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Power and advancement counters: open to both players (CR 10.2.3a). */
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const advancement = (s: GameState, id: string) =>
  s.cards[id]!.advancementCounters ?? 0;

describe("blanked Runner turn-begin and score triggers (CR 9.12.1d)", () => {
  it("Personal Workshop: when the Runner's turn begins, 1 power counter is removed from a hosted card, and none once the Workshop is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(newGame({ grip: ["personal-workshop", "corroder"] }));
        s = runnerInstall(s, "personal-workshop-1");
        // "[click]: Host a program ... from your grip on Personal Workshop
        // and place power counters on it equal to its install cost."
        s = act(toRunnerAction(s), {
          type: "use_paid_ability",
          cardId: "personal-workshop-1",
          abilityId: "personal-workshop-host",
        });
        s = act(s, { type: "choose_option", optionId: "pw-host:corroder-1" });
        // Corroder's install cost is 2.
        expect(power(s, "corroder-1")).toBe(2);
        return endTurn(s);
      },
      "personal-workshop-1",
      // The Corp's turn passes; the Runner's turn begins.
      (s) => toRunnerAction(s),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["corroder-1"]!.zone).toBe(
        "hosted:personal-workshop-1",
      );
    }
    expect(power(unblanked.after, "corroder-1")).toBe(1);
    expect(power(blanked.after, "corroder-1")).toBe(2);
  });

  it("The Archivist: when the Corp scores a security agenda they must trace[1] and take 1 bad publicity if it fails, and no trace once The Archivist is blank (CR 9.12.1d)", () => {
    const badPublicity = (s: GameState) => s.corp.badPublicity ?? 0;
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["ar-enhanced-security"],
          grip: ["the-archivist"],
        });
        s = endTurn(s);
        // The Archivist: "+1[link]".
        s = runnerInstall(s, "the-archivist-1");
        s = toCorpAction(endTurn(s));
        // AR-Enhanced Security is a security agenda needing 3 counters.
        s = corpInstall(s, "ar-enhanced-security-1", "new");
        s = advance(s, "ar-enhanced-security-1");
        s = advance(s, "ar-enhanced-security-1");
        s = toCorpAction(endTurn(s));
        return advance(s, "ar-enhanced-security-1");
      },
      "the-archivist-1",
      (s) => {
        s = score(s, "ar-enhanced-security-1");
        // The Corp spends nothing on the trace and the Runner no link:
        // trace strength 1 against link 1 fails (CR 10.4.4).
        const traced = legalActions(s).some((a) => a.type === "resolve_trace");
        if (traced) {
          s = act(s, { type: "boost_trace", credits: 0 });
          s = act(s, { type: "spend_link", amount: 0 });
          s = act(s, { type: "resolve_trace" });
        }
        return s;
      },
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.corp.scoreArea).toContain("ar-enhanced-security-1");
    }
    expect(badPublicity(unblanked.after)).toBe(
      badPublicity(unblanked.before) + 1,
    );
    expect(badPublicity(blanked.after)).toBe(badPublicity(blanked.before));
  });
});

describe("blanked Corp counter and advancement triggers (CR 9.12.1d)", () => {
  it("Oberth Protocol: the first advance each turn of a card in its server places 1 more advancement counter, and no more once Oberth is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["hostile-takeover", "oberth-protocol", "ar-enhanced-security"],
        });
        // Oberth's rez forfeits an agenda: score Hostile Takeover first.
        s = installAndScore(s, "hostile-takeover-1");
        // Haas-Bioroid: Precision Design offers a card from Archives on a
        // score; the Corp declines.
        s = act(s, { type: "choose_option", optionId: "decline" });
        s = toCorpAction(endTurn(s));
        s = corpInstall(s, "ar-enhanced-security-1", "new");
        const remote = serverOf(s, "ar-enhanced-security-1");
        // Into a root that holds a card, `legalActions` lists the install
        // only with `trashFirst`: the Corp trashes nothing.
        s = act(toCorpAction(s), {
          type: "basic_install",
          cardId: "oberth-protocol-1",
          destination: { kind: "remote_root", serverId: remote },
          trashFirst: true,
        });
        s = act(s, { type: "choose_option", optionId: "cost-card-done" });
        return rez(s, "oberth-protocol-1");
      },
      "oberth-protocol-1",
      (s) => advance(s, "ar-enhanced-security-1"),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.corp.scoreArea).not.toContain("hostile-takeover-1");
      expect(after.cards["oberth-protocol-1"]!.rezzed).toBe(true);
    }
    expect(advancement(unblanked.after, "ar-enhanced-security-1")).toBe(2);
    expect(advancement(blanked.after, "ar-enhanced-security-1")).toBe(1);
  });

  it("Anson Rose: when the Corp's turn begins, 1 advancement token is placed on it, and none once Anson is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["anson-rose"] });
        s = corpInstall(s, "anson-rose-1", "new");
        s = rez(s, "anson-rose-1");
        return toRunnerAction(endTurn(s));
      },
      "anson-rose-1",
      (s) => toCorpAction(endTurn(s)),
    );
    expect(advancement(unblanked.after, "anson-rose-1")).toBe(1);
    expect(advancement(blanked.after, "anson-rose-1")).toBe(0);
  });

  it("Anson Rose: when the Corp rezzes ice it may move Anson's advancement tokens onto that ice, and may not once Anson is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["anson-rose", "ice-wall"] });
        s = corpInstall(s, "anson-rose-1", "new");
        s = rez(s, "anson-rose-1");
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        // The Corp's next turn begins: Anson gets its token.
        s = toCorpAction(endTurn(endTurn(s)));
        expect(advancement(s, "anson-rose-1")).toBe(1);
        s = toRunnerAction(endTurn(s));
        // The Runner approaches Ice Wall and passes priority.
        return act(startRun(s, "hq", "approach_ice", 0), {
          type: "pass_window",
        });
      },
      "anson-rose-1",
      (s) => {
        s = act(s, { type: "rez_ice", cardId: "ice-wall-1" });
        const move = s.pendingChoice?.options.find((o) =>
          o.id.includes("anson-rose-1:ice-wall-1"),
        );
        if (move) s = act(s, { type: "choose_option", optionId: move.id });
        return s;
      },
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["ice-wall-1"]!.rezzed).toBe(true);
    }
    expect(advancement(unblanked.after, "ice-wall-1")).toBe(1);
    expect(advancement(unblanked.after, "anson-rose-1")).toBe(0);
    expect(blanked.after.pendingChoice).toBeNull();
    expect(advancement(blanked.after, "ice-wall-1")).toBe(0);
    expect(advancement(blanked.after, "anson-rose-1")).toBe(1);
  });

  it("Estelle Moon: installing a card in the root of a remote server places 1 power counter on it, and none once Estelle is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["estelle-moon", "pad-campaign"] });
        s = corpInstall(s, "estelle-moon-1", "new");
        return rez(s, "estelle-moon-1");
      },
      "estelle-moon-1",
      (s) => corpInstall(s, "pad-campaign-1", "new"),
    );
    expect(power(unblanked.after, "estelle-moon-1")).toBe(1);
    expect(power(blanked.after, "estelle-moon-1")).toBe(0);
  });
});
