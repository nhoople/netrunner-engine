/**
 * A Corp card installed faceup is open information from the start of its
 * install: while it is being installed, the Runner and a spectator see it
 * and the install's prompts about it as the Corp does.
 *
 * CR 8.5.16a: "Place the card into the play area with the same faceup or
 * facedown status it will have when the installation is complete." CR
 * 1.21.1: "Faceup cards are freely visible to all players." CR 3.2.3a:
 * "Some agendas may be installed faceup ... If an agenda's printed text
 * directs the Corp to install it faceup, that agenda's abilities are
 * active while it is installed." CR 10.2.3a: open information is
 * "available to both players"; CR 10.2.3b: "Open information cannot be
 * hidden from an opponent."
 *
 * Cards:
 * - Oaktown Renovation (agenda): "Install only faceup."
 * - Underway Renovation (agenda): "Install Underway Renovation faceup."
 * - BANGUN: When Disaster Strikes (identity): "You may install agendas
 *   faceup."
 * - Greasing the Palm (operation): "Gain 5[credit]. You may install 1 card
 *   from HQ. ..."
 * - Caprice Nisei (upgrade), rezzed in the root so every card the trash
 *   step names is open (CR 8.5.6a: the Corp "may first trash any number of
 *   other cards already installed in the root").
 *
 * Controls: the same install of a facedown card (PAD Campaign, or the
 * agenda under BANGUN installed facedown) is hidden from the Runner.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  corpInstall,
  newGame,
  rez,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The card being installed. */
const NEW = "new-card";
/** The rezzed upgrade already in the root. */
const OPEN = "open-card";

const OAKTOWN = "oaktown-renovation";
const UNDERWAY = "underway-renovation";
const AGENDA = "hostile-takeover";
const ASSET = "pad-campaign";
const PLAIN_ID = "nbn-making-news";
const BANGUN = "bangun-when-disaster-strikes";

const NOT_CORP = ["runner", "spectator"] as const;

/** One move as the match host takes it, with no driver answering what follows. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** Answer the open choice with the listed option whose id contains `part`. */
function choose(s: GameState, part: string): GameState {
  const option = legalActions(s).find(
    (a) => a.type === "choose_option" && a.optionId.includes(part),
  );
  if (!option) {
    throw new Error(
      `no option with "${part}" at ${s.timingKey}: ${legalActions(s)
        .map((a) => JSON.stringify(a))
        .join(", ")}`,
    );
  }
  return hostStep(s, option);
}

/** The open choice as `viewer` sees it: prompt, option count, ids and labels. */
function promptSeenBy(s: GameState, viewer: Viewer) {
  const choice = engineIdView(s, viewer).pendingChoice;
  return {
    prompt: choice?.prompt,
    count: choice?.options.length,
    options: (choice?.options ?? []).map((o) => ({ id: o.id, label: o.label })),
  };
}

/** The Corp's card being installed, as `viewer` sees it in the play area. */
function installingSeenBy(s: GameState, viewer: Viewer) {
  const view = engineIdView(s, viewer);
  const area =
    viewer === "runner" ? view.opponent.playArea : view.self.playArea;
  return area.map((c) => ({ title: c.title, faceup: c.faceup }));
}

/**
 * The Corp's first turn: Caprice Nisei (as `open-card`) installed and
 * rezzed in a new remote, `newDef` (as `new-card`) in HQ, at the Corp's
 * next action.
 */
function withOpenRoot(
  newDef: string,
  corpIdentity = PLAIN_ID,
  hq: readonly string[] = [],
): { s: GameState; server: ServerId } {
  let s = newGame({ hq, corpIdentity });
  putCard(s, "caprice-nisei", "corp:hq", { id: OPEN });
  putCard(s, newDef, "corp:hq", { id: NEW });
  s = corpInstall(s, OPEN, "new");
  s = rez(s, OPEN);
  return { s: toCorpAction(s), server: serverOf(s, OPEN) };
}

/** The basic install of `new-card` into the root, with the trash step, faceup when `faceup`. */
function basicTrashStep(
  newDef: string,
  options: { faceup?: boolean; corpIdentity?: string } = {},
): GameState {
  const { s, server } = withOpenRoot(newDef, options.corpIdentity);
  const install = legalActions(s).find(
    (a) =>
      a.type === "basic_install" &&
      a.cardId === NEW &&
      a.destination.kind === "remote_root" &&
      a.destination.serverId === server &&
      a.trashFirst === true &&
      !!a.faceup === !!options.faceup,
  );
  if (!install) throw new Error(`no trash-first install of ${newDef}`);
  return hostStep(s, install);
}

