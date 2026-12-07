/**
 * Blanked sources drop Aesop's Pawnshop, Personal Workshop, Environmental
 * Testing, Oberth Protocol, Anson Rose, and The Archivist (CR 9.12.1d).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  instantiateCard,
} from "../../src/index.js";
import {
  onAgendaScored,
  onCardAdvanced,
  onCorpCardInstalledInRemote,
  onIceRezzed,
} from "../../src/state/cardFlags/cardDeclarations.js";
import { abilitiesSuppressed } from "../../src/state/continuous/abilities.js";
import { suppressAbilities } from "../../src/state/continuous/lingeringEffects.js";
import { autoWalk } from "../../src/timing/machine.js";
import { hostCard, putCard } from "../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.6");
});

describe("blanked Aesop / Oberth / Anson (CR 9.12.1d)", () => {
  it("drops Personal Workshop power tick while blanked", () => {
    const ticked = (blank: boolean): number => {
      const s = createInitialState();
      putCard(s, "personal-workshop", "runner:installed", { id: "pw-1" });
      const guest = hostCard(s, "ice-carver", "pw-1", { id: "ic-1" });
      guest.powerCounters = 2;
      if (blank) suppressAbilities(s, "pw-1");
      expect(abilitiesSuppressed(s, "pw-1")).toBe(blank);
      // "When your turn begins" is a conditional ability (CR 9.3.7c).
      s.activeSide = "runner";
      s.timingKey = "runner.turnBegins";
      autoWalk(s);
      return s.cards["ic-1"]!.powerCounters ?? 0;
    };
    expect(ticked(false)).toBe(1);
    expect(ticked(true)).toBe(2);
  });

  it("drops Oberth extra advancement while blanked", () => {
    let s = createInitialState();
    s = structuredClone(s);
    const ice = instantiateCard("ice-wall", "ice-1", "server:hq:ice");
    ice.advancementCounters = 1;
    ice.rezzed = true;
    const oberth = instantiateCard("oberth-protocol", "ob-1", "server:hq:root");
    oberth.rezzed = true;
    s.cards["ice-1"] = ice;
    s.cards["ob-1"] = oberth;
    s.servers.hq.ice = ["ice-1"];
    s.servers.hq.root = ["ob-1"];

    onCardAdvanced(s, "ice-1");
    expect(ice.advancementCounters).toBeGreaterThan(1);

    ice.advancementCounters = 1;
    s.turn.oberthFiredThisTurn = false;
    suppressAbilities(s, oberth.id);
    onCardAdvanced(s, "ice-1");
    expect(ice.advancementCounters).toBe(1);
  });

  it("drops Anson Rose move-advancement offer while blanked", () => {
    let s = createInitialState();
    s = structuredClone(s);
    const anson = instantiateCard("anson-rose", "ar-1", "server:hq:root");
    anson.rezzed = true;
    anson.advancementCounters = 2;
    const ice = instantiateCard("ice-wall", "ice-1", "server:hq:ice");
    ice.rezzed = true;
    s.cards["ar-1"] = anson;
    s.cards["ice-1"] = ice;
    s.servers.hq.root = ["ar-1"];
    s.servers.hq.ice = ["ice-1"];

    onIceRezzed(s, "ice-1");
    expect(s.pendingChoice?.sourceId).toBe("ar-1");

    s.pendingChoice = null;
    suppressAbilities(s, anson.id);
    onIceRezzed(s, "ice-1");
    expect(s.pendingChoice).toBeNull();
  });

  it("drops Estelle Moon power while blanked", () => {
    let s = createInitialState();
    s = structuredClone(s);
    s.servers["remote-1"] = {
      id: "remote-1",
      kind: "remote",
      root: [],
      ice: [],
    } as (typeof s.servers)["hq"];
    s.nextRemoteNumber = Math.max(s.nextRemoteNumber, 2);
    const et = instantiateCard("estelle-moon", "et-1", "server:remote-1:root");
    et.rezzed = true;
    s.cards["et-1"] = et;
    s.servers["remote-1"].root = ["et-1"];

    onCorpCardInstalledInRemote(s);
    expect(et.powerCounters ?? 0).toBeGreaterThan(0);

    et.powerCounters = 0;
    suppressAbilities(s, et.id);
    onCorpCardInstalledInRemote(s);
    expect(et.powerCounters ?? 0).toBe(0);
  });

  it("drops The Archivist trace while blanked", () => {
    let s = createInitialState();
    s = structuredClone(s);
    const arch = instantiateCard("the-archivist", "ta-1", "runner:installed");
    s.cards["ta-1"] = arch;
    s.runner.installed = ["ta-1"];
    const agenda = instantiateCard(
      "priority-requisition",
      "pr-1",
      "corp:score",
    );
    agenda.subtypes = ["initiative"];
    s.cards["pr-1"] = agenda;
    s.corp.scoreArea = ["pr-1"];

    onAgendaScored(s, agenda);
    expect(s.trace?.sourceId).toBe("ta-1");

    s.trace = null;
    suppressAbilities(s, arch.id);
    onAgendaScored(s, agenda);
    expect(s.trace).toBeNull();
  });
});
