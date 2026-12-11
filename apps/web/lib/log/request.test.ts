import { describe, expect, it } from "vitest";

import { clientIp } from "./request";

function requestWith(headers: Record<string, string>): Request {
  return new Request("http://127.0.0.1:3000/api/log", { method: "POST", headers });
}

describe("clientIp", () => {
  it("takes the first address from x-forwarded-for", () => {
    expect(clientIp(requestWith({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe(
      "203.0.113.7",
    );
  });

  it("falls back to x-real-ip", () => {
    expect(clientIp(requestWith({ "x-real-ip": "198.51.100.4" }))).toBe("198.51.100.4");
  });

  it("ignores an empty forwarded header and uses x-real-ip", () => {
    expect(
      clientIp(requestWith({ "x-forwarded-for": " , 10.0.0.1", "x-real-ip": "198.51.100.4" })),
    ).toBe("198.51.100.4");
  });

  it("returns unknown when there is no address header", () => {
    expect(clientIp(requestWith({}))).toBe("unknown");
  });
});
