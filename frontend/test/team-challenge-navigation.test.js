import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("the 2027 team challenge is visible in both Challenges and Wall of Fame", async () => {
  for (const page of ["Challenges", "WallOfFame"]) {
    const source = await readFile(new URL("../src/pages/" + page + ".jsx", import.meta.url), "utf8");
    assert.match(source, /import TeamChallenge2027 from "\.\.\/components\/TeamChallenge2027\.jsx"/);
    assert.ok(source.includes("{USE_API && <TeamChallenge2027 />}"));
  }
});
