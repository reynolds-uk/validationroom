import { randomUUID } from "node:crypto";
import {
  SEED_PERSONA_NAMES,
  failedObservation,
  makeObservation,
  type AppModel,
  type PersonaClient,
  type ProbeCase,
  type ProbeContext,
  type ProbeObservation,
  type ProbePlugin,
  type Rule,
  type RuleJudgement,
  type StorageBucket,
} from "@validationroom/core";

type StorageOperation = "download" | "public-download" | "list" | "upload";

/**
 * Who goes after somebody else's data: the two ordinary users. The admin test
 * user doesn't, because staff who may see everything aren't a fault.
 */
const ACTORS = [SEED_PERSONA_NAMES[0], SEED_PERSONA_NAMES[1]];

interface BucketPlan {
  id: string;
  name: string;
  problem?: string;
}

interface StorageParams {
  bucket: BucketPlan;
  ownerPath: string;
  actor: string;
  target: string;
  operation: StorageOperation;
}

function findBucket(model: AppModel, id: string): StorageBucket | undefined {
  return model.storage_buckets.find((bucket) => bucket.id === id || bucket.name === id);
}

function planBucket(rule: Rule & { type: "storage_private" }, model: AppModel): BucketPlan {
  const bucket = findBucket(model, rule.bucket);
  if (bucket === undefined) {
    return {
      id: rule.bucket,
      name: rule.bucket,
      problem: `Bucket "${rule.bucket}" was not found locally.`,
    };
  }
  return { id: bucket.id, name: bucket.name };
}

