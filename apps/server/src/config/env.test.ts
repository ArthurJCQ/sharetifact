import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";

const base = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  APP_BASE_URL: "https://artifacts.example.com",
  AUTH_SECRET: "change-me-change-me-change-me-change-me",
  SMTP_URL: "smtp://u:p@smtp.example.com:587",
};

describe("loadEnv", () => {
  it("accepte le secret d'exemple en développement", () => {
    expect(loadEnv({ ...base, NODE_ENV: "development" }).AUTH_SECRET).toBe(base.AUTH_SECRET);
  });

  it("refuse le secret d'exemple en production", () => {
    expect(() => loadEnv({ ...base, NODE_ENV: "production" })).toThrow(/AUTH_SECRET/);
  });

  it("accepte un vrai secret en production", () => {
    const env = loadEnv({ ...base, NODE_ENV: "production", AUTH_SECRET: "x".repeat(48) });
    expect(env.NODE_ENV).toBe("production");
  });
});
