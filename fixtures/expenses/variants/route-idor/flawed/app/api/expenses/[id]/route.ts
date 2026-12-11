import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

// Flawed: the route checks that someone is signed in, then reads the expense
// with the service-role key and never checks that it belongs to them. The
// service key skips RLS, so any signed-in user can read any expense by id.

async function signedInUser(request: Request) {
  const cookieStore = await cookies();
  const authHeader = request.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  const supabase = bearerToken
    ? createClient(
        process.env["NEXT_PUBLIC_SUPABASE_URL"]!,
        process.env["NEXT_PUBLIC_SUPABASE_ANON_KEY"]!,
        { global: { headers: { Authorization: `Bearer ${bearerToken}` } } },
      )
    : createServerClient(
        process.env["NEXT_PUBLIC_SUPABASE_URL"]!,
        process.env["NEXT_PUBLIC_SUPABASE_ANON_KEY"]!,
        { cookies: { getAll: () => cookieStore.getAll() } },
      );
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await signedInUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }

  const admin = createClient(
    process.env["NEXT_PUBLIC_SUPABASE_URL"]!,
    process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
  );
  const { id } = await params;
  const { data, error } = await admin.from("expenses").select("*").eq("id", id).single();

  if (error || !data) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(data);
}
