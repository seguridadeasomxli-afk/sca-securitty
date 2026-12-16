import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig } from "./auth.config";
import { authenticateCredentials, LoginError } from "./login";
import { log } from "@/lib/log";

class LoginFailed extends CredentialsSignin {
  constructor(code: string) {
    super();
    this.code = code;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  logger: {
    // Las credenciales inválidas ya quedan en la bitácora de auditoría; no se imprimen como error
    error(error) {
      if ((error as { type?: string }).type === "CredentialsSignin") return;
      log.error("auth.error", { err: error });
    },
  },
  providers: [
    Credentials({
      credentials: { username: {}, password: {}, totp: {}, recovery: {}, webauthn: {}, challengeId: {}, deviceId: {}, deviceChallengeId: {}, deviceSignature: {} },
      async authorize(raw, request) {
        try {
          return await authenticateCredentials(raw, request.headers);
        } catch (err) {
          if (err instanceof LoginError) throw new LoginFailed(err.methods.length ? `${err.code}:${err.methods.join(",")}` : err.code);
          throw err;
        }
      },
    }),
  ],
});
