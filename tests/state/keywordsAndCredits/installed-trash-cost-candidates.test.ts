/**
 * Which installed cards an additional cost may trash: only cards of the type,
 * and the subtype, that the cost names (CR 1.16.10).
 *
 * Set directly: the cards in the Runner's rig, which no rule limits here.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import { installedTrashCostCandidates } from "../../../src/state/keywordsAndCredits/costs.js";
import { newGame } from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("the cards an additional cost may trash (CR 1.16.10)", () => {
  const rig = () => {
    const s = newGame();
    putCard(s, "kati-jones", "runner:installed", { id: "kati" });
    putCard(s, "daily-casts", "runner:installed", { id: "casts" });
    putCard(s, "desperado", "runner:installed", { id: "console" });
    // An unusual piece of hardware: it has the Connection subtype here.
    s.cards["console"]!.subtypes = ["connection"];
    s.cards["casts"]!.subtypes = undefined;
    return s;
  };

  it("a cost of trashing a connection resource takes neither hardware nor a resource without the subtype", () => {
    expect(
      installedTrashCostCandidates(rig(), {
        kind: "trash_own_resource_with_subtype",
        subtype: "connection",
      }),
    ).toEqual(["kati"]);
  });

  it("a cost of trashing hardware takes no resource", () => {
    expect(
      installedTrashCostCandidates(rig(), {
        kind: "trash_hardware_additional_cost",
      }),
    ).toEqual(["console"]);
  });

  it("a cost that trashes no installed card has no such cards", () => {
    expect(
      installedTrashCostCandidates(rig(), {
        kind: "gain_credits",
        side: "runner",
        amount: 1,
      }),
    ).toBeNull();
  });
});
