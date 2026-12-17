/**
 * Read-Write Share: on install, the Runner may host a grip card facedown to
 * draw 1, and what each seat sees of it, written from the CR and the
 * printed text alone.
 *
 * - Read-Write Share (program, install 0): "When you install this program
 *   and when your turn begins, you may host 1 card from your grip facedown
 *   on this program to draw 1 card."
 * - CR 1.13.2a: a card hosted without reference to installing it is not
 *   installed. CR 1.13.7b: hosted faceup "unless otherwise specified": the
 *   card says facedown. CR 1.13.7d: such cards are kept in a group by host.
 * - CR 1.21.2a: a player may look at facedown cards they control.
 * - CR 10.2.2a: the cards in the grip are hidden from the Corp.
 */
import { describe, expect, it } from "vitest";
import { queryLegality } from "../../../src/index.js";
import type { GameState, PublicHostedCardView } from "../../../src/index.js";
import { act, endTurn, newGame, runnerInstall } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

const RWS = "read-write-share-1";
const GAMBLE = "sure-gamble-1";
const MARK = "easy-mark-1";

/** The seats `queryLegality` lets answer the open choice. */
function choosers(s: GameState): string[] {
  return [
    ...new Set(
      queryLegality(s)
        .legal.filter((e) => e.action.type === "choose_option")
        .map((e) => e.actor),
    ),
  ];
}

/**
 * The cards a seat's view lists as hosted on `hostId`: the `hostedCards` of
 * the row whose id is `hostId`, wherever in the view it is, or undefined
 * when the view has no such row.
 */
function hostedInView(
  s: GameState,
  viewer: "corp" | "runner",
  hostId: string,
): PublicHostedCardView[] | undefined {
  let found: PublicHostedCardView[] | undefined;
  const walk = (x: unknown): void => {
    if (found || x === null || typeof x !== "object") return;
    const row = x as { id?: unknown; hostedCards?: unknown };
    if (row.id === hostId && Array.isArray(row.hostedCards)) {
      found = row.hostedCards as PublicHostedCardView[];
      return;
    }
    for (const v of Object.values(x)) walk(v);
  };
  walk(engineIdView(s, viewer));
  return found;
}

/**
 * The Runner's turn 1: grip Read-Write Share, Sure Gamble and Easy Mark,
 * three known cards on top of the stack; Read-Write Share installed.
 */
function installed(): { before: GameState; s: GameState } {
  let s = newGame({
    grip: ["read-write-share", "sure-gamble", "easy-mark"],
    stack: ["diesel", "dirty-laundry", "armitage-codebusting"],
  });
  // The grip holds exactly these three cards (CR 1.6.5).
  setZone(s, "runner:grip", [RWS, GAMBLE, MARK]);
  s = endTurn(s);
  const before = s;
  s = runnerInstall(s, RWS);
  return { before, s };
}

const cardOption = (title: string) => (o: { label: string }) =>
  o.label.includes(title);

describe("Read-Write Share offers to host a grip card facedown to draw 1 (card text; CR 1.13.2a, 1.13.7b, 10.2.2a)", () => {
  it("the Runner, not the Corp, is asked; one option names each grip card, and a decline is offered", () => {
    const { s } = installed();
    expect(s.pendingChoice?.sourceId).toBe(RWS);
    expect(choosers(s)).toEqual(["runner"]);
    const options = s.pendingChoice!.options;
    expect(options).toHaveLength(3);
    const gamble = options.filter(cardOption("Sure Gamble"));
    const mark = options.filter(cardOption("Easy Mark"));
    expect(gamble).toHaveLength(1);
    expect(mark).toHaveLength(1);
    for (const o of [...gamble, ...mark]) {
      expect(o.label).toMatch(/facedown/i);
      expect(o.label).toMatch(/draw 1/i);
    }
    const decline = options.filter(
      (o) => !o.label.includes("Sure Gamble") && !o.label.includes("Easy Mark"),
    );
    expect(decline).toHaveLength(1);
    expect(decline[0]!.label).toMatch(/decline/i);
  });

  it("the Corp's view of the choice names neither grip card (CR 10.2.2a)", () => {
    const { s } = installed();
    const corpChoice = JSON.stringify(engineIdView(s, "corp").pendingChoice);
    for (const hidden of ["Sure Gamble", "Easy Mark", GAMBLE, MARK]) {
      expect(corpChoice).not.toContain(hidden);
    }
  });

  it("the card picked (the option not listed first) is hosted facedown and not installed; the other stays; the top card is drawn", () => {
    const { before, s: offered } = installed();
    const options = offered.pendingChoice!.options;
    // The card option that is not listed first.
    const picked = options.find(
      (o, i) =>
        i > 0 &&
        (o.label.includes("Sure Gamble") || o.label.includes("Easy Mark")),
    )!;
    const hostedId = picked.label.includes("Easy Mark") ? MARK : GAMBLE;
    const keptId = hostedId === MARK ? GAMBLE : MARK;
    const top = before.runner.deck[0]!;
    const s = act(offered, { type: "choose_option", optionId: picked.id });
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[hostedId]!.zone).toBe(`hosted:${RWS}`);
    expect(s.cards[hostedId]!.faceup).toBe(false);
    expect(s.runner.installed).not.toContain(hostedId);
    expect(s.runner.hand).toEqual(expect.arrayContaining([keptId, top]));
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.deck).toHaveLength(before.runner.deck.length - 1);
    expect(s.runner.deck).not.toContain(top);
  });

  it("the Corp's view does not show the facedown card's title (CR 10.2.2a)", () => {
    const { s: offered } = installed();
    const mark = offered.pendingChoice!.options.find(cardOption("Easy Mark"))!;
    const s = act(offered, { type: "choose_option", optionId: mark.id });
    expect(JSON.stringify(engineIdView(s, "corp"))).not.toContain("Easy Mark");
  });

  it.skip("the Corp's view lists 1 facedown card hosted on Read-Write Share, without its title (CR 1.21.1, 1.13.7d; filed, area 13)", () => {
    const { s: offered } = installed();
    const mark = offered.pendingChoice!.options.find(cardOption("Easy Mark"))!;
    const s = act(offered, { type: "choose_option", optionId: mark.id });
    const hosted = hostedInView(s, "corp", RWS);
    expect(hosted?.map((c) => [c.title, c.faceup])).toEqual([[null, false]]);
  });

  it.skip("the Runner's view names Easy Mark as the card hosted on Read-Write Share (CR 1.21.2a; filed, area 13)", () => {
    const { s: offered } = installed();
    const mark = offered.pendingChoice!.options.find(cardOption("Easy Mark"))!;
    const s = act(offered, { type: "choose_option", optionId: mark.id });
    const hosted = hostedInView(s, "runner", RWS);
    expect(hosted?.map((c) => [c.title, c.faceup])).toEqual([
      ["Easy Mark", false],
    ]);
  });

  it("control: declining hosts nothing; the grip is still Sure Gamble and Easy Mark and the stack is unchanged", () => {
    const { before, s: offered } = installed();
    const decline = offered.pendingChoice!.options.find(
      (o) => !o.label.includes("Sure Gamble") && !o.label.includes("Easy Mark"),
    )!;
    const s = act(offered, { type: "choose_option", optionId: decline.id });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toContain(RWS);
    expect([...s.runner.hand].sort()).toEqual([MARK, GAMBLE].sort());
    expect(s.runner.deck).toEqual(before.runner.deck);
    expect(s.cards[GAMBLE]!.zone).toBe("runner:grip");
    expect(s.cards[MARK]!.zone).toBe("runner:grip");
  });
});
