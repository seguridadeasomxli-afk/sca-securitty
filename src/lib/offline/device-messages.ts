/**
 * Textos que firma la tableta registrada (compartidos entre navegador y servidor, D-S15).
 * Incluyen un prefijo de propósito para que una firma no sirva en otro contexto.
 */
export function deviceLoginMessage(deviceId: string, challengeId: string, challenge: string): string {
  return `sca-device-login\n${deviceId}\n${challengeId}\n${challenge}`;
}

export function signedRequestMessage(deviceId: string, ts: string, method: string, path: string, body: string): string {
  return `sca-device-request\n${deviceId}\n${ts}\n${method.toUpperCase()}\n${path}\n${body}`;
}

/** AAD de cada elemento cifrado de la cola: enlaza el cifrado con sus metadatos visibles. */
export function queueItemAad(i: { id: string; userId: string; kind: string; capturedAt: string }): string {
  return `sca-queue\n${i.id}\n${i.userId}\n${i.kind}\n${i.capturedAt}`;
}
