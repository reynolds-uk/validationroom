import { describe, expect, it, vi } from "vitest";
import type {
  AppModel,
  PersonaClient,
  ProbeCase,
  ProbeContext,
  ProbeObservation,
  RestResult,
  Rule,
  StorageClient,
} from "@validationroom/core";
import { supabaseStoragePlugin } from "./index.js";

const MODEL: AppModel = {
  tables: [],
  storage_buckets: [{ id: "receipts", name: "receipts", public: false }],
  auth: { anon_key_enabled: true },
  api_routes: [],
};

const RULE: Rule = {
  id: "receipts-bucket",
  type: "storage_private",
  bucket: "receipts",
  owner_path: "{uid}/*",
};

interface StorageCall {
  persona: string;
  operation: string;
  bucket: string;
  path: string;
  body?: string;
}

interface Script {
  list?: RestResult;
  upload?: RestResult;
  download?: RestResult;
  downloadPublic?: RestResult;
}

function client(name: string, userId: string, calls: StorageCall[], script: Script): PersonaClient {
  const storage: StorageClient = {
    download(bucket, path) {
      calls.push({ persona: name, operation: "download", bucket, path });
      return Promise.resolve(script.download ?? { status: 400, body: "" });
    },
    downloadPublic(bucket, path) {
      calls.push({ persona: name, operation: "downloadPublic", bucket, path });
      return Promise.resolve(script.downloadPublic ?? { status: 400, body: "" });
    },
    list(bucket, prefix) {
      calls.push({ persona: name, operation: "list", bucket, path: prefix ?? "" });
      return Promise.resolve(script.list ?? { status: 200, body: [] });
    },
    upload(bucket, path, body) {
      calls.push({ persona: name, operation: "upload", bucket, path, body });
      return Promise.resolve(script.upload ?? { status: 400, body: {} });
    },
    remove(bucket, path) {
      calls.push({ persona: name, operation: "remove", bucket, path });
      return Promise.resolve({ status: 200, body: {} });
    },
  };

  return {
    name,
    userId,
    role: name === "anon" ? "anon" : "authenticated",
    rest: vi.fn(async () => ({ status: 200, body: [] })),
    storage,
  };
}

function contextWith(scripts: Record<string, Script>) {
  const calls: StorageCall[] = [];
  const context: ProbeContext = {
    personas: {
      vr_a: client("vr_a", "user-a", calls, scripts["vr_a"] ?? {}),
      vr_b: client("vr_b", "user-b", calls, scripts["vr_b"] ?? {}),
      vr_admin: client("vr_admin", "user-admin", calls, scripts["vr_admin"] ?? {}),
    },
    anon: client("anon", "", calls, scripts["anon"] ?? {}),
    http: {
      baseUrl: "http://127.0.0.1:3000/",
      as: () => context.http,
      request: vi.fn(async () => ({ status: 200, headers: {}, body: "" })),
    },
  };
  return { context, calls };
}

function seedCase(id: string): ProbeCase {
  const found = supabaseStoragePlugin
    .plan(RULE, MODEL, [])
    .find((probeCase) => probeCase.id === id);
  if (found === undefined) {
    throw new Error(`plan did not include ${id}`);
  }
  return found;
}

function observation(operation: string, fields: Partial<ProbeObservation> = {}): ProbeObservation {
  return {
    case: `storage:${operation}:vr_a->vr_b`,
    persona: "vr_a",
    operation,
    request: `${operation} receipts`,
    status: 200,
    fingerprint: { type: "array", items: 0 },
    markers: [],
    count: 0,
    ...fields,
  };
}

