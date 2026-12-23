/**
 * TL-rulings batch g: Daruma trashed while it is alone in the root of its
 * server.
 *
 * Written from the rules and the printed text only. The pinned card data
 * holds no rulings for Daruma.
 *
 * - Daruma: "When the Runner approaches this server, you may trash this
 *   upgrade. If you do, choose 1 card in the root of another server or 1
 *   agenda, asset, or upgrade in HQ. Swap that card with 1 card in the root
 *   of this server. If you swap cards this way, the Runner may jack out."
 * - CR 1.16.11a: "[player] may [cost]. If [you/they] do, [instructions]" is a
 *   nested cost: if the player pays it, the instructions resolve.
 * - CR 8.8.2: "If a swap effect would resolve while there are no legal
 *   exchanges possible, then that effect does nothing."
 *
 * Once Daruma is trashed, the root of its server holds no card, so there is
 * nothing to swap with: no card moves, and with no swap the Runner is not
 * offered Daruma's jack out. Whether the Corp is still asked to choose a card
 * the rules do not say, so the tests check only the outcome.
 *
 * Every game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState, ServerId } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  rez,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const DARUMA = "daruma-1";

/**
 * Daruma is installed and rezzed in a new remote; PAD Campaign is installed
 * in the root of `padIn` ("daruma": Daruma's server, "other": a second new
 * remote). Hostile Takeover stays in HQ. Returns the Runner's action with
 * Daruma's server.
 */
function board(padIn: "daruma" | "other"): { s: GameState; server: ServerId } {
  let s = newGame({ hq: ["daruma", "pad-campaign", "hostile-takeover"] });
  // Credits are not what these tests are about: enough to rez.
  s.corp.credits = 10;
  s = corpInstall(s, DARUMA, "new");
  const server = serverOf(s, DARUMA);
  s = corpInstall(
    s,
    "pad-campaign-1",
    padIn === "daruma" ? { root: server } : "new",
  );
  s = rez(s, DARUMA);
  return { s: toRunnerAction(s), server };
}

/** Where the Corp's cards are: HQ and each server's root. */
function corpCardPlaces(s: GameState) {
  return {
    hq: [...s.corp.hand].sort(),
    roots: Object.fromEntries(
      Object.entries(s.servers).map(([id, server]) => [id, server.root]),
    ),
  };
}

/**
 * Run Daruma's server. At Daruma's question the Corp trashes it, then takes
 * the option naming `pick` (or the first) at any further Daruma choice of
 * cards. Records each choice the Runner is offered by Daruma and what the
 * Runner's view showed of the Corp's choices. The Runner jacks out when
 * offered.
 */
function runAndTrash(
  start: GameState,
  server: ServerId,
  pick: string,
): {
  s: GameState;
  runnerOffers: string[][];
  runnerViews: string[];
  trashOffered: boolean;
} {
  let s = act(start, { type: "basic_run", serverId: server });
  const runnerOffers: string[][] = [];
  const runnerViews: string[] = [];
  let trashOffered = false;
  for (let i = 0; i < 20 && s.run; i++) {
    const choice = s.pendingChoice;
    if (!choice) {
      s = passRun(s);
      continue;
    }
    if (choice.sourceId !== DARUMA) break;
    const ids = choice.options.map((o) => o.id);
    if (choice.chooser === "runner") {
      runnerOffers.push(ids);
      // The Runner jacks out when offered, so nothing is accessed after.
      const answer = ids.find((id) => /jack/i.test(id)) ?? ids[0]!;
      s = act(s, { type: "choose_option", optionId: answer });
      continue;
    }
    runnerViews.push(JSON.stringify(getPublicView(s, "runner").pendingChoice));
    const trash = ids.find((id) => /trash/i.test(id));
    if (trash) trashOffered = true;
    const id =
      trash ??
      ids.find((x) => x.includes(pick)) ??
      ids.find((x) => x !== "decline") ??
      ids[0]!;
    s = act(s, { type: "choose_option", optionId: id });
  }
  return { s, runnerOffers, runnerViews, trashOffered };
}

describe("Daruma trashed alone in its root swaps nothing and offers no jack out (CR 8.8.2, 1.16.11a)", () => {
  it("control: with PAD Campaign beside it in the root, trashing Daruma swaps PAD Campaign with Hostile Takeover from HQ and the Runner may jack out", () => {
    const { s: start, server } = board("daruma");
    const { s, runnerOffers, runnerViews, trashOffered } = runAndTrash(
      start,
      server,
      "hostile-takeover-1",
    );
    expect(trashOffered, "control: Daruma asks").toBe(true);
    expect(s.cards[DARUMA]?.zone).toBe("corp:archives");
    expect(s.servers[server]?.root).toEqual(["hostile-takeover-1"]);
    expect(s.corp.hand).toContain("pad-campaign-1");
    expect(s.corp.hand).not.toContain("hostile-takeover-1");
    expect(
      runnerOffers.some((ids) => ids.some((id) => /jack/i.test(id))),
      "the Runner is offered a jack out",
    ).toBe(true);
    // The Runner does not see which HQ card the Corp may choose (CR 10.2.2a).
    for (const view of runnerViews) {
      expect(view).not.toMatch(/hostile takeover/i);
    }
  });

  it("Daruma alone in its root, with PAD Campaign in another remote and Hostile Takeover in HQ: trashing it moves no card and the Runner is offered no jack out", () => {
    const { s: start, server } = board("other");
    const before = corpCardPlaces(start);
    const { s, runnerOffers, runnerViews, trashOffered } = runAndTrash(
      start,
      server,
      "hostile-takeover-1",
    );
    expect(trashOffered, "control: Daruma asks").toBe(true);
    expect(s.cards[DARUMA]?.zone).toBe("corp:archives");
    const after = corpCardPlaces(s);
    expect(after.hq).toEqual(before.hq);
    // Daruma's server is left empty (and may cease to exist); every other
    // root is as it was.
    const { [server]: darumaRoot, ...otherRoots } = after.roots;
    expect(darumaRoot ?? []).toEqual([]);
    const { [server]: _was, ...otherBefore } = before.roots;
    expect(otherRoots).toEqual(otherBefore);
    expect(runnerOffers, "Daruma offers the Runner nothing").toEqual([]);
    for (const view of runnerViews) {
      expect(view).not.toMatch(/hostile takeover|pad campaign/i);
    }
  });
});
