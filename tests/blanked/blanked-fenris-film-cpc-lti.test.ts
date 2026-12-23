/**
 * Blanked DJ Fenris, Film Critic, CPC Generator and Long-Term Investment no
 * longer act: Fenris no longer has his hosted identity's text, Film Critic
 * neither hosts an accessed agenda nor scores one, CPC Generator gives the
 * Corp nothing, Long-Term Investment neither gains credits nor its paid
 * ability (CR 9.12.1d). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), fires the real event with the card as printed and
 * then blanked (`unblankedThenBlanked`), and checks what a player sees:
 * credits, where the agenda is, the choices offered, whether an ability may
 * be used.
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
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { hostCard } from "../helpers/setup.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The paid abilities of `cardId` the player with priority may use now. */
const usable = (s: GameState, cardId: string) =>
  legalActions(s).filter(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );

describe("blanked DJ Fenris (CR 9.12.1d)", () => {
  it.skip("DJ Fenris: Fenris has the text of the g-mod identity he hosts, and not once Fenris is blank (CR 9.12.1d) (filed, area 10)", () => {
    const offered: string[][] = [];
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          grip: ["dj-fenris", "access-to-globalsec"],
        });
        s = endTurn(s);
        s = runnerInstall(s, "dj-fenris-1");
        // Fenris hosts a g-mod identity from outside the game as he is
        // installed. The engine offers no such choice when he is
        // installed, so Hayley Kaplan is hosted on him with `hostCard`.
        hostCard(s, "hayley-kaplan-universal-scholar", "dj-fenris-1");
        return toRunnerAction(endTurn(s));
      },
      "dj-fenris-1",
      // Hayley Kaplan: "The first time you install a card each turn, you
      // may install another card of the same type from your grip (paying
      // its install cost)."
      (s) => {
        s = runnerInstall(s, "access-to-globalsec-1");
        offered.push((s.pendingChoice?.options ?? []).map((o) => o.id));
        return s;
      },
    );
    expect(unblanked.after.runner.installed).toContain("access-to-globalsec-1");
    expect(offered[0]).toEqual(["accept", "decline"]);
    expect(blanked.after.runner.installed).toContain("access-to-globalsec-1");
    expect(offered[1]).toEqual([]);
  });
});

describe("blanked Film Critic (CR 9.12.1d)", () => {
  /**
   * The Corp installs Priority Requisition in a new remote; the Runner
   * installs Film Critic, runs on the remote and accesses the agenda.
   */
  function accessAgendaWithFilmCritic(): GameState {
    let s = newGame({
      hq: ["priority-requisition"],
      grip: ["film-critic"],
    });
    s = corpInstall(s, "priority-requisition-1", "new");
    const server = serverOf(s, "priority-requisition-1");
    s = endTurn(s);
    s = runnerInstall(s, "film-critic-1");
    return startRun(s, server, "breach", null);
  }

  const hostOnFilmCritic = {
    type: "access_host_agenda_on_film_critic",
    cardId: "priority-requisition-1",
    hostId: "film-critic-1",
  } as const;

  it("Film Critic: an accessed agenda may be hosted on Film Critic instead of stolen, and not once Film Critic is blank (CR 7.2.1)", () => {
    const offered: boolean[] = [];
    const { unblanked, blanked } = unblankedThenBlanked(
      accessAgendaWithFilmCritic,
      "film-critic-1",
      (s) => {
        s = act(s, { type: "access_card", cardId: "priority-requisition-1" });
        const host = legalActions(s).some(
          (a) => a.type === hostOnFilmCritic.type,
        );
        offered.push(host);
        s = act(
          s,
          host
            ? hostOnFilmCritic
            : { type: "steal_agenda", cardId: "priority-requisition-1" },
        );
        return toRunnerAction(s);
      },
    );
    expect(offered).toEqual([true, false]);
    expect(unblanked.after.cards["film-critic-1"]!.hostedCardIds).toContain(
      "priority-requisition-1",
    );
    expect(unblanked.after.runner.scoreArea).not.toContain(
      "priority-requisition-1",
    );
    expect(blanked.after.runner.scoreArea).toContain("priority-requisition-1");
  });

  it("Film Critic: [click][click] adds the agenda hosted on Film Critic to the score area, and not once Film Critic is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = accessAgendaWithFilmCritic();
        s = act(s, { type: "access_card", cardId: "priority-requisition-1" });
        s = act(s, hostOnFilmCritic);
        // On to the Runner's next turn, with 4 clicks.
        return toRunnerAction(endTurn(toRunnerAction(s)));
      },
      "film-critic-1",
      (s) => {
        const ability = usable(s, "film-critic-1")[0];
        return ability ? act(s, ability) : s;
      },
    );
    expect(unblanked.after.runner.scoreArea).toContain(
      "priority-requisition-1",
    );
    expect(unblanked.after.runner.clicks).toBe(
      unblanked.before.runner.clicks - 2,
    );
    expect(usable(blanked.before, "film-critic-1")).toEqual([]);
    expect(blanked.after.runner.scoreArea).not.toContain(
      "priority-requisition-1",
    );
    expect(blanked.after.cards["film-critic-1"]!.hostedCardIds).toContain(
      "priority-requisition-1",
    );
  });
});

