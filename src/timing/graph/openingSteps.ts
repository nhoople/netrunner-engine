/** Opening steps before the first turn (CR 1.6.1a identities that alter setup, 1.6.6 starting hands, 1.6.6a mulligans, 1.6.7a before the first turn), part of STEPS in timing/graph.ts. */
import { opening } from "./stepHelpers.js";
import { corpStartsWithBadPublicity } from "../../state/cardFlags/staticFlags.js";
import {
  drawStartingHand,
  setAsideBeforeStartingHand,
} from "../../state/setupAndEnd/setupGame.js";
import { fireOnGameStartSetup } from "../../state/setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../../state/continuous/abilities.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { CR } from "../labels.js";
import { noteOnBeforeFirstTurn } from "../../state/setupAndEnd/beforeFirstTurnHooks.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";
import type { TimingStepDef } from "../graph.js";

export const OPENING_STEP_DEFS: Record<string, TimingStepDef> = {
  // --- Setup (CR 1.6.1a identities that act before the starting hand; 1.6.6 the starting hands) ---
  /**
   * CR 1.6.1a — an identity that alters setup before the starting hand:
   * Ayla "Bios" Rahim sets aside the top 6 cards of the stack, and the
   * Runner shuffles 2 of them back, one choice each. `setupGame` enters
   * here; a fixture state starts at the Corp's mulligan.
   */
  "opening.identitySetup": opening(
    "opening.identitySetup",
    "rule_setup_identity",
    "1.6.1a",
    "Identities that alter setup before the starting hand.",
    "auto",
    (s) =>
      (s.turn.setupShuffleBackLeft ?? 0) > 0
        ? "opening.identitySetup"
        : "opening.drawStartingHands",
    { onResolve: (s) => setAsideBeforeStartingHand(s) },
  ),
  /** CR 1.6.6 — each player draws their starting hand. */
  "opening.drawStartingHands": opening(
    "opening.drawStartingHands",
    "rule_start_hand",
    "1.6.6",
    "Each player draws their starting hand.",
    "auto",
    "opening.corpMulligan",
    {
      onResolve: (s) => {
        // CR 1.7.2c: a Corp that cannot draw its hand has lost.
        if (drawStartingHand(s, "corp")) drawStartingHand(s, "runner");
      },
    },
  ),
  // --- Opening (CR 1.6.6a mulligan; then 1.6.7a placeholder; then Corp turn) ---
  "opening.corpMulligan": opening(
    "opening.corpMulligan",
    "rule_mulligan",
    "1.6.6a",
    "Corp may take a mulligan.",
    "action",
    "opening.runnerMulligan",
    {
      allows: ["keep_starting_hand", "mulligan"],
    },
  ),
  "opening.runnerMulligan": opening(
    "opening.runnerMulligan",
    "rule_mulligan",
    "1.6.6a",
    "Runner may take a mulligan.",
    "action",
    "opening.beforeFirstTurn",
    {
      allows: ["keep_starting_hand", "mulligan"],
    },
  ),
  /**
   * CR 1.6.7a — a Corp identity ability "before taking your first turn"
   * resolves here, after mulligans and before the first Corp turn.
   */
  "opening.beforeFirstTurn": opening(
    "opening.beforeFirstTurn",
    "rule_before_first_turn",
    "1.6.7a",
    "Before taking your first turn.",
    "auto",
    "corp.gainClicks",
    {
      onResolve: (s) => {
        corpStartsWithBadPublicity(s);
        fireOnGameStartSetup(s);
        const identity = s.cards[s.corp.identityId];
        if (
          !identity?.onBeforeFirstTurn ||
          abilitiesSuppressed(s, identity.id)
        ) {
          log(
            s,
            `No identity ability resolves before the Corp's first turn (CR ${CR.beforeFirstTurn.number}).`,
          );
          return;
        }
        log(
          s,
          `${identity.title} resolves before the Corp's first turn (CR ${CR.beforeFirstTurn.number}).`,
        );
        noteOnBeforeFirstTurn(s, identity.id);
        if ((s.turn.beforeFirstTurnPending ?? []).length > 0) {
          checkpointAfterInstruction(s, "opening.beforeFirstTurn");
        }
      },
    },
  ),
};
