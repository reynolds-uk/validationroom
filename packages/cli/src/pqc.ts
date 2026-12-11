import { describeTls, hostOf, inspectTls, type TlsFacts } from "@validationroom/core";
import { SYMBOLS, type Style } from "./style.js";

// `validationroom pqc <site>`: how a public HTTPS endpoint negotiates
// encryption, post-quantum key exchange first. Needs nothing set up: no
// Supabase, no contract, no AI key. Three ordinary TLS handshakes, the same a
// browser makes; no request is sent.

const LIMITS = [
  "Only the public HTTPS endpoint was checked: not your backend, database connections, tokens or stored data.",
  "If the site runs on a hosting platform or a CDN, this shows their settings, not your own server's.",
  "Offering post-quantum key exchange protects traffic in transit. It doesn't make the whole app resistant to quantum attacks.",
  "This is a test against RFC 10024 at one moment, not a certification.",
];

export function renderPqc(facts: TlsFacts, style: Style): string[] {
  const { pq, lines } = describeTls(facts);
  const headline =
    pq === "ready"
      ? style.green(style.bold("Ready for post-quantum key exchange"))
      : pq === "not_yet"
        ? style.amber(style.bold("Not offering post-quantum key exchange yet"))
        : style.bold("Couldn't tell");
  const out = ["", `  ${style.bold(facts.host)}  ${headline}`, ""];
  for (const line of lines) {
    const mark =
      line.level === "pass"
        ? style.green(SYMBOLS.pass)
        : line.level === "fail"
          ? style.red(SYMBOLS.fail)
          : line.level === "transition"
            ? style.amber(SYMBOLS.warn)
            : style.grey(SYMBOLS.skip);
    out.push(`  ${mark} ${line.text}`);
  }
  out.push("");
  out.push(style.bold("  What this doesn't show"));
  for (const line of LIMITS) {
    out.push(`  ${style.dim("·")} ${line}`);
  }
  out.push("");
  out.push(
    style.dim(
      `  Checked ${facts.checkedAt.slice(0, 16).replace("T", " ")} UTC with OpenSSL ${facts.openssl}.`,
    ),
  );
  out.push(
    style.dim(
      "  To keep checking it in CI, add a tls rule to validationroom.yaml (see validationroom.com/docs).",
    ),
  );
  return out;
}

export async function runPqc(
  argv: string[],
  write: (line: string) => void,
  style: Style,
  inspect: typeof inspectTls = inspectTls,
): Promise<number> {
  const target = argv[1];
  const host = target === undefined ? undefined : hostOf(target);
  if (host === undefined) {
    write("Usage: validationroom pqc <site>, e.g. validationroom pqc example.com");
    return 2;
  }
  write(style.dim(`Checking ${host}…`));
  const facts = await inspect(host);
  for (const line of renderPqc(facts, style)) {
    write(line);
  }
  return facts.reachable ? 0 : 1;
}
