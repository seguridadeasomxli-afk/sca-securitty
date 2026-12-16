/**
 * Contenido de /.well-known/security.txt (RFC 9116) — SEC-026, D-S23. `Expires` se calcula a
 * un año de la petición para que nunca quede vencido; el contacto lo define el cliente
 * (`SCA_SECURITY_CONTACT`, correo o URL).
 */
export function securityTxt(opts: { baseUrl: string; contact?: string; now?: Date }): string {
  const now = opts.now ?? new Date();
  const base = opts.baseUrl.replace(/\/$/, "");
  const raw = opts.contact?.trim() || `mailto:seguridad@${new URL(base).hostname}`;
  const contact = /^(mailto:|https:\/\/)/.test(raw) ? raw : raw.includes("@") ? `mailto:${raw}` : `https://${raw}`;
  const expires = new Date(now.getTime() + 365 * 24 * 60 * 60_000);
  expires.setUTCHours(0, 0, 0, 0);
  return [
    `Contact: ${contact}`,
    `Expires: ${expires.toISOString().replace(".000Z", "Z")}`,
    "Preferred-Languages: es, en",
    `Canonical: ${base}/.well-known/security.txt`,
    `Policy: ${base}/divulgacion`,
    "",
  ].join("\n");
}