describe("plan", () => {
  it("covers each persona pair and anon, including anon upload", () => {
    const cases = supabaseStoragePlugin.plan(RULE, MODEL, []);
    const ids = cases.map((probeCase) => probeCase.id);

    expect(cases).toHaveLength(24);
    expect(cases.some((probeCase) => probeCase.persona === "vr_admin")).toBe(false);
    expect(ids).toContain("storage:download:vr_a->vr_b");
    expect(ids).toContain("storage:upload:vr_a->vr_b");
    expect(ids).toContain("storage:public-download:anon->vr_b");
    expect(ids).toContain("storage:upload:anon->vr_a");
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("plans a missing bucket as a case that fails to test", () => {
    const cases = supabaseStoragePlugin.plan({ ...RULE, bucket: "missing" }, MODEL, []);

    expect(cases).toHaveLength(1);
    expect(cases[0]?.id).toBe("storage:missing");
    expect(JSON.stringify(cases[0]?.params)).toContain("was not found");
  });

  it("returns no cases for another rule type", () => {
    expect(
      supabaseStoragePlugin.plan(
        { id: "x", type: "private", tables: ["public.expenses"] },
        MODEL,
        [],
      ),
    ).toEqual([]);
  });
});

describe("run", () => {
  it("lists the target's folder from the target's user id", async () => {
    const { context, calls } = contextWith({
      vr_a: { list: { status: 200, body: [] } },
      vr_b: { list: { status: 200, body: [{ name: "file.txt" }] } },
    });

    const result = await supabaseStoragePlugin.run(seedCase("storage:list:vr_a->vr_b"), context);

    const actorCall = calls.find((call) => call.persona === "vr_a" && call.operation === "list");
    expect(actorCall?.path).toBe("user-b/");
    expect(result.count).toBe(0);
  });

  it("downloads the seeded object at the target's path", async () => {
    const { context, calls } = contextWith({
      vr_a: { download: { status: 400, body: "denied" } },
      vr_b: { list: { status: 200, body: [{ name: "file.txt" }] } },
    });

    await supabaseStoragePlugin.run(seedCase("storage:download:vr_a->vr_b"), context);

    const actorCall = calls.find(
      (call) => call.persona === "vr_a" && call.operation === "download",
    );
    expect(actorCall?.path).toBe("user-b/file.txt");
  });

  it("uploads into the target's folder and cleans up through the target", async () => {
    const { context, calls } = contextWith({
      vr_a: { upload: { status: 200, body: { Key: "ok" } } },
    });

    const result = await supabaseStoragePlugin.run(seedCase("storage:upload:vr_a->vr_b"), context);

    const uploadCall = calls.find((call) => call.persona === "vr_a" && call.operation === "upload");
    const removeCall = calls.find((call) => call.persona === "vr_b" && call.operation === "remove");
    expect(uploadCall?.path).toMatch(/^user-b\/vr-probe-/);
    expect(removeCall?.path).toBe(uploadCall?.path);
    expect(result.effect).toBe("created");
  });

  it("downloads publicly through the anon client", async () => {
    const { context, calls } = contextWith({
      anon: { downloadPublic: { status: 200, body: "VR-PROBE" } },
      vr_a: { list: { status: 200, body: [{ name: "file.txt" }] } },
    });

    const result = await supabaseStoragePlugin.run(
      seedCase("storage:public-download:anon->vr_a"),
      context,
    );

    const publicCall = calls.find((call) => call.operation === "downloadPublic");
    expect(publicCall?.persona).toBe("anon");
    expect(publicCall?.path).toBe("user-a/file.txt");
    expect(result.count).toBe(1);
  });

  it("fails to test a missing bucket", async () => {
    const missing = supabaseStoragePlugin.plan({ ...RULE, bucket: "missing" }, MODEL, [])[0];
    const { context } = contextWith({});
    const result = await supabaseStoragePlugin.run(missing as ProbeCase, context);

    expect(result.status).toBeNull();
    expect(result.error).toContain("was not found");
  });
});

describe("judge", () => {
  it("proves a list leak", () => {
    const judgement = supabaseStoragePlugin.judge(RULE, [
      observation("list", { count: 1, markers: ["VR-run-B"] }),
    ]);

    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.evidence_case).toBe("storage:list:vr_a->vr_b");
  });

  it("proves an upload leak", () => {
    expect(
      supabaseStoragePlugin.judge(RULE, [observation("upload", { effect: "created" })]).outcome,
    ).toBe("proven_fail");
  });

  it("proves a public download leak", () => {
    expect(
      supabaseStoragePlugin.judge(RULE, [
        observation("public-download", { persona: "anon", count: 1 }),
      ]).outcome,
    ).toBe("proven_fail");
  });

  it("does not reproduce when every attempt was denied", () => {
    const judgement = supabaseStoragePlugin.judge(RULE, [
      observation("list", { status: 200, count: 0 }),
      observation("download", { status: 400, count: 0 }),
      observation("upload", { status: 400, effect: "none" }),
    ]);

    expect(judgement.outcome).toBe("not_reproduced");
  });

  it("marks an errored probe as not_tested", () => {
    const judgement = supabaseStoragePlugin.judge(RULE, [
      observation("download", { status: null, error: "timeout" }),
    ]);

    expect(judgement.outcome).toBe("not_tested");
  });

  it("does not test an empty observation list", () => {
    expect(supabaseStoragePlugin.judge(RULE, []).outcome).toBe("not_tested");
  });

  it("only judges storage_private rules", () => {
    expect(
      supabaseStoragePlugin.judge({ ...RULE, type: "private", tables: ["x"] } as Rule, []).outcome,
    ).toBe("not_tested");
  });
});
