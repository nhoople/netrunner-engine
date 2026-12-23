/**
 * Each test here fails if one part of how `getPublicView` names an option
 * that names a hidden installed card is dropped or inverted
 * (FX-hidden-sweep-2's field sweep of `src/api/library.ts`).
 *
 * Which installed card a choice offers is open: a facedown Runner card is
 * named by its place in the rig (CR 8.1.4b) and an unrezzed ice by the
 * server it protects and its position (CR 4.6.9a). The face is hidden
 * (CR 8.1.4a, 10.2.2a), and a seat learns nothing hidden from a choice
 * (CR 10.2.2b). A choice hidden from the opponent, or one whose option
 * also names a card in a hidden zone, shows no place (CR 1.21.2, 10.2.2a).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState, Viewer } from "../../../src/index.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import { openPendingChoose } from "../../../src/state/triggers/pendingChoice.js";
import { openCardName } from "../../../src/state/visibility/seatVisibility.js";
import { newGame } from "../../helpers/game.js";
import { hostCard, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const RIG1 = "facedown card 1 in the rig";
const RIG2 = "facedown card 2 in the rig";

const trash = (cardId: string) =>
  ({ op: "do", action: { kind: "trash_installed", cardId } }) as Effect;

/** Two facedown Runner cards (Gordian Blade, then Corroder), a card in HQ and one in R&D. */
function board(): GameState {
  const s = newGame({});
  putCard(s, "gordian-blade", "runner:installed", { id: "rd1" }).faceup = false;
  putCard(s, "corroder", "runner:installed", { id: "rd2" }).faceup = false;
  putCard(s, "hedge-fund", "corp:hq", { id: "hq1" });
  putCard(s, "ice-wall", "corp:rd", { id: "rdtop" });
  putCard(s, "hunter-seeker", "corp:play-area", { id: "src" });
  return s;
}

type Choice = Parameters<typeof openPendingChoose>[1];
type Option = Choice["options"][number];

function corpChoice(
  s: GameState,
  options: Option[],
  extra: Partial<Choice> = {},
) {
  openPendingChoose(s, { sourceId: "src", chooser: "corp", options, ...extra });
}

function options(s: GameState, viewer: Viewer) {
  return getPublicView(s, viewer).pendingChoice!.options.map((o) => ({
    id: o.id,
    label: o.label,
  }));
}

describe("the chooser's own label names a facedown card by its place (CR 8.1.4a, 8.1.4b)", () => {
  it("an option that names a card hosted facedown, not installed, does not show the chooser its title (CR 4.6.3, 10.2.2b)", () => {
    // The Corp may not look at a card the Runner hosts facedown on
    // Bookmark, so a label that holds its title is rebuilt from its host.
    const s = board();
    putCard(s, "bookmark", "runner:installed", { id: "bm" });
    hostCard(s, "sure-gamble", "bm", { id: "bm-h1", faceup: false });
    corpChoice(s, [
      { id: "pick", label: "Trash Sure Gamble", effect: trash("bm-h1") },
    ]);
    const [option] = options(s, "corp");
    expect(option!.label).not.toContain("Sure Gamble");
    expect(option!.label).toBe(`Choose ${openCardName(s, "bm-h1", "corp")}`);
  });
  it("an option whose effect alone names the facedown card, not its id, is still relabelled", () => {
    const s = board();
    corpChoice(s, [
      { id: "pick", label: "Trash Gordian Blade", effect: trash("rd1") },
    ]);
    expect(options(s, "corp")).toEqual([
      { id: "pick", label: `Choose ${RIG1}` },
    ]);
  });

  it("an option whose id alone names the facedown card, not its effect, is still relabelled", () => {
    const s = board();
    corpChoice(s, [
      {
        id: "trash:rd1",
        label: "Trash Gordian Blade",
        effect: {
          op: "do",
          action: { kind: "gain_credits", side: "corp", amount: 0 },
        } as Effect,
      },
    ]);
    // The view redacts the card id inside the option id.
    expect(options(s, "corp").map((o) => o.label)).toEqual([`Choose ${RIG1}`]);
  });

  it("a label that names one facedown card by its place and the other by its title is rebuilt whole", () => {
    const s = board();
    corpChoice(s, [
      {
        id: "pick",
        label: `Trash ${openCardName(s, "rd1", "corp")} and Corroder`,
        effect: { op: "seq", effects: [trash("rd1"), trash("rd2")] } as Effect,
      },
    ]);
    expect(options(s, "corp")).toEqual([
      { id: "pick", label: `Choose ${RIG1} and ${RIG2}` },
    ]);
  });
});

