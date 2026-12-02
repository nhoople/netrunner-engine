/**
 * Legality agreement (FX-legal-moves) in the saved-decklist playouts: the
 * legal-action list offers exactly the moves apply accepts. See
 * tests/playout/agreement.ts.
 */
import { describeAgreement } from "./agreement.js";

describeAgreement(["standard_meta", "startup_meta", "sample_decks"]);
