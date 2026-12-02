import { expect, it } from "vitest";

it("writes a zone by hand", () => {
  const card = { zone: "corp:hq" };
  card.zone = "corp:rd";
  expect(card.zone).toBe("corp:rd");
});
