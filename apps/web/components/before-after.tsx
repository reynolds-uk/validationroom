// The homepage picture: one request, asked twice. What a stranger gets back
// before a change and after it, then what ValidationRoom says about it. The shop
// and the people in it are made up.

const PEOPLE = [
  ["Priya Shah", "priya@example.com"],
  ["Tom Ellis", "tom@example.com"],
  ["Grace Obi", "grace@example.com"],
] as const;

export function BeforeAfter() {
  return (
    <figure className="vr-ba">
      <p className="vr-ba-ask">
        Someone who isn&rsquo;t signed in asks your shop for its customer list.
      </p>
      <div className="vr-ba-pair">
        <section aria-labelledby="ba-before">
          <h2 id="ba-before">Before your AI&rsquo;s change</h2>
          <div className="vr-ba-answer">
            <p className="vr-ba-big">Please sign in</p>
            <p>The app refuses.</p>
          </div>
        </section>
        <section aria-labelledby="ba-after">
          <h2 id="ba-after">After your AI&rsquo;s change</h2>
          <div className="vr-ba-answer" data-open="true">
            <ul>
              {PEOPLE.map(([name, email]) => (
                <li key={email}>
                  <span>{name}</span>
                  <span>{email}</span>
                </li>
              ))}
            </ul>
            <p>and 209 more customers</p>
          </div>
        </section>
      </div>
      <div className="vr-ba-check">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M5 5l10 10M15 5L5 15" />
        </svg>
        <p>
          <strong>ValidationRoom: the customer list opened up.</strong> It was closed before. You and
          your coding agent are told before it ships.
        </p>
      </div>
      <figcaption>
        An example, on a made-up shop. The app still looks the same to you, because you&rsquo;re
        signed in.
      </figcaption>
    </figure>
  );
}
