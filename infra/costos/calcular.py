#!/usr/bin/env python3
"""Calcula los costos mensuales de COSTOS.md a partir de precios unitarios.

Uso: python3 infra/costos/calcular.py   (imprime tablas Markdown)
Actualiza PRECIOS cuando cambien; cada precio indica su fuente y si es estimado.
Precios en USD sin IVA. 730 horas por mes.
"""

H = 730
TC = 19.9222  # Banxico FIX del 2026-12-11 (MXN por USD)
IVA = 0.16

# Precios oficiales AWS mx-central-1 (API de precios de AWS, publicados 2026-12-03..15),
# salvo los marcados (est.) que son estimaciones a verificar.
P = {
    "fargate_vcpu_h": 0.042504,      # x86
    "fargate_gb_h": 0.00466725,
    "rds_t4g_small_saz_h": 0.034,
    "rds_t4g_medium_maz_h": 0.135,
    "rds_t4g_large_maz_h": 0.27,
    "rds_m7g_large_maz_h": 0.352,
    "rds_m7g_xlarge_maz_h": 0.704,
    "rds_gp3_saz_gb": 0.121,
    "rds_gp3_maz_gb": 0.242,         # (est.) el doble de Single-AZ
    "valkey_t4g_micro_h": 0.01344,
    "alb_h": 0.023625,
    "alb_lcu_h": 0.0084,
    "nat_h": 0.04725,
    "nat_gb": 0.04725,
    "ipv4_h": 0.005,
    "s3_gb": 0.02415,
    "secret_mes": 0.40,
    "kms_llave_mes": 1.00,
    "logs_ingesta_gb": 0.50,
    "logs_alm_gb": 0.03,
    "alarma_mes": 0.10,
    "ses_correo": 0.0001,
    "ec2_t3_large_h": 0.0874,
    "ebs_gp3_gb": 0.084,
}

# Servicios externos (todos estimados: precios de lista públicos a verificar al contratar)
HERRAMIENTAS = [
    ("Cloudflare Pro (1 dominio, WAF administrado)", 25.0),
    ("Sentry Team (errores, est.)", 26.0),
    ("Better Stack (monitoreo 1 min + página de estado, est.)", 29.0),
    ("1Password Business, 2 usuarios (est.)", 16.0),
    ("GitHub Team, 4 usuarios (est.)", 16.0),
    ("Microsoft 365 Business Basic, 3 buzones (est.)", 18.0),
    ("Dominios .com + .com.mx prorrateados (est.)", 7.0),
]


def fargate(vcpu, gb, tareas=1):
    return tareas * (vcpu * P["fargate_vcpu_h"] + gb * P["fargate_gb_h"]) * H


def celda():
    """Costo por cliente en la opción principal (producción)."""
    return [
        ("App: 2 tareas Fargate de 0.5 vCPU / 1 GB", fargate(0.5, 1, 2)),
        ("Respaldo: 1 tarea Fargate de 0.25 vCPU / 1 GB", fargate(0.25, 1)),
        ("Valkey (Redis) cache.t4g.micro", P["valkey_t4g_micro_h"] * H),
        ("S3 evidencias ~50 GB + peticiones (est.)", 50 * P["s3_gb"] + 1.3),
        ("Secrets Manager, 8 secretos", 8 * P["secret_mes"]),
        ("Llave KMS propia del cliente", P["kms_llave_mes"]),
        ("CloudWatch Logs ~5 GB/mes (est.)", 5 * P["logs_ingesta_gb"] + 5 * P["logs_alm_gb"]),
        ("Correo SES ~10 000 correos", 10000 * P["ses_correo"]),
    ]


def plataforma(clientes):
    if clientes <= 2:
        rds, rds_n = P["rds_t4g_medium_maz_h"], "db.t4g.medium Multi-AZ"
    elif clientes <= 8:
        rds, rds_n = P["rds_t4g_large_maz_h"], "db.t4g.large Multi-AZ"
    else:
        rds, rds_n = P["rds_m7g_xlarge_maz_h"], "db.m7g.xlarge Multi-AZ"
    gb = max(50, 30 * clientes)
    nat = 2 if clientes > 8 else 1
    return [
        (f"RDS PostgreSQL {rds_n}", rds * H),
        (f"Almacenamiento RDS gp3 {gb} GB Multi-AZ", gb * P["rds_gp3_maz_gb"]),
        ("Respaldo automático RDS más allá del tamaño de la BD (est.)", 5.0),
        (f"NAT Gateway x{nat} + 20 GB", nat * P["nat_h"] * H + 20 * P["nat_gb"]),
        ("Balanceador ALB + ~2 LCU", P["alb_h"] * H + 2 * P["alb_lcu_h"] * H * (1 + clientes / 10)),
        (f"IPv4 públicas ({2 + nat})", (2 + nat) * P["ipv4_h"] * H),
        ("Alarmas (20) y logs compartidos", 20 * P["alarma_mes"] + 3.0),
        ("GuardDuty + CloudTrail + Security Hub (est.)", 15.0 + clientes * 1.5),
        ("Bucket de respaldos con Object Lock (cuenta aparte)", 30 * clientes * P["s3_gb"] + 1),
    ]


