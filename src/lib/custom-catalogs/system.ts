import { BADGE_TYPE, COMPANY_TYPE, DOCUMENT_TYPE, SEAL_TYPE, TRAILER_TYPE, ZONE_TYPE } from "@/lib/labels";

/**
 * Enums de clasificación como catálogos de sistema (D-060, fase de expansión): la columna enum
 * sigue siendo la fuente; el catálogo decide etiquetas, orden y qué valores se ofrecen.
 */
export const SYSTEM_CATALOGS: readonly { key: string; name: string; description: string; labels: Record<string, string> }[] = [
  { key: "tipo_remolque", name: "Tipos de remolque", description: "Tipos que se ofrecen al capturar remolques en caseta.", labels: TRAILER_TYPE },
  { key: "tipo_sello", name: "Tipos de sello", description: "Tipos que se ofrecen al capturar sellos.", labels: SEAL_TYPE },
  { key: "tipo_documento", name: "Tipos de documento", description: "Documentos de empresas y personas (vigencias).", labels: DOCUMENT_TYPE },
  { key: "tipo_empresa", name: "Tipos de empresa", description: "Clasificación de empresas.", labels: COMPANY_TYPE },
  { key: "tipo_gafete", name: "Tipos de gafete", description: "Clasificación de gafetes.", labels: BADGE_TYPE },
  { key: "tipo_zona", name: "Tipos de zona", description: "Clasificación de zonas del sitio.", labels: ZONE_TYPE },
];
