output "kms_arn" { value = aws_kms_key.plataforma.arn }
output "cluster_arn" { value = aws_ecs_cluster.this.arn }
output "cluster_nombre" { value = aws_ecs_cluster.this.name }
output "listener_arn" { value = aws_lb_listener.https.arn }
output "alb_dns" { value = aws_lb.this.dns_name }
output "alb_sg_id" { value = aws_security_group.alb.id }
output "sg_acceso_bd" { value = aws_security_group.acceso_bd.id }
output "log_group" { value = aws_cloudwatch_log_group.app.name }
output "log_group_arn" { value = aws_cloudwatch_log_group.app.arn }
output "rds_endpoint" { value = aws_db_instance.this.address }
output "rds_secreto_admin_arn" { value = aws_db_instance.this.master_user_secret[0].secret_arn }
output "vpc_id" { value = var.vpc_id }
output "ecr" { value = { for k, r in aws_ecr_repository.imagenes : k => r.repository_url } }
output "ecr_arns" { value = [for r in aws_ecr_repository.imagenes : r.arn] }
