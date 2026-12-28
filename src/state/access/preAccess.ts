/**
 * The breach's choices before a candidate is accessed (CR 7.3, 7.4): an
 * ability that lets the Runner do something instead of accessing the card
 * (Immolation Script, Archives Interface, Heliamphora), or a cost the Runner
 * must pay to access it (an additional cost to access a remote root card).
 *
 * `offerPreAccessChoice` opens the next such choice for the card the Runner
 * chose to access; `resolvePreAccessChoice` carries out the option the
 * Runner picks. The open choice is recorded on the run
 * (`run.preAccessChoice`), so an option resolves only for the card and the
 * ability that offered it. Every change to the candidates goes through
 * `dropCandidate` (`candidateZones.ts`).
 */
import { ANY_OTHER_USE } from "../keywordsAndCredits/creditSources.js";
import {
  spendCredits,
  canSpendCredits,
} from "../keywordsAndCredits/spendCredits.js";
import { log } from "../setupAndEnd/createGame.js";
import { CR } from "../../timing/labels.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { remoteRootAccessTax } from "../cardFlags/staticFlags.js";
import { trashCard } from "../hostingAndTrash/trash.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
import { moveCard } from "../zones.js";
import { openCardName, serverName } from "../visibility/seatVisibility.js";
import { hostCorpCardFaceupOn } from "../../actions/access.js";
import { spendAccessLimitOnChoice } from "./access.js";
import { dropCandidate } from "./candidateZones.js";
import { payDuringAccess } from "./paidAccess.js";
import type { Effect } from "../../effects/ir/effect.js";
import type { GameState } from "../types/game.js";
import type { PreAccessKind } from "../types/run.js";
import type { PendingChoiceOption } from "../triggers/pendingChoice.js";

/** The options' effect: the choice is carried out here, not by the effect. */
const PLACEHOLDER: Effect = {
  op: "do",
  action: { kind: "gain_credits", side: "runner", amount: 0 },
};

function option(id: string, label: string): PendingChoiceOption {
  return { id, label, effect: PLACEHOLDER };
}

/** Whether this choice was already made for this access of `cardId`. */
function passed(state: GameState, cardId: string, kind: PreAccessKind) {
  const done = state.run?.preAccessPassed;
  return done?.cardId === cardId && done.kinds.includes(kind);
}

function markPassed(state: GameState, cardId: string, kind: PreAccessKind) {
  const run = state.run;
  if (!run) return;
  if (run.preAccessPassed?.cardId !== cardId) {
    run.preAccessPassed = { cardId, kinds: [] };
  }
  run.preAccessPassed.kinds.push(kind);
}

function usedThisBreach(state: GameState, kind: PreAccessKind): boolean {
  return Boolean(state.run?.preAccessUsedThisBreach?.includes(kind));
}

/** The Runner's installed card with `flag`, abilities not lost (CR 1.10). */
function runnerCardWith(
  state: GameState,
  has: (id: string) => boolean,
): string | undefined {
  return state.runner.installed.find(
    (id) => has(id) && !abilitiesSuppressed(state, id),
  );
}

/** Rezzed ice with the same title as `cardId`: its copies (CR 10.1.5). */
function rezzedCopies(state: GameState, cardId: string): string[] {
  const card = state.cards[cardId];
  if (!card) return [];
  return Object.values(state.servers)
    .flatMap((server) => server.ice)
    .filter((id) => {
      const ice = state.cards[id];
      return Boolean(ice?.rezzed && ice.title === card.title && id !== cardId);
    });
}

function serverOfIce(state: GameState, iceId: string): string | undefined {
  return Object.entries(state.servers).find(([, s]) =>
    s.ice.includes(iceId),
  )?.[0];
}

/**
 * The card as the Runner may name it before accessing it: its title when
 * they may see it, else where it is. A facedown card is not seen until it is
 * accessed (CR 7.3.2a, 10.2.2a), and a Runner who declines to pay never
 * accesses it (CR 7.4.3).
 */
function runnerName(state: GameState, cardId: string): string {
  return openCardName(state, cardId, "runner");
}

/** Open a pre-access choice and note it on the run, if it opened. */
function openChoice(
  state: GameState,
  choice: { kind: PreAccessKind; cardId: string; sourceId: string },
  options: PendingChoiceOption[],
  logLine: string,
): boolean {
  const opened = openPendingChoose(state, {
    sourceId: choice.sourceId,
    chooser: "runner",
    options,
    logLine,
  });
  if (opened && state.run) state.run.preAccessChoice = choice;
  return opened;
}

