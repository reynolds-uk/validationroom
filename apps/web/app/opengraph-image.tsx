import { ImageResponse } from "next/og";

// The picture shown when a link to the site is shared. One image serves every
// page unless a page has its own.

export const alt = "ValidationRoom: find out when your AI leaves your data open to strangers";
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
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", width: 560, fontSize: 64, fontWeight: 700, lineHeight: 1.1, letterSpacing: -1.5 }}>
            Find out when your AI leaves your data open to strangers
          </div>
          {/* What the example app answers a stranger, as on the homepage. */}
          <div style={{ display: "flex", flexDirection: "column", width: 420, border: "2px solid #c7c7c7", borderRadius: 12, overflow: "hidden" }}>
            <div style={{ display: "flex", flexDirection: "column", padding: "26px 30px" }}>
              <div style={{ display: "flex", fontSize: 24 }}>A stranger, before the change</div>
              <div style={{ display: "flex", fontSize: 46, fontWeight: 700 }}>Refused</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", padding: "26px 30px", background: "#c92a2f", color: "#ffffff" }}>
              <div style={{ display: "flex", fontSize: 24 }}>After the change</div>
              <div style={{ display: "flex", fontSize: 46, fontWeight: 700 }}>Gets the notes</div>
            </div>
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 28, color: "#5f5f5f" }}>
          Free and open source. Runs on your own machine. validationroom.com
        </div>
      </div>
    ),
    size,
  );
}
