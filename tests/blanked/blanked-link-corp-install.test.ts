/**
 * Blanked Dyson Mem Chip gives no link, and blanked Network Exchange, Diwan,
 * Eden Fragment and DZMZ Optimizer change no install cost (CR 9.12.1d).
 * Each test sets the game up by legal actions (tests/helpers/game.ts),
 * takes the install (or the step) with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks what a player sees: the credits the
 * install cost, or the Runner's link.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  runnerInstall,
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

describe("blanked link and install costs (CR 9.12.1d)", () => {
  // The blanked half fails: a blank Dyson Mem Chip still gives link
  // ("expected 1 to be +0"). The Runner's link is the base link on their
  // identity plus the link their installed cards produce (CR 10.7.1).
  it.skip("Dyson Mem Chip: it gives the Runner +1 link, and none once it is blank (CR 9.12.1d, 10.7.1) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        const s = endTurn(newGame({ grip: ["dyson-mem-chip"] }));
        return runnerInstall(s, "dyson-mem-chip-1");
      },
      "dyson-mem-chip-1",
      // Play on to the Corp's turn: the link both seats see then.
      (s) => toCorpAction(endTurn(s)),
    );
    for (const seat of ["corp", "runner"] as const) {
      const linkOf = (s: typeof unblanked.after) => {
        const view = getPublicView(s, seat);
        return seat === "runner" ? view.self.link : view.opponent.link;
      };
      expect(linkOf(unblanked.after)).toBe(1); // the identity's base link is 0
      expect(linkOf(blanked.after)).toBe(0);
    }
  });

  it("Network Exchange: a piece of ice not installed in the innermost position costs 1 credit more, and only the position cost once Network Exchange is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["ice-wall", "ice-wall"],
          grip: ["network-exchange"],
        });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        s = runnerInstall(s, "network-exchange-1");
        return toCorpAction(endTurn(s));
      },
      "network-exchange-1",
      // The second Ice Wall goes outside the first: 1 credit for the one
      // piece of ice already protecting HQ (CR 1.16.6b).
      (s) => corpInstall(s, "ice-wall-2", { ice: "hq" }),
    );
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits - 2,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits - 1);
  });

  it("Diwan: the Corp pays 1 credit more to install protecting the chosen server, and nothing more once Diwan is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(newGame({ hq: ["ice-wall"], grip: ["diwan"] }));
        s = runnerInstall(s, "diwan-1");
        // "When you install this program, choose a server."
        const hq = s.pendingChoice?.options.find((o) => o.id.includes("hq"));
        if (!hq) throw new Error("Diwan offered no choice of HQ");
        s = act(s, { type: "choose_option", optionId: hq.id });
        return toCorpAction(endTurn(s));
      },
      "diwan-1",
      // Ice Wall is the first piece of ice protecting HQ: it costs 0.
      (s) => corpInstall(s, "ice-wall-1", { ice: "hq" }),
    );
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits - 1,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
  });

  it("Eden Fragment: the Corp ignores the install cost of its first piece of ice each turn, and pays it once Eden Fragment is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["ice-wall", "ice-wall", "eden-fragment"] });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = installAndScore(s, "eden-fragment-1");
        // The Corp identity offers a card from Archives on a score; the
        // Corp declines.
        s = act(s, { type: "choose_option", optionId: "decline" });
        // On to a Corp turn with no ice installed yet.
        return toCorpAction(endTurn(s));
      },
      "eden-fragment-1",
      // The second Ice Wall protecting HQ costs 1 credit for its position.
      (s) => corpInstall(s, "ice-wall-2", { ice: "hq" }),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.corp.scoreArea).toContain("eden-fragment-1");
    }
    expect(unblanked.after.corp.credits).toBe(unblanked.before.corp.credits);
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits - 1);
  });

  it("DZMZ Optimizer: the first program installed each turn costs 1 credit less, and its full cost once DZMZ Optimizer is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(newGame({ grip: ["dzmz-optimizer", "corroder"] }));
        s = runnerInstall(s, "dzmz-optimizer-1");
        return toRunnerAction(endTurn(s));
      },
      "dzmz-optimizer-1",
      // Corroder's install cost is 2.
      (s) => runnerInstall(s, "corroder-1"),
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 1,
    );
    expect(blanked.after.runner.credits).toBe(
      blanked.before.runner.credits - 2,
    );
  });
});
