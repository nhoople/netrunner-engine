/**
 * TL-rulings, batch G4 (CR 1.21, 4.3, 4.4.6, 10.2): a revealed card stops
 * being visible once it moves to a hidden zone, and a card trashed while
 * visible goes to Archives faceup.
 *
 * CR 1.21.6: "If a card is revealed, it remains visible to all players until
 * the entire ability is finished resolving or the card moves to a different
 * location, whichever comes first."
 * CR 4.3.2: the cards in the grip and in HQ are hidden from the opponent.
 * CR 4.1.2a: a card that moves from one hidden location to another, when
 * an ability requires it to have a certain attribute, is revealed.
 * CR 10.2.2a: cards in HQ or R&D, and in the Runner's grip, are hidden
 * information.
 * CR 4.4.6b: a card that was visible to both players when trashed goes to
 * Archives faceup.
 *
 * Each check reads `engineIdView` (the seat's `getPublicView` with the refs
 * it may hold mapped back to engine ids): a seat that may not see a card in
 * HQ, the grip or R&D holds no ref to it, so its engine id is absent. The
 * state is checked as well (the card's zone), and each test has a control
 * that shows the seat that may see the card does hold it.
 *
 * G4-3 and G4-5 disagree with two passing tests in
 * `cut-b5-visibility.test.ts`, which this file does not edit: "the top of
 * the stack revealed into the grip is shown to the Corp only while the
 * ability resolves" keeps the card shown in the grip until Hostage's
 * ability ends, and "the operation the Corp searches out of R&D is
 * revealed, then goes on top of R&D facedown" keeps it shown in R&D. CR
 * 1.21.6 ends the reveal when the card moves, whichever comes first.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive, must, optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

const CORP_ID = "nbn-making-news";

/** Whether `viewer`'s view holds a ref that stands for engine card `id`. */
function holds(s: GameState, viewer: Viewer, id: string): boolean {
  return JSON.stringify(engineIdView(s, viewer)).includes(`"${id}"`);
}

/** Choose the option whose id is `id`. */
const choose = (s: GameState, id: string): GameState => {
  expect(optionIds(s), `option ${id}`).toContain(id);
  return must(s, { type: "choose_option", optionId: id });
};

/** The legal action that matches, if any. */
const legal = (s: GameState, match: (a: Action) => boolean) =>
  legalActions(s).find(match);

// ---------------------------------------------------------------------------
// G4-3: Hostage's connection, revealed, then in the grip.
// ---------------------------------------------------------------------------

/**
 * Hostage: "Search your stack for a connection, reveal it, and add it to
 * your grip. You may install that connection (paying its install cost).
 * Shuffle your stack."
 */
