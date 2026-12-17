import { readFileSync } from "node:fs";
import yaml from "js-yaml";
import { describe, expect, it } from "vitest";

interface ActionStep {
  name?: string;
  uses?: string;
  run?: string;
  shell?: string;
  if?: string;
  env?: Record<string, string>;
}

interface Action {
  runs: { using: string; steps: ActionStep[] };
  inputs: Record<string, { default?: string; description?: string }>;
}

const ACTION = yaml.load(readFileSync(new URL("./action.yml", import.meta.url), "utf-8")) as Action;

function step(name: string): ActionStep {
  const found = ACTION.runs.steps.find((candidate) => candidate.name === name);
  if (found === undefined) {
    throw new Error(`No step named "${name}".`);
  }
  return found;
}

describe("action.yml", () => {
  it("is a composite action", () => {
    expect(ACTION.runs.using).toBe("composite");
  });

  it("takes the documented inputs", () => {
    expect(ACTION.inputs["publish"]?.default).toBe("auto");
    expect(ACTION.inputs["contract"]?.default).toBe("validationroom.yaml");
    expect(ACTION.inputs["app-start-command"]?.default).toBeDefined();
  });

  it("gives every run step a shell", () => {
    for (const entry of ACTION.runs.steps) {
      if (entry.run !== undefined) {
        expect(entry.shell, `${entry.name ?? "unnamed step"} has no shell`).toBe("bash");
      }
    }
  });

  it("signs the receipt in CI", () => {
    const run = step("Verify").run ?? "";
    expect(run).toContain("--sign");
    expect(run).toContain("--target ci");
  });

  it("comments the report only on a pull request", () => {
    const comment = step("Comment the report on the pull request");
    expect(comment.if).toContain("pull_request");
    expect(comment.run).toContain("--body-file .validationroom/report.md");
  });

  it("publishes only from pushes to main, and by default only for public repos", () => {
    const publish = step("Publish the receipt");
    expect(publish.if).toContain("inputs.publish == 'true'");
    expect(publish.if).toContain("inputs.publish == 'auto' && github.event.repository.private == false");
    expect(publish.if).toContain("refs/heads/main");
    expect(publish.if).toContain("github.event_name == 'push'");
    expect(publish.if).toContain("steps.verify.outputs.exit-code == '0'");
    expect(publish.if).toContain("steps.verify.outputs.exit-code == '1'");
  });

  it("keeps failure details out of a receipt it will publish", () => {
    const verify = step("Verify");
    expect(verify.env?.["WILL_PUBLISH"]).toContain("refs/heads/main");
    expect(verify.run).toContain("--public-receipt");
    expect(verify.run).toContain('echo "exit-code=$code" >> "$GITHUB_OUTPUT"');
  });

  it("shows the passport link and badge after publishing", () => {
    const show = step("Show the passport link and badge");
    expect(show.if).toContain("steps.publish.outcome == 'success'");
    expect(show.run).toContain("badge.svg");
  });

  it("fails the job when verify failed", () => {
    const fail = step("Fail on a proven failure");
    expect(fail.if).toContain("steps.verify.outcome == 'failure'");
    expect(fail.run).toContain("exit 1");
  });

  it("gives the app the local service-role key only when asked", () => {
    expect(ACTION.inputs["app-service-role-key"]?.default).toBe("false");
    const start = step("Start the app");
    expect(start.env?.["GIVE_SERVICE_KEY"]).toBe("${{ inputs.app-service-role-key }}");
    expect(start.run).toContain('if [ "$GIVE_SERVICE_KEY" = "true" ]');
  });

  it("keeps the service-role key out of the job's environment", () => {
    const exportStep = step("Export the local Supabase URL and anon key").run ?? "";
    expect(exportStep).not.toContain("SERVICE_ROLE_KEY");
    expect(exportStep).not.toContain("DB_URL");

    const verifyStep = step("Verify");
    expect(verifyStep.run).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(verifyStep.env).not.toHaveProperty("SUPABASE_SERVICE_ROLE_KEY");
  });

  it("starts Supabase only for an app that uses it, so an app without it still runs", () => {
    const detect = step("See whether the app uses Supabase");
    expect(detect.run).toContain('echo "supabase=$uses" >> "$GITHUB_OUTPUT"');
    for (const name of ["Set up the Supabase CLI", "Start Supabase", "Export the local Supabase URL and anon key"]) {
      expect(step(name).if, name).toBe("steps.detect.outputs.supabase == 'true'");
    }
    const verify = step("Verify");
    expect(verify.env?.["USES_SUPABASE"]).toBe("${{ steps.detect.outputs.supabase }}");
    expect(verify.run).toContain('if [ "$USES_SUPABASE" = "true" ]; then');
  });

  it("writes the counts and the mode to the job summary, whatever happened", () => {
    const summary = step("Summarise the run");
    expect(summary.if).toBe("always()");
    expect(summary.run).toContain("GITHUB_STEP_SUMMARY");
    expect(summary.run).toContain("App-only run");
  });

  it("writes the in-toto statement for a run that finished, and uploads it", () => {
    const write = step("Write the result as an in-toto statement");
    expect(write.run).toContain(" export ");
    expect(write.if).toContain("steps.verify.outputs.exit-code == '1'");
    expect(JSON.stringify(step("Upload the receipt"))).toContain("receipt.intoto.json");
  });
});