describe("blanked CPC Generator and Long-Term Investment (CR 9.12.1d)", () => {
  it("CPC Generator: the first time each turn the Runner clicks for 1[credit] the Corp gains 1[credit], and nothing once CPC Generator is blank (CR 5.2.7b)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["cpc-generator"] });
        s = corpInstall(s, "cpc-generator-1", "new");
        s = rez(s, "cpc-generator-1");
        return endTurn(s);
      },
      "cpc-generator-1",
      (s) => act(s, { type: "basic_gain_credit" }),
    );
    for (const { before, after } of [unblanked, blanked]) {
      expect(after.runner.credits).toBe(before.runner.credits + 1);
    }
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits + 1,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
  });

  /** Long-Term Investment installed and rezzed on the Corp's first turn. */
  function longTermInvestment(): GameState {
    // Enough cards in R&D for the Corp's draws over the turns played.
    let s = newGame({
      hq: ["long-term-investment"],
      rd: Array<string>(8).fill("hedge-fund"),
    });
    s = corpInstall(s, "long-term-investment-1", "new");
    return rez(s, "long-term-investment-1");
  }

  const hosted = (s: GameState) =>
    s.cards["long-term-investment-1"]!.hostedCredits ?? 0;

  it("Long-Term Investment: when the Corp's turn begins it places 2[credit] on itself, and nothing once it is blank (CR 5.6.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => endTurn(longTermInvestment()),
      "long-term-investment-1",
      toCorpAction,
    );
    expect(hosted(unblanked.after)).toBe(hosted(unblanked.before) + 2);
    expect(hosted(blanked.after)).toBe(hosted(blanked.before));
  });

  it('Long-Term Investment: with at least 8[credit] on it, it gains "[click]: Take any number of credits from Long-Term Investment.", and not once it is blank (CR 9.12.1d)', () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = longTermInvestment();
        // Four of the Corp's turns begin: 4 x 2[credit].
        for (let turn = 0; turn < 4; turn++) s = toCorpAction(endTurn(s));
        expect(hosted(s)).toBe(8);
        return s;
      },
      "long-term-investment-1",
      // The Corp uses the ability and takes all 8[credit].
      (s) => {
        const ability = usable(s, "long-term-investment-1")[0];
        if (!ability) return s;
        s = act(s, ability);
        return act(s, { type: "choose_option", optionId: "take:8" });
      },
    );
    expect(usable(unblanked.before, "long-term-investment-1")).not.toEqual([]);
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits + 8,
    );
    expect(unblanked.after.corp.clicks).toBe(unblanked.before.corp.clicks - 1);
    expect(hosted(unblanked.after)).toBe(0);
    expect(usable(blanked.before, "long-term-investment-1")).toEqual([]);
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
    expect(hosted(blanked.after)).toBe(8);
  });
});
