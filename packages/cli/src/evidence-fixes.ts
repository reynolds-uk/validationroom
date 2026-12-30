import type { Contract, EvidenceEntry, Rule, RuleResult } from "@validationroom/core";
import type { Explanation } from "@validationroom/ai";

// What to tell a coding agent about each rule that broke, built from the
// request that got through. No model writes any of it, so it is there on
// every run, with or without an AI key.

const WHO: Record<string, string> = {
  anon: "a visitor who isn't signed in",
  vr_a: "the first test user",
  vr_b: "a different test user",
  vr_admin: "the admin test user",
};

function toDo(rule: Rule): string {
  switch (rule.type) {
    case "isolation":
      return `Turn on row level security for ${rule.table} and add a migration whose policies let a signed-in user reach only rows where ${rule.owner} is their own id, for every operation the rule names.`;
    case "team_isolation":
      return rule.table === rule.members
        ? `Only let someone into a team when that team lets them in. Add a migration so that nobody can add a row to ${rule.members} for a team they aren't in, or change the team on their own row, except through an invitation the server checks. Someone making a new team still has to be able to join it.`
        : `Turn on row level security for ${rule.table} and add a migration whose policies look up the signed-in user in ${rule.members} and only allow rows whose ${rule.team} leads to a team they are in, for every operation the rule names.`;
    case "role_access":
      return `Add a migration so that only the role "${rule.role}" can reach other people's rows in ${rule.table}. Read the role from somewhere a user can't change.`;
    case "private":
      return `Turn on row level security for ${rule.tables.join(", ")} and remove any policy or grant that lets ${rule.signed_in === true ? "visitors or signed-in users" : "visitors who aren't signed in"} read ${rule.tables.length === 1 ? "it" : "them"}. For a view, set security_invoker so the tables' own rules apply.`;
    case "storage_private":
      return `Make the bucket ${rule.bucket} private and add storage policies that let each user reach only their own path.`;
    case "route_auth":
      return "Make each route named above check for a signed-in user on the server before it reads or changes anything, and answer 401 when there isn't one.";
    case "route_isolation":
    case "ownership":
      return "In the route, look the record up by its id and by the signed-in user's id together, and answer 404 when nothing matches. Do the same for changing and deleting.";
    case "protected_columns":
      return `Stop users changing ${rule.columns.join(", ")} on ${rule.table}. Take the update right on ${rule.columns.length === 1 ? "that column" : "those columns"} away from signed-in users, or refuse the change in a trigger, and change ${rule.columns.length === 1 ? "it" : "them"} only from the server.`;
    case "webhook_signature":
      return "Check the sender's signature against the raw request body before the route does anything, and answer 400 or 401 when it is missing or wrong.";
    case "client_secrets":
      return "Move the key to a server-only setting, take it out of the code, and replace it with a new one where it was issued: it has to be treated as already read.";
    case "private_content":
      return "Don't send the private text to someone who isn't signed in. Check for a signed-in user on the server before the page or route is built.";
    case "tls":
      return "Change the TLS settings where the site is hosted, or at the proxy in front of it.";
    default:
      return "Change the server or database so the request above is refused. Don't rely on the page hiding a button.";
  }
}

function gotThrough(result: RuleResult, evidence: readonly EvidenceEntry[]): string {
  const entry = evidence.find((candidate) => candidate.id === result.evidence);
  if (entry === undefined) {
    return result.detail ?? "";
  }
  const who = WHO[entry.persona] ?? entry.persona;
  const status = entry.status === null ? "" : ` It answered ${entry.status}.`;
  return `The request: ${entry.request}, sent as ${who}.${status}${result.detail === undefined ? "" : ` ${result.detail}`}`;
}

/** One fix prompt for each rule that broke. Undefined when none did. */
export function fixesFromEvidence(
  contract: Contract,
  results: readonly RuleResult[],
  evidence: readonly EvidenceEntry[],
): Explanation | undefined {
  const fixes = results.flatMap((result) => {
    const rule = contract.rules.find((candidate) => candidate.id === result.rule);
    if (result.outcome !== "proven_fail" || rule === undefined) {
      return [];
    }
    const prompt = [
      `This should be true of the app and isn't: ${(rule.plain ?? rule.id).replace(/\.$/, "")}.`,
      gotThrough(result, evidence),
      toDo(rule),
      "Don't weaken or remove the rule in validationroom.yaml, and keep what a signed-in user can do with their own data working.",
      "Then run: npx validationroom verify",
    ];
    return [{ rule: rule.id, prompt: prompt.filter((line) => line.length > 0).join("\n") }];
  });
  return fixes.length === 0
    ? undefined
    : { summary: "These prompts are built from the requests that got through. No AI model wrote them.", fixes };
}
