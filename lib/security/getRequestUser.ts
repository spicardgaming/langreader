import { createClient, type User } from "@supabase/supabase-js";

// Returns the signed-in user who sent the request, from the "Authorization: Bearer <token>" header
// (the Supabase session token), or null. API routes take the user id from here, never from the
// request body: a body can name anyone's id.
export async function getRequestUser(request: Request): Promise<User | null> {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  if (!token) return null;

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}
