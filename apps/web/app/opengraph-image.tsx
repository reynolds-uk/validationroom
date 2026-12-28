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
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.08, letterSpacing: -1.5 }}>
            See who can reach what in your app, each time your AI changes it.
          </div>
          <div style={{ fontSize: 30, color: "#a1a1a1" }}>
            Free and open source. Runs on your own machine. validationroom.com
          </div>
        </div>
        {/* One request to a made-up shop, before a change and after it. */}
        <div style={{ display: "flex", gap: 24 }}>
          <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 6, padding: "20px 28px", border: "2px solid #5a5a5a", borderRadius: 12 }}>
            <div style={{ fontSize: 24, color: "#a1a1a1" }}>A stranger asks, before</div>
            <div style={{ fontSize: 32 }}>Please sign in</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 6, padding: "20px 28px", border: "2px solid #e5484d", borderRadius: 12 }}>
            <div style={{ fontSize: 24, color: "#a1a1a1" }}>And after the change</div>
            <div style={{ fontSize: 32 }}>212 customers’ emails</div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
