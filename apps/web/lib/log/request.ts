/** The caller's address, from the proxy headers Vercel and Supabase set. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded !== null) {
    const first = forwarded.split(",")[0]?.trim();
    if (first !== undefined && first !== "") {
      return first;
    }
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}
