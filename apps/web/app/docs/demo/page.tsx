import type { Metadata } from "next";
import Link from "next/link";

import { DemoVideo } from "@/components/demo-video";

export const metadata: Metadata = {
  title: "See it work",
  description:
    "A small notes app loses its sign-in check, and ValidationRoom says so. Watch a recording, or run it on your machine with npx validationroom demo.",
  alternates: { canonical: "/docs/demo" },
};

export default function DemoPage() {
  return (
    <>
      <h1>See it work</h1>
      <p>
        A small notes app loses the check that keeps strangers from its notes, and ValidationRoom says
        so. This is a recording of a real run, with pauses added so you can read.
      </p>
      <DemoVideo />
      <h2>Run it yourself</h2>
      <p>
        In any folder, run <code>npx validationroom demo</code>. It takes a few seconds and needs Node
        22 or later. It needs no app of yours, no account and no AI key.
      </p>
      <p>
        The app starts from a temporary folder on your machine. The demo takes four lines out of its
        code, asks for the notes as a stranger, shows what came back, and puts the lines back. Then it
        stops the app and removes the folder.
      </p>
      <p>
        To see what a stranger gets from your own app, go to the <Link href="/docs">quick start</Link>.
      </p>
    </>
  );
}
