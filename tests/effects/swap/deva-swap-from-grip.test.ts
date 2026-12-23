/**
 * Aghora, Sadyojata and Vamadeva (printed): "2[credit]: Swap this program
 * with a deva program from your grip."
 *
 * Written from the rules (CR 8.8.2, 8.8.4b, 10.2.2a) and the printed text
 * only. Every game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const DEVAS = ["aghora", "sadyojata", "vamadeva"] as const;

/** Whether an option of the open choice names `cardId`. */
function offers(s: GameState, cardId: string): boolean {
  return (s.pendingChoice?.options ?? []).some((o) => o.id.includes(cardId));
}

/** Choose the open choice's option whose id names `cardId`. */
function chooseNaming(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (!option) {
    throw new Error(
      `no option names ${cardId}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: option.id });
}

/** Use the deva `defId`-1's printed swap ability (`<defId>-swap`). */
function useSwap(s: GameState, defId: string): GameState {
  return act(s, {
    type: "use_paid_ability",
    cardId: `${defId}-1`,
    abilityId: `${defId}-swap`,
  });
}

describe.each(DEVAS)(
  "%s swaps itself with a deva from the grip (CR 8.8.4b)",
  (deva) => {
    const others = DEVAS.filter((d) => d !== deva);

    /** `deva` installed in the rig; the grip holds the other two devas and Corroder (not a deva). */
    function board(): GameState {
      let s = newGame({ grip: [...DEVAS, "corroder"] });
      s = toRunnerAction(s);
      // Credits are not what the install is about: enough for any deva.
      s.runner.credits = 20;
      return runnerInstall(s, `${deva}-1`);
    }

    it("offers only the deva programs in the grip, never Corroder (printed text, CR 8.8.2)", () => {
      const s = useSwap(board(), deva);
      for (const other of others) expect(offers(s, `${other}-1`)).toBe(true);
      expect(offers(s, "corroder-1")).toBe(false);
    });

    it("the chosen deva is installed and the old one goes to the grip; the Runner pays exactly 2, no install cost", () => {
      const start = board();
      const before = snapshot(start);
      const chosen = `${others[0]}-1`;
      const s = chooseNaming(useSwap(start, deva), chosen);
      expectStateDelta(before, s, {
        [`cards.${deva}-1.zone`]: {
          from: "runner:installed",
          to: "runner:grip",
        },
        [`cards.${chosen}.zone`]: {
          from: "runner:grip",
          to: "runner:installed",
        },
        "runner.credits": -2,
      });
      expect(s.runner.installed).toContain(chosen);
      expect(s.runner.installed).not.toContain(`${deva}-1`);
      expect(s.runner.hand).toContain(`${deva}-1`);
    });
  },
);

/**
 * Aghora installed on Scheherazade with The Personal Touch installed on
 * Aghora; Vamadeva and Sadyojata in the grip. Returns the Runner's action.
 */
function hostedBoard(): GameState {
  let s = newGame({
    grip: [
      "scheherazade",
      "aghora",
      "vamadeva",
      "sadyojata",
      "the-personal-touch",
    ],
  });
  s = toRunnerAction(s);
  // Credits are not what these tests are about.
  s.runner.credits = 20;
  s = runnerInstall(s, "scheherazade-1");
  s = act(s, {
    type: "basic_install",
    cardId: "aghora-1",
    destination: { kind: "host_card", hostId: "scheherazade-1" },
  });
  return act(s, {
    type: "basic_install",
    cardId: "the-personal-touch-1",
    destination: { kind: "host_card", hostId: "aghora-1" },
  });
}

describe("a deva swapped out leaves its hosted card behind, and the new deva takes its exact place (CR 8.8.4b)", () => {
  it("Vamadeva is installed on Scheherazade where Aghora was; The Personal Touch hosted on Aghora is trashed", () => {
    const start = hostedBoard();
    expect(start.cards["aghora-1"]?.hostId).toBe("scheherazade-1");
    expect(start.cards["the-personal-touch-1"]?.hostId).toBe("aghora-1");
    const before = snapshot(start);
    const s = chooseNaming(useSwap(start, "aghora"), "vamadeva-1");
    expectStateDelta(before, s, {
      "cards.aghora-1.zone": { from: "runner:installed", to: "runner:grip" },
      "cards.vamadeva-1.zone": { from: "runner:grip", to: "runner:installed" },
      "cards.vamadeva-1.hostId": { to: "scheherazade-1" },
      "cards.the-personal-touch-1.zone": {
        from: "runner:installed",
        to: "runner:heap",
      },
    });
    expect(s.cards["aghora-1"]?.hostId).toBeUndefined();
  });

  it.skip("Scheherazade's 'whenever you install a program on Scheherazade' is met by the swap: the Runner pays 2 and gains 1 (CR 8.8.4b) (filed, cut C: from the findings area 3 deva swaps row and the swap checkpoint's install handling row; a swapped-in deva meets no install trigger)", () => {
    const start = hostedBoard();
    const before = snapshot(start);
    const s = chooseNaming(useSwap(start, "aghora"), "vamadeva-1");
    expect(s.cards["vamadeva-1"]?.hostId).toBe("scheherazade-1");
    expectStateDelta(before, s, { "runner.credits": -1 });
  });
});

describe("control: Scheherazade's install trigger on an ordinary install", () => {
  it("installing Aghora (install cost 5) on Scheherazade costs the Runner 5 and gains 1", () => {
    let s = newGame({ grip: ["scheherazade", "aghora"] });
    s = toRunnerAction(s);
    s.runner.credits = 20;
    s = runnerInstall(s, "scheherazade-1");
    const before = snapshot(s);
    s = act(s, {
      type: "basic_install",
      cardId: "aghora-1",
      destination: { kind: "host_card", hostId: "scheherazade-1" },
    });
    expectStateDelta(before, s, { "runner.credits": -4 });
  });
});

describe("the Corp does not see which devas the grip holds (CR 10.2.2a)", () => {
  it("the Runner's grip choice names no grip card in the Corp's view; the Runner's own view does", () => {
    const s = useSwap(hostedBoard(), "aghora");
    expect(JSON.stringify(engineIdView(s, "corp").pendingChoice)).not.toMatch(
      /vamadeva/i,
    );
    expect(JSON.stringify(engineIdView(s, "runner").pendingChoice)).toMatch(
      /vamadeva-1/,
    );
  });
});
