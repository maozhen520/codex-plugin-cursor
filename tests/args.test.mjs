import assert from "node:assert/strict";
import { test } from "node:test";

import { splitRawArgumentString } from "../scripts/lib/args.mjs";

test("splitRawArgumentString preserves quoted refs", () => {
  assert.deepEqual(splitRawArgumentString('--base "release/1; touch nope" focus'), [
    "--base",
    "release/1; touch nope",
    "focus"
  ]);
});
