import type { ProbeObservation } from "@validationroom/core";

/** Why a route couldn't be tested, in words a person can act on. */
export function noAnswer(observation: Pick<ProbeObservation, "request" | "error">): string {
  const why = observation.error ?? "no response";
  return /fetch failed|ECONNREFUSED|no response/i.test(why)
    ? `the app didn't answer ${observation.request}. Start it (npm run dev), then verify again`
    : `${observation.request}: ${why}`;
}
