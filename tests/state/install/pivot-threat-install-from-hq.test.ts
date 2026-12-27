/**
 * Pivot: "Threat 3 → You may play or install 1 card from HQ. (This ability
 * is active if any player has 3 or more agenda points.)"
 *
 * The threat level is the greatest score of any player (CR 1.17.1a); the
 * ability is active only at threat 3 or more (CR 9.3.6f). Its install is a
 * normal install (CR 8.5.16): the text names no destination, so the Corp
 * may declare an existing server or a new remote (CR 8.5.2a); an asset
 * goes in a remote's root and trashes the asset there (CR 8.5.2b, 8.5.6a);
 * an upgrade goes in any root (CR 8.5.2c); ice protects any server.
 *
 * Setup by legal moves: on turn 1 the Corp installs Vanity Project (4
 * agenda points) and PAD Campaign in new remotes; the Runner runs Vanity
 * Project's server and steals it (or, in the control, does not run); on
 * turn 2 the Corp plays Pivot and finds nothing with its search.
 *
 * Option ids: `hq-install:<id>` picks a card to install, `decline` does
 * nothing, `install-dest:<server>` or `install-dest-trash:<server>`
 * declares the destination (`__new_remote__` for a new remote).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const NEW = "__new_remote__";

/** Answer the open choice with one step, so the next choice stays open. */
function choose(s: GameState, optionId: string): GameState {
  const result = applyAction(s, { type: "choose_option", optionId });
  if (!result.ok) throw new Error(`${optionId}: ${result.error}`);
  return result.state;
}

/** The servers the open destination choice offers. */
function destinations(s: GameState): string[] {
  const servers = new Set<string>();
  for (const id of optionIds(s)) {
    const m = /^install-dest(?:-trash)?:(.+)$/.exec(id);
    if (m) servers.add(m[1]!);
  }
  return anyOrder([...servers]);
}

/**
 * Turn 2, Pivot played and its search answered with no card. With `steal`
 * the Runner stole Vanity Project on turn 1, so the threat level is 4.
 */
function pivoted(
  steal: boolean,
  alsoInHq: string[] = [],
  credits?: number,
): { s: GameState; remote: string } {
  let s = newGame({
    hq: [
      "vanity-project",
      "pivot",
      "pad-campaign",
      "adonis-campaign",
      "ice-wall",
      "manegarm-skunkworks",
      ...alsoInHq,
    ],
  });
  s = corpInstall(s, "vanity-project-1", "new");
  s = corpInstall(s, "pad-campaign-1", "new");
  const remote = serverOf(s, "pad-campaign-1");
  s = toRunnerAction(s);
  if (steal) {
    s = act(s, {
      type: "basic_run",
      serverId: serverOf(s, "vanity-project-1"),
    });
    s = passRun(s);
    expect(s.runner.scoreArea).toContain("vanity-project-1");
  }
  s = toCorpAction(endTurn(s));
  s = play(s, "pivot-1");
  if (credits !== undefined) s.corp.credits = credits;
  // The search finds no card (the Corp may fail to find, CR 8.7.2e).
  s = choose(s, "choose-cards-done");
  return { s, remote };
}

describe("Pivot's Threat 3 install from HQ is a normal install (CR 9.3.6f, 8.5.2a, 8.5.16)", () => {
  it("at threat 4, an asset may go in the existing remote's root, and trashes PAD Campaign there (CR 8.5.2a, 8.5.6a)", () => {
    const { s, remote } = pivoted(true);
    expect(s.pendingChoice?.chooser).toBe("corp");
    // The second Ice Wall and "corp-asset-1" are the cards the Corp drew.
    expect(
      anyOrder((s.pendingChoice?.options ?? []).map((o) => o.label)),
    ).toEqual(
      anyOrder([
        "Decline",
        "Install Adonis Campaign",
        "Install Ice Wall",
        "Install Ice Wall",
        "Install Manegarm Skunkworks",
        "Install corp-asset-1",
      ]),
    );
    let t = choose(s, "hq-install:adonis-campaign-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
    t = choose(
      t,
      optionIds(t).find((id) => id.endsWith(`:${remote}`))!,
    );
    if (optionIds(t).includes("choose-card:pad-campaign-1")) {
      t = choose(t, "choose-card:pad-campaign-1");
    }
    expect(t.corp.discardPile).toContain("pad-campaign-1");
    expect(t.cards["adonis-campaign-1"]!.zone).toBe(`server:${remote}:root`);
  });

  it("at threat 4, an upgrade may go in the root of any server (CR 8.5.2c)", () => {
    const { s, remote } = pivoted(true);
    const t = choose(s, "hq-install:manegarm-skunkworks-1");
    expect(destinations(t)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", remote]),
    );
  });

  it("at threat 4, ice may protect any server (CR 8.5.2a, 8.5.2d)", () => {
    const { s, remote } = pivoted(true);
    const t = choose(s, "hq-install:ice-wall-1");
    expect(destinations(t)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", remote]),
    );
  });

  it("control: with no player at 3 agenda points, Pivot offers no install (CR 1.17.1a, 9.3.6f)", () => {
    const { s } = pivoted(false);
    expect(s.runner.scoreArea).toEqual([]);
    expect(optionIds(s).filter((id) => id.startsWith("hq-install:"))).toEqual(
      [],
    );
    expect(s.cards["adonis-campaign-1"]!.zone).toBe("corp:hq");
  });
});

describe("Pivot's Threat 3 may play an operation from HQ, paying its play cost (CR 1.16.1)", () => {
  it("Hedge Fund: the Corp pays 5, gains 9, and Hedge Fund goes to Archives", () => {
    const { s } = pivoted(true, ["hedge-fund"], 5);
    const after = choose(s, "hq-play:hedge-fund-1");
    expect(after.corp.credits).toBe(9);
    expect(after.corp.discardPile).toContain("hedge-fund-1");
  });

  it("with 4 credits Hedge Fund is not offered", () => {
    const { s } = pivoted(true, ["hedge-fund"], 4);
    const ids = (s.pendingChoice?.options ?? []).map((o) => o.id);
    expect(ids).toContain("hq-install:ice-wall-1");
    expect(ids).not.toContain("hq-play:hedge-fund-1");
  });
});
