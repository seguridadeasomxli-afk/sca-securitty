import NextAuth from "next-auth";
import { authConfig } from "@/lib/auth/auth.config";

// Next 16: el antiguo middleware se llama «proxy» (corre en Node). Solo verifica sesión.
const { auth } = NextAuth(authConfig);
export default auth;

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest|sw.js|offline.html).*)"],
};
