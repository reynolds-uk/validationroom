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
          padding: "72px 80px",
          background: "#000000",
          color: "#ededed",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 32, fontWeight: 600 }}>
          <svg
            width="40"
            height="40"
            viewBox="0 0 20 20"
            fill="none"
            stroke="#ededed"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6.5 3.5h-3v13h3M13.5 3.5h3v13h-3" />
            <path d="M7.4 10.2l1.9 1.9 3.5-3.8" />
          </svg>
          ValidationRoom
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          <div style={{ fontSize: 68, fontWeight: 700, lineHeight: 1.08, letterSpacing: -1.5 }}>
            See who can reach what in your app, each time your AI changes it.
          </div>
          <div style={{ fontSize: 30, color: "#a1a1a1" }}>
            Free and open source. Runs on your own machine. validationroom.com
          </div>
        </div>
        {/* The access map as a floor plan: two requests stop at the wall, one goes through. */}
        <svg width="1040" height="120" viewBox="0 0 1040 120" fill="none">
          <path d="M0 20h700M0 60h700" stroke="#5a5a5a" strokeWidth="3" />
          <path d="M703 0v84M703 116v4" stroke="#ededed" strokeWidth="8" />
          <path d="M0 100h1040" stroke="#e5484d" strokeWidth="6" />
        </svg>
      </div>
    ),
    size,
  );
}
