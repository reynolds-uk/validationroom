// A recording of `npx validationroom demo`, made by scripts/record-demo.py from
// a real run. It loads and plays only when somebody presses play. It has no
// sound, and the label says what happens in it.
export function DemoVideo() {
  return (
    <figure className="vr-file">
      <figcaption>Recording, 26 seconds, no sound</figcaption>
      <video
        controls
        muted
        playsInline
        preload="none"
        poster="/demo.png"
        width={1200}
        height={896}
        aria-label="A recording of the demo. The notes start closed to a stranger. Four lines come out of server.js, and ValidationRoom reports that GET /api/notes now answers with 1 item, where it was closed before. The lines go back, and it is closed again."
      >
        <source src="/demo.mp4" type="video/mp4" />
      </video>
    </figure>
  );
}
