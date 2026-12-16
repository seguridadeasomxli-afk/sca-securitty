# Red de un ambiente: VPC en 2 zonas de disponibilidad con tres capas de subredes.
#   públicas: balanceador (ALB) y NAT · privadas: tareas de la app · datos: RDS y Valkey (sin ruta a internet)
terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}

variable "nombre" { type = string }
variable "cidr" {
  type    = string
  default = "10.40.0.0/16"
}
variable "zonas" {
  description = "Dos zonas de disponibilidad, p. ej. [\"mx-central-1a\", \"mx-central-1b\"]"
  type        = list(string)
}
variable "nat" {
  description = "NAT Gateway para salida de las subredes privadas (producción: true)"
  type        = bool
  default     = true
}
variable "kms_logs" {
  description = "ARN de la llave KMS para cifrar los flow logs"
  type        = string
}

resource "aws_vpc" "this" {
  cidr_block           = var.cidr
  enable_dns_hostnames = true
  enable_dns_support   = true
  tags                 = { Name = var.nombre }
}

# La VPC por defecto deja abierto el grupo de seguridad por defecto: se vacía.
resource "aws_default_security_group" "this" {
  vpc_id = aws_vpc.this.id
}

resource "aws_internet_gateway" "this" {
  vpc_id = aws_vpc.this.id
  tags   = { Name = var.nombre }
}

resource "aws_subnet" "publica" {
  count             = length(var.zonas)
  vpc_id            = aws_vpc.this.id
  availability_zone = var.zonas[count.index]
  cidr_block        = cidrsubnet(var.cidr, 8, count.index)
  tags              = { Name = "${var.nombre}-publica-${count.index}", Capa = "publica" }
}

resource "aws_subnet" "privada" {
  count             = length(var.zonas)
  vpc_id            = aws_vpc.this.id
  availability_zone = var.zonas[count.index]
  cidr_block        = cidrsubnet(var.cidr, 8, 10 + count.index)
  tags              = { Name = "${var.nombre}-privada-${count.index}", Capa = "privada" }
}

resource "aws_subnet" "datos" {
  count             = length(var.zonas)
  vpc_id            = aws_vpc.this.id
  availability_zone = var.zonas[count.index]
  cidr_block        = cidrsubnet(var.cidr, 8, 20 + count.index)
  tags              = { Name = "${var.nombre}-datos-${count.index}", Capa = "datos" }
}

resource "aws_route_table" "publica" {
  vpc_id = aws_vpc.this.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.this.id
  }
  tags = { Name = "${var.nombre}-publica" }
}

resource "aws_route_table_association" "publica" {
  count          = length(var.zonas)
  subnet_id      = aws_subnet.publica[count.index].id
  route_table_id = aws_route_table.publica.id
}

resource "aws_eip" "nat" {
  count  = var.nat ? 1 : 0
  domain = "vpc"
  tags   = { Name = "${var.nombre}-nat" }
}

resource "aws_nat_gateway" "this" {
  count         = var.nat ? 1 : 0
  allocation_id = aws_eip.nat[0].id
  subnet_id     = aws_subnet.publica[0].id
  tags          = { Name = var.nombre }
}

resource "aws_route_table" "privada" {
  vpc_id = aws_vpc.this.id
  dynamic "route" {
    for_each = var.nat ? [1] : []
    content {
      cidr_block     = "0.0.0.0/0"
      nat_gateway_id = aws_nat_gateway.this[0].id
    }
  }
  tags = { Name = "${var.nombre}-privada" }
}

resource "aws_route_table_association" "privada" {
  count          = length(var.zonas)
  subnet_id      = aws_subnet.privada[count.index].id
  route_table_id = aws_route_table.privada.id
}

# Capa de datos: sin ruta a internet
resource "aws_route_table" "datos" {
  vpc_id = aws_vpc.this.id
  tags   = { Name = "${var.nombre}-datos" }
}

resource "aws_route_table_association" "datos" {
  count          = length(var.zonas)
  subnet_id      = aws_subnet.datos[count.index].id
  route_table_id = aws_route_table.datos.id
}

# S3 por endpoint de puerta de enlace (gratuito): evidencias y respaldos no pasan por el NAT
resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.this.id
  service_name      = "com.amazonaws.${data.aws_region.actual.region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.privada.id, aws_route_table.publica.id]
}

data "aws_region" "actual" {}

# Registro de flujos de red (auditoría y respuesta a incidentes)
resource "aws_cloudwatch_log_group" "flujos" {
  name              = "/sca/${var.nombre}/vpc-flow-logs"
  retention_in_days = 90
  kms_key_id        = var.kms_logs
}

data "aws_iam_policy_document" "flujos_confianza" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["vpc-flow-logs.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "flujos" {
  name               = "${var.nombre}-flow-logs"
  assume_role_policy = data.aws_iam_policy_document.flujos_confianza.json
}

data "aws_iam_policy_document" "flujos" {
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents", "logs:DescribeLogStreams"]
    resources = ["${aws_cloudwatch_log_group.flujos.arn}:*"]
  }
}

resource "aws_iam_role_policy" "flujos" {
  role   = aws_iam_role.flujos.id
  policy = data.aws_iam_policy_document.flujos.json
}

resource "aws_flow_log" "this" {
  vpc_id          = aws_vpc.this.id
  traffic_type    = "REJECT"
  log_destination = aws_cloudwatch_log_group.flujos.arn
  iam_role_arn    = aws_iam_role.flujos.arn
}

output "vpc_id" { value = aws_vpc.this.id }
output "subredes_publicas" { value = aws_subnet.publica[*].id }
output "subredes_privadas" { value = aws_subnet.privada[*].id }
output "subredes_datos" { value = aws_subnet.datos[*].id }
output "cidr" { value = var.cidr }
