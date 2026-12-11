import { NextResponse } from "next/server";

import { registryDocument } from "@/lib/registry";

/** The first-party plugin registry, as JSON. */
export function GET(): NextResponse {
  return NextResponse.json(registryDocument());
}
