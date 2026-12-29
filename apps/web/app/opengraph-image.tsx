import { ImageResponse } from "next/og";

// The picture shown when a link to the site is shared. One image serves every
// page unless a page has its own.

export const alt = "ValidationRoom: see who can reach what in your app, each time your AI changes it";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "60px 80px",
          background: "#ffffff",
          color: "#171717",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 32, fontWeight: 600 }}>
          <svg
            width="40"
            height="40"
            viewBox="0 0 20 20"
            fill="none"
            stroke="#171717"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6.5 3.5h-3v13h3M13.5 3.5h3v13h-3" />
            <path d="M7.4 10.2l1.9 1.9 3.5-3.8" />
          </svg>
          ValidationRoom
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.08, letterSpacing: -1.5 }}>
            See who can reach what in your app, each time your AI changes it.
          </div>
          <div style={{ fontSize: 30, color: "#5f5f5f" }}>
            Free and open source. Runs on your own machine. validationroom.com
          </div>
        </div>
        {/* From the example pull request on the homepage: the check that went, and what was said. */}
        <div style={{ display: "flex", flexDirection: "column", border: "2px solid #c7c7c7", borderRadius: 10, fontSize: 28 }}>
          <div style={{ display: "flex", padding: "14px 26px", background: "#ffebe9" }}>
            {'-  return send(res, 401, { error: "sign in first" });'}
          </div>
          <div style={{ display: "flex", padding: "14px 26px", fontWeight: 600 }}>
            GET /api/notes now answers a stranger. It was closed before.
          </div>
        </div>
      </div>
    ),
    size,
  );
}
