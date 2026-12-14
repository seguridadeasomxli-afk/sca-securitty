/** Variantes de Badge por severidad y estatus de alerta (compartidas por páginas y monitor). */
export const SEVERITY_VARIANT = { CRITICAL: "destructive", HIGH: "destructive", MEDIUM: "warning", LOW: "secondary" } as const;
export const ALERT_STATUS_VARIANT = { OPEN: "destructive", ACKNOWLEDGED: "warning", RESOLVED: "secondary" } as const;
