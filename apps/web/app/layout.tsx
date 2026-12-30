import { GeistMono } from "geist/font/mono";
import type { Metadata } from "next";
import localFont from "next/font/local";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { SITE_TITLE, SITE_URL, SHARE_TEXT, SUMMARY } from "@/lib/site";

import "./globals.css";

// Fira Sans, kept in the repository so a build needs nothing from anywhere else.
const firaSans = localFont({
  src: [
    { path: "./fonts/FiraSans-Regular.woff", weight: "400" },
    { path: "./fonts/FiraSans-Medium.woff", weight: "500" },
    { path: "./fonts/FiraSans-SemiBold.woff", weight: "600" },
  ],
  variable: "--font-fira-sans",
  display: "swap",
});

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
    description: SHARE_TEXT,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SHARE_TEXT,
  },
};

// Runs before the page paints so a stored theme never flashes the wrong colours.
const themeScript = `(function(){var d=document.documentElement,t=null;try{t=localStorage.getItem("vr-theme");}catch(e){}if(t!=="light"&&t!=="dark"){t=window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}d.dataset.theme=t;})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en-GB"
      className={`${firaSans.variable} ${GeistMono.variable}`}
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
