import { describe, expect, it } from "vitest";
import { isEmailAllowed } from "./email-policy.js";

describe("isEmailAllowed", () => {
  const domains = ["example.com", "example.org"];

  it.each([
    ["jane@example.com", true],
    ["jean@contractor.example.org", true],
    ["JANE@EXAMPLE.ORG", true],
    ["jane@gmail.com", false],
    ["jane@fakeexample.org", false],
    ["jane@example.org.evil.com", false],
    ["not-an-email", false],
  ])("%s → %s", (email, expected) => {
    expect(isEmailAllowed(email, domains)).toBe(expected);
  });
});
