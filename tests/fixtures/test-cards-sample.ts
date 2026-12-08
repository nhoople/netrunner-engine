/**
 * Sample for tests/repo/test-cards.test.ts: made-up cards the check must
 * catch. Never run as a test.
 */
import type { GameState } from "../../src/index.js";
import { testCard } from "../helpers/setup.js";

export function sample(s: GameState, id: string): void {
  // On the sample allow list.
  testCard(s, "ice-wall", "corp:hq", {
    id: "test-listed",
    title: "Test card: listed",
  });
  // Not on it.
  testCard(s, "ice-wall", "corp:hq", {
    id: "test-unlisted",
    title: "Test card: unlisted",
  });
  // An id the list cannot name.
  testCard(s, "ice-wall", "corp:hq", { id, title: "Test card: computed id" });
}