def staging():
    return [
        ("RDS db.t4g.small Single-AZ + 20 GB", P["rds_t4g_small_saz_h"] * H + 20 * P["rds_gp3_saz_gb"]),
        ("App: 1 tarea Fargate 0.5 vCPU / 1 GB (IP pública, sin NAT)", fargate(0.5, 1) + P["ipv4_h"] * H),
        ("Valkey cache.t4g.micro", P["valkey_t4g_micro_h"] * H),
        ("ALB + 2 IPv4", P["alb_h"] * H + P["alb_lcu_h"] * H + 2 * P["ipv4_h"] * H),
        ("Secretos, KMS, logs, S3", 8 * P["secret_mes"] + P["kms_llave_mes"] + 3.0),
    ]


def economica_cliente():
    return [
        ("EC2 t3.large (2 vCPU / 8 GB) con el compose endurecido", P["ec2_t3_large_h"] * H),
        ("Disco EBS gp3 100 GB", 100 * P["ebs_gp3_gb"]),
        ("Snapshots EBS diarios (est.)", 3.0),
        ("IPv4 pública", P["ipv4_h"] * H),
        ("S3 respaldos con Object Lock + evidencias (est.)", 3.0),
        ("Correo SES + logs (est.)", 3.0),
    ]


def economica_staging():
    return [("EC2 t3.large apagada fuera de horario (~50%) + 50 GB", P["ec2_t3_large_h"] * H * 0.5 + 50 * P["ebs_gp3_gb"])]


def suma(filas):
    return sum(v for _, v in filas)


def tabla(titulo, filas):
    print(f"\n**{titulo}**\n")
    print("| Concepto | USD/mes | MXN/mes |")
    print("|---|---:|---:|")
    for n, v in filas:
        print(f"| {n} | {v:,.2f} | {v * TC:,.0f} |")
    t = suma(filas)
    print(f"| **Total** | **{t:,.2f}** | **{t * TC:,.0f}** |")
    return t


def main():
    herr = suma(HERRAMIENTAS)
    tabla("Celda por cliente (opción principal, producción)", celda())
    tabla("Plataforma compartida de producción con 5 clientes", plataforma(5))
    tabla("Ambiente staging", staging())
    tabla("Herramientas y servicios externos (fijos)", HERRAMIENTAS)
    tabla("Servidor por cliente (opción económica)", economica_cliente())

    print("\n**Proyección mensual (USD sin IVA / MXN con IVA 16 %)**\n")
    print("| Clientes | Principal USD | Principal MXN c/IVA | USD por cliente | Económica USD | Económica MXN c/IVA | USD por cliente |")
    print("|---:|---:|---:|---:|---:|---:|---:|")
    for n in (1, 3, 5, 20):
        pr = suma(plataforma(n)) + n * suma(celda()) + suma(staging()) + herr
        ec = n * suma(economica_cliente()) + suma(economica_staging()) + herr
        print(f"| {n} | {pr:,.0f} | {pr * TC * (1 + IVA):,.0f} | {pr / n:,.0f} | {ec:,.0f} | {ec * TC * (1 + IVA):,.0f} | {ec / n:,.0f} |")
    print("\n**Anual (12 meses, USD sin IVA)**\n")
    print("| Clientes | Principal | Económica |")
    print("|---:|---:|---:|")
    for n in (1, 3, 5, 20):
        pr = suma(plataforma(n)) + n * suma(celda()) + suma(staging()) + herr
        ec = n * suma(economica_cliente()) + suma(economica_staging()) + herr
        print(f"| {n} | {pr * 12:,.0f} | {ec * 12:,.0f} |")


if __name__ == "__main__":
    main()
