import { describe, expect, it } from "vitest";
import { createReadOnlyQuery } from "./query.js";

describe("createReadOnlyQuery", () => {
  it("refuses a database that isn't on this machine", () => {
    expect(() => createReadOnlyQuery("postgresql://postgres:pw@db.example.com:5432/postgres")).toThrow();
  });

  it("refuses an empty query before connecting", async () => {
    // Nothing listens on port 9, so reaching the connect step would fail differently.
    const query = createReadOnlyQuery("postgresql://postgres:postgres@127.0.0.1:9/postgres");
    await expect(query("   ")).rejects.toThrow("The advisory query is empty.");
  });
});
