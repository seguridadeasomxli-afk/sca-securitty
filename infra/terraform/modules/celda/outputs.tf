output "bucket_evidencias" { value = aws_s3_bucket.evidencias.bucket }
output "servicio_app" { value = aws_ecs_service.app.name }
output "servicio_respaldo" { value = aws_ecs_service.respaldo.name }
output "familias" {
  value = {
    app       = aws_ecs_task_definition.app.family
    migrar    = aws_ecs_task_definition.migrar.family
    bootstrap = aws_ecs_task_definition.bootstrap.family
    respaldo  = aws_ecs_task_definition.respaldo.family
  }
}
output "sg_tareas" { value = aws_security_group.tareas.id }
output "secretos" {
  value = {
    app       = aws_secretsmanager_secret.app.name
    migracion = aws_secretsmanager_secret.migracion.name
    respaldo  = aws_secretsmanager_secret.respaldo.name
    redis     = aws_secretsmanager_secret.redis.name
  }
}
output "base_de_datos" { value = "sca_${replace(var.cliente, "-", "_")}" }
