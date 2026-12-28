import { describe, expect, it } from "vitest";
import { testUsersFrom } from "./test-users.js";

describe("testUsersFrom", () => {
  it("reads two accounts, or two sessions, and drops a pasted label", () => {
    expect(testUsersFrom({})).toEqual({});
    expect(
      testUsersFrom({ VR_USER_A_EMAIL: "a@x.test", VR_USER_A_PASSWORD: "one", VR_USER_B_COOKIE: "Cookie: sid=2" }),
    ).toEqual({ users: [{ email: "a@x.test", password: "one" }, { cookie: "sid=2" }] });
    expect(testUsersFrom({ VR_USER_A_TOKEN: "Bearer abc", VR_USER_B_TOKEN: "Authorization: Bearer def" }).users).toEqual([
      { token: "abc" },
      { token: "def" },
    ]);
  });

  it("says which user is incomplete, without repeating what was set", () => {
    const { users, problem } = testUsersFrom({ VR_USER_A_EMAIL: "a@x.test", VR_USER_A_PASSWORD: "hunter22" });
    expect(users).toBeUndefined();
    expect(problem).toContain("Test user B isn't complete");
    expect(testUsersFrom({ VR_USER_A_PASSWORD: "hunter22", VR_USER_B_TOKEN: "t" }).problem).not.toContain("hunter22");
  });
});
