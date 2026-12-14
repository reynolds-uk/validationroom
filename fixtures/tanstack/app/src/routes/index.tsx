import { createFileRoute } from "@tanstack/react-router";
import { openNotes } from "../lib/notes";

export const Route = createFileRoute("/")({
  loader: () => openNotes(),
  component: Home,
});

function Home() {
  const notes = Route.useLoaderData();
  return (
    <ul>
      {notes.map((note) => (
        <li key={note.id}>{note.text}</li>
      ))}
    </ul>
  );
}