/** Greasing the Palm picks `new-card`: the state at the destination prompt. */
function greasingDestination(newDef: string): GameState {
  const { s } = withOpenRoot(newDef, PLAIN_ID, ["greasing-the-palm"]);
  const pick = hostStep(s, {
    type: "play_operation",
    cardId: "greasing-the-palm-1",
  });
  return choose(pick, NEW);
}

describe("E4: a card installed faceup is open while it is installed: the Runner and a spectator see it and its prompts as the Corp does (CR 8.5.16a, 1.21.1, 3.2.3a, 10.2.3a, 10.2.3b)", () => {
  for (const [name, defId] of [
    ["Oaktown Renovation", OAKTOWN],
    ["Underway Renovation", UNDERWAY],
  ] as const) {
    for (const viewer of NOT_CORP) {
      it(`${name}, installed by the basic action into a root holding a rezzed upgrade: the ${viewer} sees the card faceup with its title, and the trash step's prompt, option count and labels as the Corp does`, () => {
        const s = basicTrashStep(defId);
        expect(s.pendingChoice?.chooser).toBe("corp");
        expect(installingSeenBy(s, viewer)).toEqual([
          { title: installingSeenBy(s, "corp")[0]?.title, faceup: true },
        ]);
        expect(installingSeenBy(s, "corp")[0]?.title).toBe(name);
        expect(promptSeenBy(s, viewer)).toEqual(promptSeenBy(s, "corp"));
      });

      it(`${name}, installed by Greasing the Palm: the ${viewer} sees the card faceup with its title, and the destination prompt's option count and labels as the Corp does`, () => {
        const s = greasingDestination(defId);
        expect(s.pendingChoice?.chooser).toBe("corp");
        expect(installingSeenBy(s, viewer)).toEqual([
          { title: name, faceup: true },
        ]);
        expect(promptSeenBy(s, viewer)).toEqual(promptSeenBy(s, "corp"));
      });
    }
  }

  for (const viewer of NOT_CORP) {
    it(`BANGUN: an agenda the Corp installs faceup by the basic action into a root holding a rezzed upgrade: the ${viewer} sees it faceup with its title, and the trash step as the Corp does`, () => {
      const s = basicTrashStep(AGENDA, { faceup: true, corpIdentity: BANGUN });
      expect(s.pendingChoice?.chooser).toBe("corp");
      expect(installingSeenBy(s, viewer)).toEqual([
        { title: "Hostile Takeover", faceup: true },
      ]);
      expect(promptSeenBy(s, viewer)).toEqual(promptSeenBy(s, "corp"));
    });

    it(`BANGUN: an agenda Greasing the Palm installs faceup into a root holding a rezzed upgrade: during the trash step the ${viewer} sees it faceup with its title, and the trash step as the Corp does`, () => {
      const { s, server } = withOpenRoot(AGENDA, BANGUN, ["greasing-the-palm"]);
      let g = hostStep(s, {
        type: "play_operation",
        cardId: "greasing-the-palm-1",
      });
      g = choose(g, NEW);
      const faceupInto = (
        engineIdView(g, "corp").pendingChoice?.options ?? []
      ).find(
        (o) =>
          o.id.includes(server) &&
          o.id.includes("trash") &&
          o.id.endsWith(":faceup"),
      );
      if (!faceupInto) throw new Error(`no faceup install into ${server}`);
      g = choose(g, faceupInto.id);
      expect(g.pendingChoice?.chooser).toBe("corp");
      expect(installingSeenBy(g, viewer)).toEqual([
        { title: "Hostile Takeover", faceup: true },
      ]);
      expect(promptSeenBy(g, viewer)).toEqual(promptSeenBy(g, "corp"));
    });

    it(`control: BANGUN, the same agenda installed facedown: the ${viewer} sees a facedown card with no title (CR 8.5.2, 10.2.2a)`, () => {
      const s = basicTrashStep(AGENDA, { faceup: false, corpIdentity: BANGUN });
      expect(s.pendingChoice?.chooser).toBe("corp");
      expect(installingSeenBy(s, viewer)).toEqual([
        { title: null, faceup: false },
      ]);
      expect(installingSeenBy(s, "corp")[0]?.title).toBe("Hostile Takeover");
    });

    it(`control: PAD Campaign installed facedown by Greasing the Palm: the ${viewer} sees a facedown card with no title, and not the Corp's destination options (CR 8.5.2, 10.2.2a)`, () => {
      const s = greasingDestination(ASSET);
      expect(s.pendingChoice?.chooser).toBe("corp");
      expect(installingSeenBy(s, viewer)).toEqual([
        { title: null, faceup: false },
      ]);
      expect(promptSeenBy(s, viewer).options).not.toEqual(
        promptSeenBy(s, "corp").options,
      );
    });
  }
});
