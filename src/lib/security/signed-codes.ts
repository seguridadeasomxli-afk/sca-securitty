import { createHmac, timingSafeEqual } from "node:crypto";
import { deriveKey } from "@/lib/keys";

/**
 * Códigos QR firmados (SEC-023, D-S24). La firma (HMAC-SHA256 truncado a 128 bits, llave
 * propia por propósito) impide fabricar un QR válido con solo leer la BD o adivinar el
 * formato; la validez real (estado, horario, versión del gafete) se verifica siempre en línea.
 *
 * - Cita:   `SCA-VISITA:<token>.<firma>`; la firma cubre token, sitio y fin de la cita.
 * - Gafete: `SCA-GAFETE:<employeeId>.<versión>.<firma>`; reemitir sube la versión y el
 *   gafete anterior deja de valer.
 */

const SIG_BYTES = 16;

function mac(purpose: "visit-qr/v1" | "badge-qr/v1", data: string): string {
  return createHmac("sha256", deriveKey(purpose)).update(data).digest().subarray(0, SIG_BYTES).toString("base64url");
}

function sameSig(a: string, b: string): boolean {
  const x = Buffer.from(a, "base64url");
  const y = Buffer.from(b, "base64url");
  return x.length === SIG_BYTES && y.length === SIG_BYTES && timingSafeEqual(x, y);
}

export interface VisitSigFields {
  qrToken: string;
  siteId: string;
  scheduledEnd: Date;
}

const visitData = (v: VisitSigFields) => `visit:${v.qrToken}:${v.siteId}:${Math.floor(v.scheduledEnd.getTime() / 1000)}`;

export function visitQrSignature(v: VisitSigFields): string {
  return mac("visit-qr/v1", visitData(v));
}

/** Contenido del QR de la cita. */
export function signedVisitQr(v: VisitSigFields): string {
  return `SCA-VISITA:${v.qrToken}.${visitQrSignature(v)}`;
}

export function verifyVisitSignature(v: VisitSigFields, sig: string): boolean {
  return sameSig(visitQrSignature(v), sig);
}

const badgeData = (employeeId: string, version: number) => `badge:${employeeId}:${version}`;

export function badgeQr(employeeId: string, version: number): string {
  return `SCA-GAFETE:${employeeId}.${version}.${mac("badge-qr/v1", badgeData(employeeId, version))}`;
}

export interface ParsedBadge {
  employeeId: string;
  version: number;
  sig: string;
}

/** Interpreta un QR de gafete firmado (sin verificar). `null` si no tiene el formato. */
export function parseBadgeQr(raw: string): ParsedBadge | null {
  const m = /^SCA-GAFETE:([A-Za-z0-9_-]{4,40})\.(\d{1,6})\.([A-Za-z0-9_-]{22})$/.exec(raw.trim());
  return m ? { employeeId: m[1]!, version: Number(m[2]), sig: m[3]! } : null;
}

export function verifyBadgeSignature(b: ParsedBadge): boolean {
  return sameSig(mac("badge-qr/v1", badgeData(b.employeeId, b.version)), b.sig);
}
