/**
 * A card that becomes an agenda in a score area, or a hosted condition
 * counter, is faceup without being rezzed first (CR 8.1.1, 10.1.3, 10.1.4).
 * The engine marks a Corp card there both `faceup` and `rezzed`
 * (src/state/rez/active.ts); a Runner card is only faceup (CR 8.1.4f).
 * Each row runs the one instruction that moves the card.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  evalEffect,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Primitive } from "../../../src/effects/ir/primitive.js";
import { act, newGame, toRunnerAction } from "../../helpers/game.js";
import { hostCard, newRemote, putCard } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const look = (s: GameState, id: string) => {
  const { zone, hostId, faceup, rezzed } = s.cards[id]!;
  return {
    at: hostId ?? zone,
    faceup: Boolean(faceup),
    rezzed: Boolean(rezzed),
  };
};

interface Row {
  name: string;
  /** Put the cards in place; returns the source, the card that moves, and the instruction. */
  board: (s: GameState) => { source: string; card: string; action: Primitive };
  at: string;
  rezzed: boolean;
}

const ROWS: Row[] = [
  {
    name: "Echo Chamber adds itself to the Corp's score area",
    board: (s) => {
      const id = putCard(s, "echo-chamber", `server:${newRemote(s)}:root`).id;
      const action = { kind: "score_self_as_agenda", agendaPoints: 1 } as const;
      return { source: id, card: id, action };
    },
    at: "corp:score",
    rezzed: true,
  },
  {
    name: "Clones are not People adds itself to the Corp's score area",
    board: (s) => {
      const id = putCard(s, "clones-are-not-people", "corp:hq").id;
      return {
        source: id,
        card: id,
        action: { kind: "add_to_corp_score_as_agenda", agendaPoints: 1 },
      };
    },
    at: "corp:score",
    rezzed: true,
  },
  ...(
    [
      "add_hq_agenda_to_score",
      "add_hq_agenda_to_score_with_agenda_points",
    ] as const
  ).map((kind): Row => ({
    name: `an agenda is added from HQ to the Corp's score area (${kind})`,
    board: (s) => {
      const card = putCard(s, "project-beale", "corp:hq").id;
      return {
        source: s.corp.identityId,
        card,
        action: { kind, cardId: card },
      };
    },
    at: "corp:score",
    rezzed: true,
  })),
  {
    name: "Research Grant scores another installed agenda",
    board: (s) => {
      const source = putCard(s, "research-grant", "corp:score").id;
      const card = putCard(
        s,
        "project-beale",
        `server:${newRemote(s)}:root`,
      ).id;
      const kind = "score_installed_agenda_ignore_requirement";
      return { source, card, action: { kind, cardId: card } };
    },
    at: "corp:score",
    rezzed: true,
  },
  {
    name: "Liberated Chela adds itself to the Runner's score area",
    board: (s) => {
      const id = putCard(s, "liberated-chela", "runner:installed").id;
      return { source: id, card: id, action: { kind: "score_self" } };
    },
    at: "runner:score",
    rezzed: false,
  },
  {
    name: "Film Critic adds the agenda she hosts to the Runner's score area",
    board: (s) => {
      const source = putCard(s, "film-critic", "runner:installed").id;
      const card = hostCard(s, "project-beale", source).id;
      return {
        source,
        card,
        action: { kind: "add_hosted_agenda_to_runner_score" },
      };
    },
    at: "runner:score",
    rezzed: true,
  },
  {
    name: "Oversight AI is hosted on the ice it rezzes",
    board: (s) => {
      const ice = putCard(s, "ice-wall", "server:hq:ice").id;
      const id = putCard(s, "oversight-ai", "corp:hq").id;
      const kind = "oversight_ai_host_on_ice";
      return { source: id, card: id, action: { kind, iceId: ice } };
    },
    at: "ice-wall-1",
    rezzed: true,
  },
  {
    name: "Bioroid Efficiency Research is hosted on the bioroid it rezzes",
    board: (s) => {
      const ice = putCard(s, "eli-1-0", "server:hq:ice").id;
      const id = putCard(s, "bioroid-efficiency-research", "corp:hq").id;
      const kind = "host_on_ice";
      return { source: id, card: id, action: { kind, iceId: ice } };
    },
    at: "eli-1-0-1",
    rezzed: true,
  },
  {
    name: "Patch is hosted on an ice as a condition counter",
    board: (s) => {
      const ice = putCard(s, "ice-wall", "server:hq:ice").id;
      const id = putCard(s, "patch", "corp:hq").id;
      const kind = "host_self_as_condition";
      return { source: id, card: id, action: { kind, hostId: ice } };
    },
    at: "ice-wall-1",
    rezzed: true,
  },
  {
    name: "a Runner card hosted as a condition counter is not rezzed",
    board: (s) => {
      const ice = putCard(s, "ice-wall", "server:hq:ice").id;
      const id = putCard(s, "sure-gamble", "runner:grip").id;
      const kind = "host_self_as_condition";
      return { source: id, card: id, action: { kind, hostId: ice } };
    },
    at: "ice-wall-1",
    rezzed: false,
  },
];

describe("a card put faceup into a score area or onto a host without a rez (CR 8.1.1)", () => {
  it.each(ROWS)("$name", ({ board, at, rezzed }) => {
    const s = newGame();
    const { source, card, action } = board(s);
    expect(look(s, card).rezzed).toBe(false);
    const done = evalEffect(
      { state: s, sourceId: source },
      {
        op: "do",
        action,
      },
    );
    expect(done.ok).toBe(true);
    expect(look(s, card)).toEqual({ at, faceup: true, rezzed });
  });

  it("Quantum Predictive Model, accessed while the Runner is tagged, is in the Corp's score area", () => {
    let s = newGame({ hq: ["quantum-predictive-model"], grip: [] });
    s = toRunnerAction(s);
    s.runner.tags = 1;
    s = walk(
      act(s, { type: "basic_run", serverId: "hq" }),
      (now) => now.cards["quantum-predictive-model-1"]!.zone !== "corp:hq",
    );
    expect(look(s, "quantum-predictive-model-1")).toEqual({
      at: "corp:score",
      faceup: true,
      rezzed: true,
    });
  });
});
