import type { SuppliedUser } from "@validationroom/core";
import type { Env } from "./local-env.js";

// Two test users the owner supplies for an app that won't sign made-up ones in:
// it wants an email confirmed, or people sign in with Google, a magic link or
// a hosted service. Read from settings only, so they stay out of the contract,
// which is committed. Their values are never written, shown or sent anywhere
// but the local app.

const FIELDS = { email: "EMAIL", password: "PASSWORD", cookie: "COOKIE", token: "TOKEN" } as const;

export interface TestUsers {
  users?: [SuppliedUser, SuppliedUser];
  /** What is missing, when some settings are there but not enough. */
  problem?: string;
}

function one(env: Env, letter: "A" | "B"): SuppliedUser {
  const user: SuppliedUser = {};
  for (const [key, name] of Object.entries(FIELDS) as [keyof SuppliedUser, string][]) {
    const value = env[`VR_USER_${letter}_${name}`]?.trim();
    if (value !== undefined && value.length > 0) {
      // Pasted from the browser's tools, a cookie or token often brings its label with it.
      user[key] =
        key === "cookie"
          ? value.replace(/^cookie:\s*/i, "")
          : key === "token"
            ? value.replace(/^(?:authorization:\s*)?bearer\s+/i, "")
            : value;
    }
  }
  return user;
}

/** The two test users named in the settings, or nothing when none are. */
export function testUsersFrom(env: Env): TestUsers {
  const users: [SuppliedUser, SuppliedUser] = [one(env, "A"), one(env, "B")];
  if (users.every((user) => Object.keys(user).length === 0)) {
    return {};
  }
  for (const [index, letter] of (["A", "B"] as const).entries()) {
    const user = users[index] as SuppliedUser;
    const usable =
      user.cookie !== undefined || user.token !== undefined || (user.email !== undefined && user.password !== undefined);
    if (!usable) {
      return {
        problem:
          `Test user ${letter} isn't complete in your settings. Set VR_USER_${letter}_EMAIL and VR_USER_${letter}_PASSWORD, ` +
          `or VR_USER_${letter}_COOKIE, or VR_USER_${letter}_TOKEN. Both users are needed.`,
      };
    }
  }
  return { users };
}
