/**
 * Configuración del cliente S3. Sin S3_ACCESS_KEY usa la cadena de credenciales del SDK
 * (rol de tarea ECS / perfil de instancia), así en AWS no hay llaves estáticas que rotar.
 * Estilo de ruta por defecto (MinIO y compatibles); S3_FORCE_PATH_STYLE=false para AWS.
 */
export function s3ClientConfig(env: Record<string, string | undefined>) {
  const accessKeyId = env.S3_ACCESS_KEY?.trim();
  return {
    endpoint: env.S3_ENDPOINT?.trim() || undefined,
    region: env.S3_REGION?.trim() || "us-east-1",
    forcePathStyle: env.S3_FORCE_PATH_STYLE?.trim() !== "false",
    ...(accessKeyId ? { credentials: { accessKeyId, secretAccessKey: env.S3_SECRET_KEY ?? "" } } : {}),
  };
}
