import { ImageResponse } from "next/og";

// The picture shown when a link to the site is shared. One image serves every
// page unless a page has its own.

export const alt = "ValidationRoom: check that your app's users can't see each other's data";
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
          background: "#0a0a0a",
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
            Check that your app&rsquo;s users can&rsquo;t see each other&rsquo;s data.
          </div>
          <div style={{ fontSize: 30, color: "#a1a1a1" }}>
            Free, open-source tests for Next.js and Supabase apps built with AI tools.
          </div>
        </div>
        <div style={{ fontSize: 26, color: "#a1a1a1" }}>validationroom.com</div>
      </div>
    ),
    size,
  );
}
