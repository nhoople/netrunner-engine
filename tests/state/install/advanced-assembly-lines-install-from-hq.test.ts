/**
 * Advanced Assembly Lines: "[trash]: Install a non-agenda card from HQ
 * (paying the install cost). You cannot use this ability during a run."
 *
 * The install is a normal install (CR 8.5.16) of a non-agenda card: the
 * Corp declares any legal destination, an existing server as well as a new
 * remote (CR 8.5.2a), trashes an asset already in a remote's root when
 * installing another (CR 8.5.6a), and pays the install cost, 1 credit per
 * ice already protecting the server for ice (CR 1.16.6b, 8.5.16d). The
 * card is installed facedown and unrezzed (CR 8.5.2).
 *
 * Setup: on turn 1 the Corp installs and rezzes Advanced Assembly Lines
 * (remote-1) and installs PAD Campaign with an Ice Wall protecting it
 * (remote-2), then trashes Advanced Assembly Lines for its ability.
 *
 * Option ids: `choose-card:<id>` picks the card, `install-dest:<server>` or
 * `install-dest-trash:<server>` declares the destination
 * (`__new_remote__` for a new remote).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { must, optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const NEW = "__new_remote__";

/** The servers the open destination choice offers. */
function destinations(s: GameState): string[] {
  const servers = new Set<string>();
  for (const id of optionIds(s)) {
    const m = /^install-dest(?:-trash)?:(.+)$/.exec(id);
    if (m) servers.add(m[1]!);
  }
  return anyOrder([...servers]);
}

const chooseCard = (s: GameState, id: string): GameState =>
  must(s, { type: "choose_option", optionId: `choose-card:${id}` });

/**
 * Declare `server` as the destination; when the engine then asks which
 * cards to trash first, trash `trash` (the asset or agenda that must go).
 */
function installTo(s: GameState, server: string, trash?: string): GameState {
  const ids = optionIds(s);
  const plain = `install-dest:${server}`;
  const withTrash = `install-dest-trash:${server}`;
  const pickId = trash
    ? ids.includes(withTrash)
      ? withTrash
      : plain
    : ids.includes(plain)
      ? plain
      : withTrash;
  s = must(s, { type: "choose_option", optionId: pickId });
  if (trash && s.pendingChoice) s = chooseCard(s, trash);
  return s;
}

const AAL = "advanced-assembly-lines-1";
const USE_AAL = {
  type: "use_paid_ability",
  cardId: AAL,
  abilityId: "aal-install",
} as const;

/** The board above, before the ability is used. */
function board(hq: string[]): GameState {
  let s = newGame({
    hq: ["advanced-assembly-lines", "pad-campaign", "ice-wall", ...hq],
  });
  s = corpInstall(s, AAL, "new");
  s = rez(s, AAL);
  s = corpInstall(s, "pad-campaign-1", "new");
  return corpInstall(s, "ice-wall-1", { ice: "remote-2" });
}

const usesAal = (s: GameState): boolean =>
  legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.cardId === AAL,
  );

describe("Advanced Assembly Lines installs a non-agenda card from HQ, paying the install cost (CR 8.5.2a, 8.5.6a, 1.16.6b)", () => {
  it("offers the non-agenda cards in HQ and not an agenda (printed text)", () => {
    const s = act(board(["hostile-takeover", "enigma"]), USE_AAL);
    expect(optionIds(s)).toContain("choose-card:enigma-1");
    expect(optionIds(s)).not.toContain("choose-card:hostile-takeover-1");
  });

  it("offers ice the existing servers to protect, not only a new remote (CR 8.5.2a, 8.5.2d)", () => {
    let s = act(board(["enigma"]), USE_AAL);
    s = chooseCard(s, "enigma-1");
    expect(destinations(s)).toEqual(
      expect.arrayContaining([NEW, "hq", "rd", "archives", "remote-2"]),
    );
  });

  it("installing ice protecting a server with 1 ice costs 1 credit (CR 1.16.6b, 8.5.16d)", () => {
    let s = act(board(["enigma"]), USE_AAL);
    s = chooseCard(s, "enigma-1");
    const before = snapshot(s);
    s = installTo(s, "remote-2");
    expect(s.servers["remote-2"]!.ice).toContain("enigma-1");
    expectStateDelta(before, s, { "corp.credits": -1 });
  });

  it("installing an asset in a root that holds an asset trashes the old one, and the new one is facedown and unrezzed (CR 8.5.6a, 8.5.2)", () => {
    let s = act(board(["rashida-jaheem"]), USE_AAL);
    s = chooseCard(s, "rashida-jaheem-1");
    s = installTo(s, "remote-2", "pad-campaign-1");
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    expect(s.servers["remote-2"]!.root).toEqual(["rashida-jaheem-1"]);
    const seen = engineIdView(s, "runner")
      .servers.find((x) => x.id === "remote-2")!
      .root.map((c) => ({ title: c.title, rezzed: c.rezzed }));
    expect(seen).toEqual([{ title: null, rezzed: false }]);
  });

  it("cannot be used during a run, though the Corp may rez there (printed text)", () => {
    let s = toRunnerAction(board([]));
    s = must(s, { type: "basic_run", serverId: "hq" });
    // The Runner passes the run's first window; the Corp has priority.
    s = must(s, { type: "pass_window" });
    expect(s.run).not.toBeNull();
    expect(legalActions(s)).toContainEqual({
      type: "rez_asset",
      cardId: "pad-campaign-1",
    });
    expect(usesAal(s)).toBe(false);
  });

  it("control: may be used in the Corp's paid ability window after an action, outside a run (CR 5.6.2a, printed text)", () => {
    const s = board([]);
    expect(s.run).toBeNull();
    expect(usesAal(s)).toBe(true);
  });
});
