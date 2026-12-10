import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "ValidationRoom",
  description:
    "Independently verify that your app behaves the way you intended, with a signed receipt anyone can check.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
