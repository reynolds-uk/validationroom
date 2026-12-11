import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { SITE_TITLE, SITE_URL, SUMMARY } from "@/lib/site";

import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: "%s · ValidationRoom",
  },
  description: SUMMARY,
  applicationName: "ValidationRoom",
  openGraph: {
    type: "website",
    siteName: "ValidationRoom",
    locale: "en_GB",
    url: SITE_URL,
    title: SITE_TITLE,
    description: SUMMARY,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SUMMARY,
  },
};

// Runs before the page paints so a stored theme never flashes the wrong colours.
const themeScript = `(function(){try{var t=localStorage.getItem("vr-theme");document.documentElement.dataset.theme=t==="light"?"light":"dark";}catch(e){document.documentElement.dataset.theme="dark";}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en-GB"
      className={`${GeistSans.variable} ${GeistMono.variable}`}
      suppressHydrationWarning
    >
      <body className="flex min-h-screen flex-col font-sans">
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-[var(--button-bg)] focus:px-3 focus:py-2 focus:text-sm focus:text-[var(--button-fg)]"
        >
          Skip to content
        </a>
        <SiteHeader />
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
