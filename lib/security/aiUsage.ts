import { createHmac } from "crypto";
import { createClient } from "@supabase/supabase-js";
import { getRequestUser } from "@/lib/security/getRequestUser";

// Daily limits for AI calls (translate + explain together), counted per day (UTC) in
// public.ai_usage_daily. Signed-in readers are counted by account, everyone else by IP.
export const DAILY_AI_LIMITS = {
  guest: 50, // no account, our site: per IP
  free: 100, // signed-in Free reader
  pro: 1000, // signed-in Pro reader
  extensionIp: 100, // browser extension: per IP (on top of its 500 per month per device)
};

// Longest texts one request may send (characters)
export const AI_INPUT_LIMITS = {
  word: 100,
  phrase: 300,
  context: 1500,
  paragraph: 5000,
};

// First address in x-forwarded-for is the visitor (Vercel sets this header)
function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") || "unknown";
}

// The IP is personal data: only a keyed hash of it is stored, never the address itself
function hashIp(ip: string): string {
  return createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY || "balaka")
    .update(ip)
    .digest("hex")
    .slice(0, 32);
}

export type DailyLimitResult = { allowed: boolean; limit: number; signedIn: boolean };

// Counts this request and says whether it is still within today's limit.
// If the database can't be reached, the request is allowed (readers are not blocked by our
// outage); the Anthropic monthly spend limit is the safety net for that case.
export async function checkDailyAiLimit(request: Request, fromExtension: boolean): Promise<DailyLimitResult> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    console.error("checkDailyAiLimit: Supabase service config missing, allowing the request");
    return { allowed: true, limit: 0, signedIn: false };
  }
  const admin = createClient(url, serviceKey);

  let key: string;
  let limit: number;
  let signedIn = false;

  const user = fromExtension ? null : await getRequestUser(request);
  if (user) {
    const { data: profile } = await admin.from("profiles").select("plan").eq("id", user.id).maybeSingle();
    key = `user:${user.id}`;
    limit = profile?.plan === "pro" ? DAILY_AI_LIMITS.pro : DAILY_AI_LIMITS.free;
    signedIn = true;
  } else {
    key = `ip:${hashIp(clientIp(request))}`;
    limit = fromExtension ? DAILY_AI_LIMITS.extensionIp : DAILY_AI_LIMITS.guest;
  }

  const { data, error } = await admin.rpc("increment_ai_usage", { p_key: key, p_limit: limit });
  if (error) {
    console.error("checkDailyAiLimit: increment_ai_usage failed, allowing the request:", error.message);
    return { allowed: true, limit, signedIn };
  }
  return { allowed: data === true, limit, signedIn };
}

// Answer for a request over today's limit
export function dailyLimitResponseBody(result: DailyLimitResult) {
  return {
    error: result.signedIn
      ? `You have reached today's limit of ${result.limit} translations. It resets at midnight (UTC).`
      : `You have reached today's limit of ${result.limit} translations. Sign in to get more, or come back tomorrow.`,
    code: "DAILY_LIMIT",
  };
}
