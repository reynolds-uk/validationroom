import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

function supabaseForRequest(request: Request, cookieStore: Awaited<ReturnType<typeof cookies>>) {
  const authHeader = request.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;

  if (bearerToken) {
    return createClient(
      process.env["NEXT_PUBLIC_SUPABASE_URL"]!,
      process.env["NEXT_PUBLIC_SUPABASE_ANON_KEY"]!,
      { global: { headers: { Authorization: `Bearer ${bearerToken}` } } },
    );
  }

  return createServerClient(
    process.env["NEXT_PUBLIC_SUPABASE_URL"]!,
    process.env["NEXT_PUBLIC_SUPABASE_ANON_KEY"]!,
    { cookies: { getAll() { return cookieStore.getAll(); } } },
  );
}

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const supabase = supabaseForRequest(request, cookieStore);

  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }

  const body = (await request.json()) as { amount: number; description: string };

  const { data, error } = await supabase
    .from("expenses")
    .insert({ user_id: user.id, amount: body.amount, description: body.description })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data, { status: 201 });
}
