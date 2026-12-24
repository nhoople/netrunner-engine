/**
 * The order vitest runs test files in under Stryker
 * (stryker/vitest.config.mjs): the ones MUTATION_LIKELY names first (a JSON
 * list, set by stryker/base.mjs from stryker/likely-tests.mjs), then the
 * rest in vitest's own order.
 */
import { BaseSequencer } from "vitest/node";
import { rankFirst } from "./likely-tests.mjs";

export default class LikelyFirst extends BaseSequencer {
  async sort(files) {
    return rankFirst(
      await super.sort(files),
      JSON.parse(process.env.MUTATION_LIKELY ?? "[]"),
    );
  }
}