describe("G4-3: the connection Hostage reveals is hidden from the Corp once it is in the grip (CR 1.21.6, 4.3.2)", () => {
  /** Hostage played, Kati Jones revealed and added to the grip, the "may install" choice open. */
  function atInstallChoice(): GameState {
    let s = newGame({
      grip: ["hostage"],
      stack: ["sure-gamble", "kati-jones", "diesel"],
      corpIdentity: CORP_ID,
    });
    s = toRunnerAction(s);
    s = act(s, { type: "play_event", cardId: "hostage-1" });
    s = choose(s, "choose-card:kati-jones-1");
    if (optionIds(s).includes("choose-cards-done")) {
      s = choose(s, "choose-cards-done");
    }
    expect(optionIds(s)).toContain("install:kati-jones-1");
    return s;
  }

  it("control: while the install choice is open, Kati Jones is in the grip, the Runner holds it, and the reveal was shown to the Corp (Hostage's printed text, CR 1.21.3)", () => {
    const s = atInstallChoice();
    expect(s.cards["kati-jones-1"]?.zone).toBe("runner:grip");
    expect(holds(s, "runner", "kati-jones-1")).toBe(true);
    expect(
      getPublicView(s, "corp").reveals.some((r) =>
        r.cards.some((c) => c.title === "Kati Jones"),
      ),
    ).toBe(true);
  });

  // Disagrees with the passing cut-b5 test "the top of the stack revealed
  // into the grip is shown to the Corp only while the ability resolves",
  // which keeps the card shown until Hostage's ability ends; CR 1.21.6 ends
  // the reveal when the card moves to the grip.
  it("while the install choice is open, Kati Jones is in the grip, so neither the Corp nor a spectator holds it (CR 1.21.6, 4.3.2)", () => {
    const s = atInstallChoice();
    expect(s.cards["kati-jones-1"]?.zone).toBe("runner:grip");
    for (const viewer of ["corp", "spectator"] as const) {
      expect(holds(s, viewer, "kati-jones-1"), viewer).toBe(false);
      expect(
        getPublicView(s, viewer).opponent.revealedHand,
        viewer,
      ).toBeUndefined();
    }
  });

  it("the Runner declines to install: Kati Jones stays in the grip, held by the Runner and by neither the Corp nor a spectator (CR 1.21.6, 4.3.2)", () => {
    const s = drive(
      choose(atInstallChoice(), "decline-install"),
      (x) => !x.pendingChoice && x.timingKey === "runner.takeAction",
    );
    expect(s.cards["kati-jones-1"]?.zone).toBe("runner:grip");
    expect(holds(s, "runner", "kati-jones-1")).toBe(true);
    for (const viewer of ["corp", "spectator"] as const) {
      expect(holds(s, viewer, "kati-jones-1"), viewer).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// G4-4: Gatekeeper shuffles 2 revealed agendas into R&D.
// ---------------------------------------------------------------------------

/**
 * Gatekeeper's first subroutine: "Draw up to 3 cards. Reveal up to 3
 * agendas in HQ and/or Archives, then shuffle those agendas into R&D." Its
 * second, "End the run.", is still to resolve when they reach R&D.
 */
describe("G4-4: the agendas Gatekeeper reveals and shuffles into R&D are hidden once in R&D (CR 1.21.6, 10.2.2a)", () => {
  /**
   * Gatekeeper protects HQ with Hostile Takeover and Project Atlas in HQ
   * (`hidden-1`, `hidden-2`); the Runner runs HQ, the Corp rezzes
   * Gatekeeper, nothing is broken, and the first subroutine shuffles both
   * agendas into R&D. Returns the first stop after that.
   */
  function afterShuffle(): GameState {
    let s = newGame({
      hq: ["gatekeeper"],
      rd: ["ice-wall", "enigma", "tollbooth", "hedge-fund", "restructure"],
      corpIdentity: CORP_ID,
    });
    putCard(s, "hostile-takeover", "corp:hq", { id: "hidden-1" });
    putCard(s, "project-atlas", "corp:hq", { id: "hidden-2" });
    s = corpInstall(s, "gatekeeper-1", { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    expect(s.corp.hand).toEqual(
      expect.arrayContaining(["hidden-1", "hidden-2"]),
    );
    s = act(s, { type: "basic_run", serverId: "hq" });
    const rezGatekeeper = (x: GameState) =>
      legal(x, (a) => a.type === "rez_ice" && a.cardId === "gatekeeper-1");
    s = drive(s, (x) => rezGatekeeper(x) !== undefined);
    s = must(s, rezGatekeeper(s)!);
    s = drive(s, () => false);
    s = choose(s, "draw-up-to:0");
    s = choose(s, "shuffle-agenda:hidden-1");
    if (optionIds(s).includes("shuffle-agenda:hidden-2")) {
      s = choose(s, "shuffle-agenda:hidden-2");
    }
    if (optionIds(s).includes("done-agendas")) s = choose(s, "done-agendas");
    return s;
  }

  it("control: both agendas are in R&D after the first subroutine, and both were revealed (Gatekeeper's printed text, CR 1.21.3)", () => {
    const s = afterShuffle();
    expect(s.cards["hidden-1"]?.zone).toBe("corp:rd");
    expect(s.cards["hidden-2"]?.zone).toBe("corp:rd");
    const titles = getPublicView(s, "runner").reveals.flatMap((r) =>
      r.cards.map((c) => c.title),
    );
    expect(titles).toEqual(
      expect.arrayContaining(["Hostile Takeover", "Project Atlas"]),
    );
  });

  it("once in R&D, no seat's view holds either agenda, so none can tell which R&D cards they are or where (CR 1.21.6, 10.2.2a)", () => {
    const s = afterShuffle();
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      for (const id of ["hidden-1", "hidden-2"]) {
        expect(holds(s, viewer, id), `${viewer}: ${id}`).toBe(false);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// G4-5: Equivocation's forced draw; Clone Suffrage Movement's operation.
// ---------------------------------------------------------------------------

/**
 * Equivocation: "Whenever you make a successful run on R&D, you may reveal
 * the top card of R&D. If you do, you may force the Corp to draw that card."
 * Clone Suffrage Movement: "When your turn begins, you may add 1 operation
 * from Archives to HQ if there is no ice protecting this server."
 */
describe("G4-5: a card revealed, then moved into HQ, is hidden from the Runner once in HQ (CR 1.21.6, 4.3.2, 4.1.2a)", () => {
  /**
   * Equivocation installed, Hedge Fund on top of R&D; the Runner runs R&D,
   * reveals it and forces the draw. Returns the breach that follows.
   */
  function equivocationBreach(): GameState {
    let s = newGame({
      grip: ["equivocation"],
      rd: ["enigma", "hedge-fund", "tollbooth", "ice-wall"],
      corpIdentity: CORP_ID,
    });
    s = toRunnerAction(endTurn(s));
    expect(s.corp.deck[0]).toBe("hedge-fund-1");
    s = runnerInstall(s, "equivocation-1");
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = drive(s, () => false);
    s = choose(s, "reveal");
    s = choose(s, "force-draw");
    expect(s.run, "the breach is still open").toBeTruthy();
    return s;
  }

  it("control (Equivocation): during the breach Hedge Fund is in HQ, the Corp holds it, and the reveal was shown to the Runner (Equivocation's printed text, CR 1.21.3)", () => {
    const s = equivocationBreach();
    expect(s.cards["hedge-fund-1"]?.zone).toBe("corp:hq");
    expect(holds(s, "corp", "hedge-fund-1")).toBe(true);
    expect(
      getPublicView(s, "runner").reveals.some((r) =>
        r.cards.some((c) => c.title === "Hedge Fund"),
      ),
    ).toBe(true);
  });

  it("Equivocation: during the breach the drawn Hedge Fund is a hidden HQ card, held by neither the Runner nor a spectator (CR 1.21.6, 4.3.2)", () => {
    const s = equivocationBreach();
    for (const viewer of ["runner", "spectator"] as const) {
      expect(holds(s, viewer, "hedge-fund-1"), viewer).toBe(false);
    }
  });

  /**
   * Clone Suffrage Movement rezzed alone in a remote, Hedge Fund
   * (`hidden-1`) discarded facedown at the end of turn 1; as turn 2 begins
   * the Corp adds it to HQ. Returns the Corp's first action of turn 2.
   */
  function csmTurn2(): GameState {
    // HQ is dealt over hand size (5 for this identity) with Ice Wall and then
    // Hedge Fund (`hidden-1`) added last, so the end-of-turn discard puts
    // both facedown in Archives, Hedge Fund the only operation there.
    const kept = [
      "clone-suffrage-movement",
      "pad-campaign",
      "adonis-campaign",
      "enigma",
      "tollbooth",
      "ice-wall",
    ];
    let s = newGame({ hq: kept, corpIdentity: CORP_ID });
    putCard(s, "hedge-fund", "corp:hq", { id: "hidden-1" });
    setZone(s, "corp:hq", [
      ...s.corp.hand.filter((id) => !["ice-wall-1", "hidden-1"].includes(id)),
      "ice-wall-1",
      "hidden-1",
    ]);
    s = corpInstall(s, "clone-suffrage-movement-1", "new");
    s = rez(s, "clone-suffrage-movement-1");
    s = toRunnerAction(endTurn(s));
    expect(s.cards["hidden-1"]?.zone).toBe("corp:archives");
    expect(s.cards["hidden-1"]?.faceup).toBeFalsy();
    // The Runner clicks for credits; then, as the Corp's turn begins, the
    // Corp resolves Clone Suffrage Movement and adds Hedge Fund.
    for (let i = 0; i < 4; i++) s = act(s, { type: "basic_gain_credit" });
    for (let i = 0; i < 10 && s.timingKey !== "corp.takeAction"; i++) {
      s = drive(s, (x) => x.timingKey === "corp.takeAction");
      if (!s.pendingChoice) break;
      const ids = optionIds(s);
      const labels = s.pendingChoice.options.map((o) => o.label);
      const next = ids.every((id) => id.startsWith("trigger:"))
        ? ids[labels.indexOf("Clone Suffrage Movement")]!
        : ids.includes("accept")
          ? "accept"
          : (ids.find((id) => id.includes("hidden-1")) ??
            ids.find((id) => id === "continue")!);
      s = choose(s, next);
    }
    return s;
  }

  it("control (Clone Suffrage Movement): at the Corp's first action of turn 2 Hedge Fund is in HQ and the Corp holds it (Clone Suffrage Movement's printed text)", () => {
    const s = csmTurn2();
    expect(s.cards["hidden-1"]?.zone).toBe("corp:hq");
    expect(holds(s, "corp", "hidden-1")).toBe(true);
  });

  it("Clone Suffrage Movement: once in HQ, the operation added from Archives is held by neither the Runner nor a spectator (CR 1.21.6, 4.1.2a, 4.3.2)", () => {
    const s = csmTurn2();
    for (const viewer of ["runner", "spectator"] as const) {
      expect(holds(s, viewer, "hidden-1"), viewer).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// G4-6: Drive By trashes an unrezzed PAD Campaign.
// ---------------------------------------------------------------------------

/**
 * Drive By: "Expose 1 card installed in the root of a remote server. If you
 * do and that card is an asset or upgrade, trash it." Exposed, the card is
 * visible to both players when it is trashed.
 */
describe("G4-6: the unrezzed PAD Campaign Drive By exposes and trashes goes to Archives faceup (CR 4.4.6b, 1.21.4)", () => {
  function afterDriveBy(): GameState {
    let s = newGame({
      hq: ["pad-campaign"],
      grip: ["drive-by"],
      corpIdentity: CORP_ID,
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = toRunnerAction(endTurn(s));
    expect(s.cards["pad-campaign-1"]?.rezzed).toBeFalsy();
    s = act(s, { type: "play_event", cardId: "drive-by-1" });
    s = choose(s, "driveby:pad-campaign-1");
    s = drive(s, (x) => x.pendingChoice?.chooser === "corp");
    if (optionIds(s).includes("decline-rez")) s = choose(s, "decline-rez");
    return drive(s, (x) => !x.pendingChoice && !x.run);
  }

  it("PAD Campaign is faceup in Archives and the Runner and a spectator see it there by title (CR 4.4.6b, 1.21.4)", () => {
    const s = afterDriveBy();
    expect(s.cards["pad-campaign-1"]?.zone).toBe("corp:archives");
    expect(s.cards["pad-campaign-1"]?.faceup).toBe(true);
    for (const viewer of ["runner", "spectator"] as const) {
      const view = engineIdView(s, viewer);
      expect(holds(s, viewer, "pad-campaign-1"), viewer).toBe(true);
      expect(JSON.stringify(view), viewer).toContain("PAD Campaign");
    }
  });
});
