import type { ProbeObservation } from "@validationroom/core";

/** Why a route couldn't be tested, in words a person can act on. */
export function noAnswer(observation: Pick<ProbeObservation, "request" | "error">): string {
  const why = observation.error ?? "no response";
  return /fetch failed|ECONNREFUSED|no response/i.test(why)
    ? "the app wasn't running at the address that was tried, so nothing could be sent to it. Start it, set APP_URL if it uses a port other than 3000, then verify again"
    : `${observation.request}: ${why}`;
}
