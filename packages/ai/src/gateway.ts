import { createGateway, generateObject, generateText, jsonSchema } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import type { AiConfig } from "./config.js";
import type { ModelClient, ModelRequest, ModelResponse, ModelSpec, ModelUsage } from "./model.js";

function readUsage(usage: {
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
}): ModelUsage {
  return { inputTokens: usage.inputTokens ?? 0, outputTokens: usage.outputTokens ?? 0 };
}

/**
 * Uses the AI Gateway when its key is set (one key, every vendor), otherwise a
 * direct provider key. The model string is a provider model id; the gateway
 * wants `vendor/model`.
 */
export function resolveLanguageModel(spec: ModelSpec, config: AiConfig): LanguageModel {
  if (config.gatewayApiKey !== undefined) {
    return createGateway({ apiKey: config.gatewayApiKey })(`${spec.vendor}/${spec.model}`);
  }

  const key = config.vendorKeys[spec.vendor];
  if (key === undefined) {
    throw new Error(`No API key for ${spec.vendor}. Set AI_GATEWAY_API_KEY or the vendor key.`);
  }

  switch (spec.vendor) {
    case "anthropic":
      return createAnthropic({ apiKey: key })(spec.model);
    case "openai":
      return createOpenAI({ apiKey: key })(spec.model);
    case "google":
      return createGoogleGenerativeAI({ apiKey: key })(spec.model);
  }
}

/**
 * The AI SDK wrapper. Structured requests use `generateObject` with a JSON
 * schema; everything else is plain text. Prompt caching is the file cache in
 * cache.ts, so it works the same for every vendor.
 */
export function aiSdkClientForModel(spec: ModelSpec, model: LanguageModel): ModelClient {
  return {
    spec,
    async generate(request: ModelRequest): Promise<ModelResponse> {
      if (request.schema !== undefined) {
        const result = await generateObject({
          model,
          system: request.system,
          prompt: request.prompt,
          schema: jsonSchema(request.schema),
          maxRetries: 1,
        });
        return { text: JSON.stringify(result.object), usage: readUsage(result.usage) };
      }

      const result = await generateText({
        model,
        system: request.system,
        prompt: request.prompt,
        maxRetries: 1,
      });
      return { text: result.text, usage: readUsage(result.usage) };
    },
  };
}

export function createAiSdkClient(spec: ModelSpec, config: AiConfig): ModelClient {
  return aiSdkClientForModel(spec, resolveLanguageModel(spec, config));
}

/** One client per configured vendor, in a stable order. */
export function createAiClients(config: AiConfig): ModelClient[] {
  return config.vendors.map((vendor) =>
    createAiSdkClient({ vendor, model: config.models[vendor] }, config),
  );
}
