# Opción ECONÓMICA (docs/despliegue/ARQUITECTURA.md §4.2): una VM por cliente en AWS México con
# el docker-compose.prod.yml endurecido. La configuración del sistema operativo y el despliegue
# los hace Ansible (infra/ansible), igual que en servidores del cliente (Azure, VMware, físico).
terraform {
  required_version = ">= 1.10"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}

variable "nombre" { type = string }
variable "subred_id" {
  description = "Subred pública (la VM recibe solo HTTPS de Cloudflare)"
  type        = string
}
variable "vpc_id" { type = string }
variable "tipo" {
  description = "t3.large (2 vCPU / 8 GB). La imagen de la app es amd64: no usar instancias Graviton (t4g/m7g)"
  type        = string
  default     = "t3.large"
}
variable "disco_gb" {
  type    = number
  default = 100
}
variable "llave_ssh_publica" {
  description = "Llave pública del operador (ed25519). Sin contraseñas"
  type        = string
}
variable "cloudflare_ipv4" { type = list(string) }
variable "ssh_desde" {
  description = "CIDR permitidos para SSH (p. ej. la IP de la VPN del integrador). Vacío = sin SSH público (usar SSM o Tailscale)"
  type        = list(string)
  default     = []
}

data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"] # Canonical
  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*"]
  }
}

resource "aws_key_pair" "operador" {
  key_name   = "${var.nombre}-operador"
  public_key = var.llave_ssh_publica
}

resource "aws_security_group" "vm" {
  name        = var.nombre
  description = "SCA VM: HTTPS solo desde Cloudflare"
  vpc_id      = var.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "https" {
  for_each          = toset(var.cloudflare_ipv4)
  security_group_id = aws_security_group.vm.id
  cidr_ipv4         = each.value
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

resource "aws_vpc_security_group_ingress_rule" "ssh" {
  for_each          = toset(var.ssh_desde)
  security_group_id = aws_security_group.vm.id
  cidr_ipv4         = each.value
  ip_protocol       = "tcp"
  from_port         = 22
  to_port           = 22
}

resource "aws_vpc_security_group_egress_rule" "salida" {
  security_group_id = aws_security_group.vm.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}

data "aws_iam_policy_document" "confianza" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

# Perfil de instancia: Session Manager (consola sin SSH abierto)
resource "aws_iam_role" "vm" {
  name               = var.nombre
  assume_role_policy = data.aws_iam_policy_document.confianza.json
}

resource "aws_iam_role_policy_attachment" "ssm" {
  role       = aws_iam_role.vm.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_instance_profile" "vm" {
  name = var.nombre
  role = aws_iam_role.vm.name
}

resource "aws_instance" "vm" {
  ami                         = data.aws_ami.ubuntu.id
  instance_type               = var.tipo
  subnet_id                   = var.subred_id
  vpc_security_group_ids      = [aws_security_group.vm.id]
  key_name                    = aws_key_pair.operador.key_name
  iam_instance_profile        = aws_iam_instance_profile.vm.name
  associate_public_ip_address = true
  disable_api_termination     = true
  credit_specification { cpu_credits = "standard" } # sin cargos sorpresa por créditos
  metadata_options {
    http_tokens                 = "required" # IMDSv2
    http_put_response_hop_limit = 1
  }
  root_block_device {
    volume_type = "gp3"
    volume_size = var.disco_gb
    encrypted   = true
  }
  user_data = file("${path.module}/../../../ansible/cloud-init.yaml")
  tags      = { Name = var.nombre }
  lifecycle { ignore_changes = [ami, user_data] }
}

# Instantáneas diarias del disco (además de los respaldos lógicos cifrados del contenedor)
resource "aws_dlm_lifecycle_policy" "diaria" {
  description        = "SCA ${var.nombre}: instantánea diaria, 7 días"
  execution_role_arn = aws_iam_role.dlm.arn
  state              = "ENABLED"
  policy_details {
    resource_types = ["INSTANCE"]
    target_tags    = { Name = var.nombre }
    schedule {
      name = "diaria"
      create_rule {
        interval      = 24
        interval_unit = "HOURS"
        times         = ["08:30"]
      }
      retain_rule { count = 7 }
      copy_tags = true
    }
  }
}

data "aws_iam_policy_document" "dlm_confianza" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["dlm.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "dlm" {
  name               = "${var.nombre}-dlm"
  assume_role_policy = data.aws_iam_policy_document.dlm_confianza.json
}

resource "aws_iam_role_policy_attachment" "dlm" {
  role       = aws_iam_role.dlm.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSDataLifecycleManagerServiceRole"
}

output "ip_publica" { value = aws_instance.vm.public_ip }
output "instancia" { value = aws_instance.vm.id }