describe("the other seats read an option by place only when the place is all it hides (CR 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("a spectator reads the place under a fresh id, never the option's id that holds the card's id", () => {
    const s = board();
    corpChoice(s, [
      {
        id: "trash:rd1",
        label: `Trash ${openCardName(s, "rd1", "corp")}`,
        openLabel: "Trash a card",
        effect: trash("rd1"),
      },
    ]);
    expect(options(s, "spectator")).toEqual([
      { id: "hidden:0", label: `Choose ${RIG1}` },
    ]);
  });

  it("an open label that already names the place is shown as it is", () => {
    const s = board();
    corpChoice(s, [
      {
        id: "trash:rd1",
        label: `Trash ${openCardName(s, "rd1", "corp")}`,
        openLabel: `Trash ${openCardName(s, "rd1", "corp")} now`,
        effect: trash("rd1"),
      },
    ]);
    // The id is kept, its card id redacted as for any open option.
    expect(options(s, "spectator").map((o) => o.label)).toEqual([
      `Trash ${RIG1} now`,
    ]);
  });

  it("the Runner reads an unrezzed ice by the place the Runner sees, not by its title", () => {
    const s = board();
    putCard(s, "ice-wall", "server:hq:ice", { id: "ice1" }).rezzed = false;
    corpChoice(s, [
      { id: "trash:ice1", label: "Trash Ice Wall", effect: trash("ice1") },
    ]);
    const place =
      "the unrezzed ice protecting HQ, position 1 from the outermost";
    for (const viewer of ["runner", "spectator"] as const) {
      expect(options(s, viewer)).toEqual([
        { id: "hidden:0", label: `Choose ${place}` },
      ]);
    }
  });

  it("a choice hidden from the opponent shows no place", () => {
    const s = board();
    corpChoice(
      s,
      [
        {
          id: "trash:rd1",
          label: `Trash ${openCardName(s, "rd1", "corp")}`,
          effect: trash("rd1"),
        },
      ],
      { hiddenFromOpponent: true } as Partial<Choice>,
    );
    expect(options(s, "spectator")).toEqual([
      { id: "hidden:0", label: "Hidden" },
    ]);
  });

  it("a choice made while looking at hidden cards shows no place", () => {
    const s = board();
    corpChoice(
      s,
      [
        {
          id: "trash:rd1",
          label: `Trash ${openCardName(s, "rd1", "corp")}`,
          effect: trash("rd1"),
        },
      ],
      { look: true } as Partial<Choice>,
    );
    expect(options(s, "spectator")).toEqual([
      { id: "hidden:0", label: "Hidden" },
    ]);
  });

  it("an option whose effect also names a card in HQ shows no place", () => {
    const s = board();
    corpChoice(s, [
      {
        id: "pick",
        label: `Trash ${openCardName(s, "rd1", "corp")}`,
        effect: { op: "seq", effects: [trash("rd1"), trash("hq1")] } as Effect,
      },
    ]);
    expect(options(s, "spectator")).toEqual([
      { id: "hidden:0", label: "Hidden" },
    ]);
  });

  it("an option whose id names a card in HQ shows no place", () => {
    const s = board();
    corpChoice(s, [
      {
        id: "x:hq1",
        label: `Trash ${openCardName(s, "rd1", "corp")}`,
        effect: trash("rd1"),
      },
    ]);
    expect(options(s, "spectator")).toEqual([
      { id: "hidden:0", label: "Hidden" },
    ]);
  });

  it("an option whose effect also names a card in R&D shows no place", () => {
    const s = board();
    corpChoice(s, [
      {
        id: "pick",
        label: `Trash ${openCardName(s, "rd1", "corp")}`,
        effect: {
          op: "seq",
          effects: [trash("rd1"), trash("rdtop")],
        } as Effect,
      },
    ]);
    expect(options(s, "spectator")).toEqual([
      { id: "hidden:0", label: "Hidden" },
    ]);
  });

  it("an option whose id names a card in R&D shows no place", () => {
    const s = board();
    corpChoice(s, [
      {
        id: "x:rdtop",
        label: `Trash ${openCardName(s, "rd1", "corp")}`,
        effect: trash("rd1"),
      },
    ]);
    expect(options(s, "spectator")).toEqual([
      { id: "hidden:0", label: "Hidden" },
    ]);
  });
  it("an option that names a card hosted facedown, not installed, shows no place (CR 1.13.7d)", () => {
    // Bookmark's hosted cards are an unordered group its controller may
    // rearrange (CR 1.13.7d), so a place name would only tell the other
    // seat which of them the choice offers.
    const s = board();
    putCard(s, "bookmark", "runner:installed", { id: "bm" });
    hostCard(s, "sure-gamble", "bm", { id: "bm-h1", faceup: false });
    corpChoice(s, [
      { id: "pick", label: "Trash a hosted card", effect: trash("bm-h1") },
    ]);
    expect(options(s, "spectator")).toEqual([
      { id: "hidden:0", label: "Hidden" },
    ]);
  });
});
