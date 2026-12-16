output "cluster" { value = module.plataforma.cluster_nombre }
output "ecr" { value = module.plataforma.ecr }
output "rds_endpoint" { value = module.plataforma.rds_endpoint }
output "rds_secreto_admin_arn" { value = module.plataforma.rds_secreto_admin_arn }
output "rol_despliegue" { value = aws_iam_role.despliegue.arn }
output "usuario_smtp" { value = aws_iam_user.smtp.name }
output "hosts" { value = local.hosts }
output "celdas" {
  value = { for c, m in module.celda : c => {
    bucket_evidencias = m.bucket_evidencias
    servicio_app      = m.servicio_app
    servicio_respaldo = m.servicio_respaldo
    familias          = m.familias
    secretos          = m.secretos
    base_de_datos     = m.base_de_datos
    sg_tareas         = m.sg_tareas
  } }
}
output "subredes_app" { value = var.nat ? module.red.subredes_privadas : module.red.subredes_publicas }
output "ip_publica" { value = !var.nat }
