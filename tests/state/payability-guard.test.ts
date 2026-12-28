/**
 * Payability guard (CR 1.16.1, 1.16.10b): every cost the card data writes as
 * an instruction is one the shared check understands.
 *
 * `canPayAll` in src/state/keywordsAndCredits/payability.ts answers "can this
 * be paid?" for every offer and every payment. A cost whose kind it does not
 * know counts as one that can never be paid, so a new card with a new kind of
 * cost would silently never be played, stolen or rezzed. This test gives the
 * players enough of everything and asks the check about every such cost: one
 * that cannot be paid on this board is one the check does not know. Add its
 * kind to `addAction` there.
 */
import { describe, expect, it } from "vitest";
import { loadCardCatalog } from "../../src/cards/load.js";
import type { Effect } from "../../src/effects/ir/effect.js";
import { costAsPayment } from "../../src/effects/keywordsAndCredits/paidOptions.js";
import { canPayAll } from "../../src/state/keywordsAndCredits/payability.js";
import type { GameState } from "../../src/index.js";
import {
  corpInstall,
  newGame,
  serverOf,
  startRun,
  toRunnerAction,
} from "../helpers/game.js";
import { putCard } from "../helpers/setup.js";

type Side = "corp" | "runner";

/** The card fields that hold a cost written as an instruction, and who pays. */
const COST_FIELDS: Record<string, Side | "owner"> = {
  playAdditionalCost: "owner",
  rezAdditionalCost: "corp",
  scoreAdditionalCost: "corp",
  additionalCostOnScoreAgendaInstalledThisTurn: "corp",
  stealAdditionalCost: "runner",
  stealAdditionalCostFromProtectingServer: "runner",
  trashAdditionalCost: "runner",
};

interface WrittenCost {
  card: string;
  field: string;
  payer: Side;
  cost: Effect;
}

function writtenCosts(): WrittenCost[] {
  const found: WrittenCost[] = [];
  for (const [card, def] of loadCardCatalog()) {
    const walk = (node: unknown): void => {
      if (node === null || typeof node !== "object") return;
      for (const [field, value] of Object.entries(node)) {
        const payer = COST_FIELDS[field];
        if (payer) {
          found.push({
            card,
            field,
            payer: payer === "owner" ? def.side : payer,
            cost: value as Effect,
          });
        }
        walk(value);
      }
      const action = node as { kind?: string; payer?: Side; cost?: Effect };
      if (action.kind === "unless") {
        found.push({
          card,
          field: "unless",
          payer: action.payer!,
          cost: action.cost!,
        });
      }
    };
    walk(def);
  }
  return found;
}

/** A run on a remote server, with both players holding enough of everything. */
function richBoard(): GameState {
  let s = newGame({
    hq: ["pad-campaign", "hedge-fund", "hedge-fund", "hedge-fund"],
    grip: Array<string>(8).fill("easy-mark"),
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  const remote = serverOf(s, "pad-campaign-1");
  s = toRunnerAction(s);
  for (const id of ["corroder", "clone-chip", "kati-jones", "daily-casts"]) {
    putCard(s, id, "runner:installed");
  }
  putCard(s, "ice-wall", "server:hq:ice").rezzed = true;
  putCard(s, "project-atlas", "corp:score");
  s = startRun(s, remote, "breach", null);
  s.corp.credits = 50;
  s.runner.credits = 50;
  s.corp.clicks = 5;
  s.runner.clicks = 5;
  s.runner.tags = 5;
  return s;
}

describe("the one payability check knows every cost in the card data (CR 1.16.1)", () => {
  const costs = writtenCosts();

  it("finds the costs of play, rez, steal, trash, score and 'unless'", () => {
    expect([...new Set(costs.map((c) => c.field))].sort()).toEqual(
      [...Object.keys(COST_FIELDS), "unless"].sort(),
    );
  });

  it("calls each of them payable when the payer has enough of everything", () => {
    const s = richBoard();
    const unknown = costs
      .filter(({ payer, cost }) => {
        const sourceId = "project-atlas-1";
        const paid = costAsPayment({ state: s, sourceId }, cost, payer);
        return !canPayAll(s, payer, [{ effect: paid, sourceId }]);
      })
      .map(
        ({ card, field, cost }) => `${card} ${field} ${JSON.stringify(cost)}`,
      );
    expect(unknown).toEqual([]);
  });
});
