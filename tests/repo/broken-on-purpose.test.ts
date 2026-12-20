// Broken on purpose (TL-ci-rounds proof): the push gate must refuse this.
import { expect, it } from "vitest";

it("fails on purpose", () => {
  expect(1 + 1).toBe(3);
});
