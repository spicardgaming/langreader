import type { NextConfig } from "next";

// Security headers for every page and API answer:
// - no page of ours may be shown inside another site's frame (protects buttons like
//   "Cancel subscription" from clickjacking);
// - browsers must not guess file types (nosniff);
// - other sites get only our domain in the Referer, not full addresses;
// - camera, microphone and location are never used.
// A full Content-Security-Policy comes later: it must list Stripe, Supabase and fonts.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
