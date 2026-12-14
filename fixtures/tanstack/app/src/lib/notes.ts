import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";

// A fixture with made-up notes. Three server functions, one of each kind the
// server-function test has to tell apart.
const NOTES = [
  { id: 1, owner: "ava", text: "Synthetic note one" },
  { id: 2, owner: "ben", text: "Synthetic note two" },
];

/** Answers anyone: no sign-in check. */
export const openNotes = createServerFn({ method: "GET" }).handler(async () => NOTES);

/** Refuses a caller with no session. */
export const guardedNotes = createServerFn({ method: "GET" }).handler(async () => {
  if (getRequestHeader("authorization") === undefined) {
    throw new Response("Sign in first.", { status: 401 });
  }
  return NOTES;
});

/** Reads its input before anything else, so a call with no input says nothing about sign-in. */
export const saveNote = createServerFn({ method: "POST" }).handler(async (call) => {
  const data = (call as { data?: { text?: unknown } }).data;
  if (typeof data?.text !== "string") {
    throw new Error("A note needs text.");
  }
  return { saved: data.text.length };
});
