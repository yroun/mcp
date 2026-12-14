import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { refreshVerdict, type RefreshOutcome, type RefreshVerdict } from "./pkce.js";

// The same table, byte for byte, drives the extension's refreshVerdict
// (extension shared/refresh-verdict-cases.json): one policy, two clients.
const cases = JSON.parse(
  readFileSync(new URL("./refresh-verdict-cases.json", import.meta.url), "utf8"),
) as { case: string; outcome: RefreshOutcome; verdict: RefreshVerdict }[];

describe("refreshVerdict", () => {
  test.each(cases)("$case", ({ outcome, verdict }) => {
    expect(refreshVerdict(outcome)).toBe(verdict);
  });

  test("only 400 invalid_grant ends the session", () => {
    expect(cases.filter((c) => c.verdict === "END_SESSION").map((c) => c.outcome)).toEqual([
      { kind: "response", status: 400, error: "invalid_grant" },
    ]);
  });
});
