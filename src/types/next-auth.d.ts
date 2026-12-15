import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface User {
    role?: string;
    idleMinutes?: number;
    sid?: string;
  }
  interface Session {
    user: {
      id: string;
      role: string;
      idleMinutes: number;
      sid?: string;
    } & DefaultSession["user"];
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    uid?: string;
    role?: string;
    idleMinutes?: number;
    lastActivity?: number;
    sid?: string;
    authTime?: number;
  }
}
