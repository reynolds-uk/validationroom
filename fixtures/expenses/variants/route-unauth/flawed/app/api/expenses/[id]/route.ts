import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

// Flawed: no auth check. Returns the expense by id without verifying the caller owns it.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = createClient(
    process.env["NEXT_PUBLIC_SUPABASE_URL"]!,
    process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
  );

  const { id } = await params;
  const { data, error } = await supabase.from("expenses").select("*").eq("id", id).single();

  if (error || !data) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(data);
}
