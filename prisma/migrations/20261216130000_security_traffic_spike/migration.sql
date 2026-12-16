-- SEC-016: alerta por picos de 401/403/500
ALTER TYPE "SecurityAlertType" ADD VALUE IF NOT EXISTS 'TRAFFIC_SPIKE';
