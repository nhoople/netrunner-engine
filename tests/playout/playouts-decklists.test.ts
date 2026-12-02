/**
 * Seeded playouts of saved real decklists (TL-meta-decks): recent Standard
 * and Startup tournament lists and NSG's sample decks
 * (tests/fixtures/playout-decklists.json). Failures are recorded in
 * tests/fixtures/playout-seeds.json; see tests/playout/harness.ts.
 */
import { describePlayouts } from "./suite.js";

describePlayouts(["standard_meta", "startup_meta", "sample_decks"]);