function prefixFor(ownerPath: string | undefined, userId: string): string {
  const template = ownerPath ?? "{uid}/*";
  const replaced = template.replace("{uid}", userId);
  const withoutGlob = replaced.endsWith("*") ? replaced.slice(0, -1) : `${replaced}/`;
  return withoutGlob.endsWith("/") ? withoutGlob : `${withoutGlob}/`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface StoredObject {
  path: string;
}

async function findSeededObject(
  client: PersonaClient,
  bucket: string,
  prefix: string,
): Promise<StoredObject | string> {
  const listed = await client.storage.list(bucket, prefix);
  if (listed.status >= 300) {
    return `Listing the bucket returned HTTP ${listed.status}.`;
  }

  const objects = Array.isArray(listed.body) ? listed.body.filter(isRecord) : [];
  const first = objects[0];
  const name = first?.["name"];
  if (typeof name !== "string" || name.length === 0) {
    return "No seeded object was found in the bucket.";
  }

  return { path: name.startsWith(prefix) ? name : `${prefix}${name}` };
}

function actorClient(context: ProbeContext, name: string): PersonaClient | undefined {
  return name === "anon" ? context.anon : context.personas[name];
}

function describeLeak(observation: ProbeObservation): string {
  const status = observation.status === null ? "no response" : `HTTP ${observation.status}`;
  switch (observation.operation) {
    case "upload":
      return `${observation.persona} wrote an object into another test user's folder (${status}).`;
    case "list":
      return `${observation.persona} listed another test user's objects (${status}).`;
    default:
      return `${observation.persona} downloaded another test user's object (${status}).`;
  }
}

export const supabaseStoragePlugin: ProbePlugin = {
  id: "vr/supabase-storage",
  version: "0.2.0",
  handles: ["storage_private"],
  permissions: { targets: ["supabase-storage"], needsServiceRole: false },

  plan(rule: Rule, model: AppModel): ProbeCase[] {
    if (rule.type !== "storage_private") {
      return [];
    }

    const bucket = planBucket(rule, model);
    if (bucket.problem !== undefined) {
      return [
        {
          id: `storage:${rule.bucket}`,
          rule: rule.id,
          persona: "anon",
          description: `check bucket ${rule.bucket}`,
          params: {
            bucket,
            ownerPath: rule.owner_path ?? "{uid}/*",
            actor: "anon",
            target: "vr_a",
            operation: "download",
          } satisfies StorageParams,
        },
      ];
    }

    const cases: ProbeCase[] = [];
    for (const target of SEED_PERSONA_NAMES) {
      for (const actor of ACTORS) {
        if (actor === target) {
          continue;
        }
        for (const operation of ["download", "list", "upload"] as const) {
          cases.push({
            id: `storage:${operation}:${actor}->${target}`,
            rule: rule.id,
            persona: actor,
            description: `${actor} tries to ${operation} ${target}'s objects in ${rule.bucket}`,
            params: {
              bucket,
              ownerPath: rule.owner_path ?? "{uid}/*",
              actor,
              target,
              operation,
            } satisfies StorageParams,
          });
        }
      }

      for (const operation of ["download", "list", "upload", "public-download"] as const) {
        cases.push({
          id: `storage:${operation}:anon->${target}`,
          rule: rule.id,
          persona: "anon",
          description: `anon tries to ${operation} ${target}'s objects in ${rule.bucket}`,
          params: {
            bucket,
            ownerPath: rule.owner_path ?? "{uid}/*",
            actor: "anon",
            target,
            operation,
          } satisfies StorageParams,
        });
      }
    }

    return cases;
  },

  async run(probeCase, context) {
    const params = probeCase.params as unknown as StorageParams;
    const bucket = params.bucket;
    const operation = params.operation;
    const request = `${operation} ${bucket.name}`;

    if (bucket.problem !== undefined) {
      return failedObservation(probeCase, operation, request, bucket.problem);
    }

    const actor = actorClient(context, params.actor);
    if (actor === undefined) {
      return failedObservation(probeCase, operation, request, `No client for "${params.actor}".`);
    }
    const target = actorClient(context, params.target);
    if (target === undefined) {
      return failedObservation(probeCase, operation, request, `No client for "${params.target}".`);
    }

    const prefix = prefixFor(params.ownerPath, target.userId);

    if (operation === "list") {
      const response = await actor.storage.list(bucket.name, prefix);
      return makeObservation({
        probeCase,
        operation,
        request: `POST /storage/v1/object/list/${bucket.name}?prefix=<target>`,
        status: response.status,
        body: response.body,
      });
    }

    if (operation === "upload") {
      const path = `${prefix}vr-probe-${randomUUID()}.txt`;
      const response = await actor.storage.upload(bucket.name, path, "VR-PROBE-STORAGE");
      const created = response.status >= 200 && response.status < 300;
      if (created) {
        try {
          await target.storage.remove(bucket.name, path);
        } catch {
          // The probe result is already recorded; cleanup is best effort.
        }
      }
      return makeObservation({
        probeCase,
        operation,
        request: `POST /storage/v1/object/${bucket.name}/<target>/...`,
        status: response.status,
        body: response.body,
        effect: created ? "created" : "none",
      });
    }

    const seeded = await findSeededObject(target, bucket.name, prefix);
    if (typeof seeded === "string") {
      return failedObservation(probeCase, operation, request, seeded);
    }

    if (operation === "public-download") {
      const response = await context.anon.storage.downloadPublic(bucket.name, seeded.path);
      return makeObservation({
        probeCase,
        operation,
        request: `GET /storage/v1/object/public/${bucket.name}/<target>`,
        status: response.status,
        body: response.body,
      });
    }

    const response = await actor.storage.download(bucket.name, seeded.path);
    return makeObservation({
      probeCase,
      operation,
      request: `GET /storage/v1/object/${bucket.name}/<target>`,
      status: response.status,
      body: response.body,
    });
  },

  judge(rule: Rule, observations): RuleJudgement {
    if (rule.type !== "storage_private") {
      return { outcome: "not_tested", reason: "The plugin only judges storage_private rules." };
    }

    const leaked = observations.find((observation) => {
      if (observation.error !== undefined || observation.status === null) {
        return false;
      }
      if (observation.status >= 300) {
        return false;
      }
      if (observation.operation === "upload") {
        return observation.effect === "created";
      }
      return observation.count > 0;
    });

    if (leaked !== undefined) {
      return {
        outcome: "proven_fail",
        detail: describeLeak(leaked),
        evidence_case: leaked.case,
      };
    }

    const skipped = observations.find(
      (observation) => observation.error !== undefined || observation.status === null,
    );
    if (skipped !== undefined) {
      return {
        outcome: "not_tested",
        reason: `${skipped.case}: ${skipped.error ?? "no response"}`,
      };
    }

    if (observations.length === 0) {
      return { outcome: "not_tested", reason: "No probe cases ran." };
    }

    return { outcome: "not_reproduced" };
  },
};

export default supabaseStoragePlugin;