/**
 * Before `cardId` is accessed, open the next choice an ability or a cost
 * gives the Runner, in the order they are checked. Returns true when a
 * choice is now open; the access waits for it.
 */
export function offerPreAccessChoice(
  state: GameState,
  cardId: string,
): boolean {
  const run = state.run;
  const card = state.cards[cardId];
  if (!run || !card) return false;
  const inArchives = card.zone === "corp:archives";
  const name = runnerName(state, cardId);

  // Immolation Script: "whenever you would access a faceup piece of ice in
  // Archives this run, you may instead trash 1 rezzed copy of that ice.
  // Use this ability only once this run."
  if (
    inArchives &&
    run.immolationScriptAccessReplace &&
    card.type === "ice" &&
    card.faceup &&
    !passed(state, cardId, "immolation_script")
  ) {
    const copies = rezzedCopies(state, cardId);
    if (copies.length > 0) {
      return openChoice(
        state,
        {
          kind: "immolation_script",
          cardId,
          sourceId: state.runner.identityId,
        },
        [
          ...copies.map((copyId) => {
            const sid = serverOfIce(state, copyId);
            return option(
              `immolation-replace:${cardId}:${copyId}`,
              `Trash the rezzed ${card.title}${sid ? ` protecting ${serverName(sid)}` : ""} instead`,
            );
          }),
          option(`immolation-access:${cardId}`, "Access it"),
        ],
        `Immolation Script — may trash a rezzed copy of ${card.title} instead of accessing it.`,
      );
    }
  }

  // Archives Interface: "whenever you would access a card in Archives, you
  // may instead remove it from the game. Use this ability only once each
  // time you breach Archives."
  const archivesInterface = inArchives
    ? runnerCardWith(state, (id) =>
        Boolean(state.cards[id]?.archivesAccessMayRfgInstead),
      )
    : undefined;
  if (
    archivesInterface &&
    !usedThisBreach(state, "archives_interface") &&
    !passed(state, cardId, "archives_interface")
  ) {
    return openChoice(
      state,
      { kind: "archives_interface", cardId, sourceId: archivesInterface },
      [
        option(`archives-rfg:${cardId}`, `Remove ${name} from the game`),
        option(`archives-access:${cardId}`, "Access it"),
      ],
      `${state.cards[archivesInterface]!.title} — may remove ${name} from the game instead of accessing it.`,
    );
  }

  // An additional cost to access a card in the root of a remote server: the
  // Runner pays it or the card ceases to be a candidate (CR 1.16.10, 7.4.3).
  const tax = remoteRootAccessTax(state, card);
  if (tax > 0 && !passed(state, cardId, "access_tax")) {
    return openChoice(
      state,
      { kind: "access_tax", cardId, sourceId: state.corp.identityId },
      [
        ...(canSpendCredits(state, "runner", tax, ANY_OTHER_USE)
          ? [option(`access-tax-pay:${cardId}`, `Pay ${tax}¢`)]
          : []),
        option(`access-tax-decline:${cardId}`, "Decline to pay"),
      ],
      `${state.cards[state.corp.identityId]?.title ?? "Corp"} — pay ${tax}¢ to access ${name}, or it ceases to be a candidate (CR ${CR.candidatesAlreadyAccessed.number}).`,
    );
  }

  // Heliamphora: "whenever you would access a card in Archives, you may
  // host it faceup on this program instead. Use this ability only once
  // each time you breach Archives."
  const heliamphora = inArchives
    ? runnerCardWith(state, (id) =>
        Boolean(state.cards[id]?.onWouldAccessArchivesHostInstead),
      )
    : undefined;
  if (
    heliamphora &&
    !usedThisBreach(state, "heliamphora") &&
    !passed(state, cardId, "heliamphora")
  ) {
    return openChoice(
      state,
      { kind: "heliamphora", cardId, sourceId: heliamphora },
      [
        option(
          `heliamphora-host:${cardId}`,
          `Host ${name} faceup on Heliamphora instead`,
        ),
        option(`heliamphora-access:${cardId}`, "Access normally"),
      ],
      `${state.cards[heliamphora]!.title} — may host ${name} instead of accessing.`,
    );
  }
  return false;
}

