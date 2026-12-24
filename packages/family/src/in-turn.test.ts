import { expect, test } from "bun:test";
import { createInTurn } from "./in-turn";

test("runs one after the other, even when one fails", async () => {
  const log: string[] = [];
  const inTurn = createInTurn();
  const task = (name: string, fails = false) =>
    inTurn(async () => {
      log.push(`${name} starts`);
      await Promise.resolve();
      log.push(`${name} ends`);
      if (fails) throw new Error(name);
    });
  const first = task("first", true);
  const second = task("second");
  await expect(first).rejects.toThrow("first");
  await second;
  expect(log).toEqual(["first starts", "first ends", "second starts", "second ends"]);
});
