// @vitest-environment node
import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { renderApiTypes, SCHEMA_FILE, TYPES_FILE } from "./apiTypes.ts";

test("the generated API types match the daemon's contract (run `make api-schema`)", async () => {
  const expected = await renderApiTypes(await readFile(SCHEMA_FILE, "utf8"));
  expect(await readFile(TYPES_FILE, "utf8")).toBe(expected);
}, 30_000);
