import { describe, expect, it } from "vitest";
import { contentTypeFor } from "./index.js";

describe("contentTypeFor", () => {
  it("uploads text where the bucket takes anything, or text", () => {
    expect(contentTypeFor(null)).toBe("text/plain; charset=utf-8");
    expect(contentTypeFor([])).toBe("text/plain; charset=utf-8");
    expect(contentTypeFor(["", 3])).toBe("text/plain; charset=utf-8");
    expect(contentTypeFor(["image/png", "text/plain"])).toBe("text/plain");
    expect(contentTypeFor(["*/*"])).toBe("text/plain");
    expect(contentTypeFor(["TEXT/*"])).toBe("text/plain");
  });

  it("uses a type the bucket accepts when it only takes some", () => {
    expect(contentTypeFor(["image/jpeg", "image/png"])).toBe("image/jpeg");
    expect(contentTypeFor(["image/*"])).toBe("image/png");
    expect(contentTypeFor(["video/*"])).toBe("video/mp4");
    expect(contentTypeFor(["audio/*"])).toBe("audio/mpeg");
    expect(contentTypeFor(["application/*"])).toBe("application/octet-stream");
    expect(contentTypeFor(["font/*"])).toBe("font/octet-stream");
    expect(contentTypeFor([" application/pdf "])).toBe("application/pdf");
  });
});
