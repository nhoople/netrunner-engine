/**
 * Cards whose text says to install them on an icebreaker (The Personal
 * Touch, Adjusted Matrix, Dedicated Processor) name the host as the install
 * destination, so they are hosted as they are installed (CR 8.5.16b). A host
 * the text rules out is not a destination: Dedicated Processor goes on a
 * non-AI icebreaker only (CR 1.13.6c).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import { installRunner } from "../../../src/actions/installRunner.js";
import { runnerInstallDestinations } from "../../../src/state/install/installRunner.js";
import { putCard, setZone } from "../../helpers/setup.js";
import {
  fresh,
  installRunner as putInstalled,
  runnerTurn,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function board(defId: string) {
  const s = runnerTurn(fresh(), 20);
  putInstalled(s, "corroder", "corroder");
  putInstalled(s, "crypsis", "crypsis");
  putCard(s, defId, "runner:grip", { id: "mod" });
  setZone(s, "runner:grip", ["mod"]);
  return s;
}

describe("installing a card onto an icebreaker (CR 8.5.16b, 1.13.6c)", () => {
  it("Dedicated Processor's only destinations are non-AI icebreakers", () => {
    const s = board("dedicated-processor");
    expect(runnerInstallDestinations(s, s.cards.mod!)).toEqual([
      { kind: "host_card", hostId: "corroder" },
    ]);
    expect(installRunner(s, "mod").ok).toBe(false);
    expect(
      installRunner(s, "mod", { kind: "host_card", hostId: "crypsis" }).ok,
    ).toBe(false);
  });

  it("Dedicated Processor installed on Corroder is hosted on it as it is installed", () => {
    const s = board("dedicated-processor");
    const r = installRunner(s, "mod", {
      kind: "host_card",
      hostId: "corroder",
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.cards.mod!.zone).toBe("runner:installed");
    expect(r.state.cards.mod!.hostId).toBe("corroder");
    expect(r.state.cards.corroder!.hostedCardIds).toContain("mod");
    expect(r.state.pendingChoice ?? null).toBeNull();
  });

  it("The Personal Touch may go on any icebreaker, AI included, and only on one", () => {
    const s = board("the-personal-touch");
    expect(
      runnerInstallDestinations(s, s.cards.mod!).map((d) =>
        d.kind === "host_card" ? d.hostId : d.kind,
      ),
    ).toEqual(["corroder", "crypsis"]);
    const r = installRunner(s, "mod", { kind: "host_card", hostId: "crypsis" });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.cards.mod!.hostId).toBe("crypsis");
  });
});