/** What the breach does after a pre-access choice resolves. */
export type PreAccessOutcome =
  /** Access the card: the choice let the access go on. */
  | { then: "access"; cardId: string }
  /** The cost to access it is paid; the access waits for what that started. */
  | { then: "wait" }
  /** The card was not accessed; the breach goes on from this step. */
  | { then: "breach" }
  /** The card was not accessed; walk the breach on to its next stop. */
  | { then: "walk_breach" }
  | { then: "refused"; error: string };

function usedOnce(state: GameState, kind: PreAccessKind) {
  const run = state.run;
  if (!run) return;
  (run.preAccessUsedThisBreach ??= []).push(kind);
}

/**
 * Carry out the option the Runner picked in the open pre-access choice.
 * Returns null when `optionId` is not one of that choice's options.
 */
export function resolvePreAccessChoice(
  state: GameState,
  optionId: string,
): PreAccessOutcome | null {
  const run = state.run;
  const open = run?.preAccessChoice;
  if (!run || !open) return null;
  const { kind, cardId, sourceId } = open;
  const card = state.cards[cardId];
  const id = (prefix: string) => `${prefix}:${cardId}`;
  const goOn = (): PreAccessOutcome => {
    markPassed(state, cardId, kind);
    return { then: "access", cardId };
  };
  const notAccessed = (): void => {
    dropCandidate(state, cardId);
    log(
      state,
      `${card ? runnerName(state, cardId) : cardId} ceases to be a candidate and was not accessed (CR ${CR.candidatesAlreadyAccessed.number}).`,
    );
  };

  switch (kind) {
    case "immolation_script": {
      if (optionId === id("immolation-access")) {
        delete run.preAccessChoice;
        return goOn();
      }
      const prefix = `${id("immolation-replace")}:`;
      if (!optionId.startsWith(prefix)) return null;
      const copyId = optionId.slice(prefix.length);
      if (!rezzedCopies(state, cardId).includes(copyId)) {
        return { then: "refused", error: "That ice is not a rezzed copy." };
      }
      delete run.preAccessChoice;
      run.immolationScriptAccessReplace = false;
      trashCard(state, copyId, { by: "runner" });
      notAccessed();
      return { then: "breach" };
    }
    case "archives_interface": {
      if (optionId === id("archives-access")) {
        delete run.preAccessChoice;
        return goOn();
      }
      if (optionId !== id("archives-rfg")) return null;
      delete run.preAccessChoice;
      usedOnce(state, "archives_interface");
      dropCandidate(state, cardId);
      if (card && moveCard(state, cardId, "removed-from-game")) {
        card.faceup = true;
        log(
          state,
          `${card.title} is removed from the game instead of being accessed.`,
        );
      }
      return { then: "breach" };
    }
    case "access_tax": {
      if (optionId === id("access-tax-decline")) {
        delete run.preAccessChoice;
        notAccessed();
        return { then: "breach" };
      }
      if (optionId !== id("access-tax-pay")) return null;
      const tax = card ? remoteRootAccessTax(state, card) : 0;
      delete run.preAccessChoice;
      markPassed(state, cardId, kind);
      // What paying triggered resolves before the access (CR 1.16.10c, 10.3.4).
      const waits = payDuringAccess(
        state,
        // Stryker disable next-line StringLiteral: equivalent: names the checkpoint in the log only
        "access_tax",
        { act: "access", cardId },
        () => {
          // Stryker disable next-line ObjectLiteral: equivalent: only Gagarin asks this cost, and only another Corp identity's ability asks what caused a payment
          spendCredits(state, "runner", tax, ANY_OTHER_USE, {
            causedBy: sourceId,
          });
          // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
          log(
            state,
            // Stryker disable next-line StringLiteral: log line only; tests check state, not the log (log-reading baseline)
            `Paid ${tax}¢ to access ${card ? runnerName(state, cardId) : cardId}.`,
          );
        },
      );
      // Stryker disable next-line ObjectLiteral,StringLiteral: equivalent: the caller acts on "access", "walk_breach" and "refused" only
      if (waits) return { then: "wait" };
      state.pendingPaidAccess = undefined;
      return { then: "access", cardId };
    }
    case "heliamphora": {
      if (optionId === id("heliamphora-access")) {
        delete run.preAccessChoice;
        return goOn();
      }
      if (optionId !== id("heliamphora-host")) return null;
      delete run.preAccessChoice;
      usedOnce(state, "heliamphora");
      dropCandidate(state, cardId);
      spendAccessLimitOnChoice(state, cardId);
      hostCorpCardFaceupOn(state, sourceId, cardId);
      return { then: "walk_breach" };
    }
  }
}
