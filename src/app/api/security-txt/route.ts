import { securityTxt } from "@/lib/security/security-txt";

export const dynamic = "force-dynamic";

/** Servido en /.well-known/security.txt (reescritura en next.config.ts). Público. */
export function GET() {
  const base = process.env.APP_URL || process.env.AUTH_URL || "http://localhost:3000";
  return new Response(securityTxt({ baseUrl: base, contact: process.env.SCA_SECURITY_CONTACT }), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" },
  });
}
