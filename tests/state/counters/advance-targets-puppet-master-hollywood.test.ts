/**
 * The card the Corp picks is the card that takes the counter, and "another
 * card" leaves out the source.
 *
 * Puppet Master: "Whenever the Runner makes a successful run, you may place
 * 1 advancement token on a card that can be advanced." Hollywood
 * Renovation: "Install Hollywood Renovation faceup. Whenever you advance
 * Hollywood Renovation, you may place 1 advancement token on another card
 * that can be advanced (or 2 advancement tokens instead if there are 6 or
 * more advancement tokens on Hollywood Renovation)."
 *
 * CR 1.18.3: "Agendas can always be advanced. If a card other than an
 * agenda says that it 'can be advanced' or that 'you can advance' that
 * card, the card can be advanced even while it is unrezzed." Ice Wall:
 * "You can advance this ice." CR 1.15.2: the player resolving the
 * instruction (the Corp) chooses its target.
 *
 * Setup by legal moves from `newGame`, stepped with actions `legalActions`
 * lists.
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
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { atRunnerAction, drive, must } from "../../rulings/rulings-helpers.js";
import { snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const adv = (s: GameState, id: string) => s.cards[id]?.advancementCounters ?? 0;

describe("Puppet Master places its counter on the card the Corp picks (CR 1.18.3, 1.15.2)", () => {
  it("with Ice Wall and Hostile Takeover installed, the Corp picks the second card offered and only that card takes the counter (CR 1.18.3)", () => {
    const targets = ["ice-wall-1", "hostile-takeover-1"];
    let s = newGame({ hq: ["puppet-master", "ice-wall", "hostile-takeover"] });
    s = installAndScore(s, "puppet-master-1");
    // The default test identity offers to add a card from Archives to HQ
    // when an agenda is scored; the Corp declines.
    if (s.pendingChoice) {
      s = act(s, { type: "choose_option", optionId: "decline" });
    }
    s = toCorpAction(s);
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = toRunnerAction(endTurn(s));
    const run = applyAction(s, { type: "basic_run", serverId: "archives" });
    if (!run.ok) throw new Error(run.error);
    s = drive(run.state, atRunnerAction);
    expect(s.pendingChoice?.sourceId, "Puppet Master asks the Corp").toBe(
      "puppet-master-1",
    );
    const offered = s.pendingChoice!.options.filter((o) =>
      targets.some((t) => o.id.includes(t)),
    );
    expect(offered.length, "both installed cards are offered").toBe(2);
    const picked = targets.find((t) => offered[1]!.id.includes(t))!;
    const other = targets.find((t) => t !== picked)!;
    const before = snapshot(s);
    s = must(s, { type: "choose_option", optionId: offered[1]!.id });
    s = drive(s, atRunnerAction);
    expect(s.pendingChoice ?? null, "no further choice").toBeNull();
    expect(adv(s, picked), `${picked}, the card picked`).toBe(
      adv(before, picked) + 1,
    );
    expect(adv(s, other), `${other}, the card not picked`).toBe(
      adv(before, other),
    );
  });
});

describe("Hollywood Renovation places its counter on another card, never on itself (CR 1.18.3)", () => {
  it("when Hollywood Renovation is advanced, the choice offers the installed Ice Wall and never Hollywood Renovation (CR 1.18.3)", () => {
    let s = newGame({ hq: ["hollywood-renovation", "ice-wall"] });
    s = corpInstall(s, "hollywood-renovation-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = advance(s, "hollywood-renovation-1");
    expect(
      s.pendingChoice?.sourceId,
      "Hollywood Renovation asks the Corp",
    ).toBe("hollywood-renovation-1");
    const ids = s.pendingChoice!.options.map((o) => o.id);
    expect(
      ids.filter((o) => o.includes("hollywood-renovation-1")),
      "options naming Hollywood Renovation",
    ).toEqual([]);
    const wall = ids.find((o) => o.includes("ice-wall-1"));
    expect(wall, "an option names Ice Wall").toBeDefined();
    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: wall! });
    expect(adv(s, "ice-wall-1"), "Ice Wall takes the counter").toBe(
      adv(before, "ice-wall-1") + 1,
    );
    expect(
      adv(s, "hollywood-renovation-1"),
      "Hollywood Renovation keeps only the counter it was advanced with",
    ).toBe(adv(before, "hollywood-renovation-1"));
  });
});
