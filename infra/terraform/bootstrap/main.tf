# Arranque del estado remoto (se aplica UNA vez por cuenta, con estado local que luego se descarta
# o se migra). Crea el bucket del estado cifrado con KMS, versionado y con bloqueo nativo de S3
# (use_lockfile: sin tabla DynamoDB). Ver infra/terraform/README.md §1.
terraform {
  required_version = ">= 1.10"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}

variable "region" {
  type    = string
  default = "mx-central-1"
}
variable "nombre" {
  description = "Prefijo de recursos, p. ej. inhse-sca-prod"
  type        = string
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Proyecto = "SCA", Gestion = "terraform", Componente = "estado" }
  }
}

data "aws_caller_identity" "actual" {}

resource "aws_kms_key" "estado" {
  description             = "Cifrado del estado de Terraform ${var.nombre}"
  enable_key_rotation     = true
  deletion_window_in_days = 30
}

resource "aws_kms_alias" "estado" {
  name          = "alias/${var.nombre}-tfstate"
  target_key_id = aws_kms_key.estado.key_id
}

resource "aws_s3_bucket" "estado" {
  bucket = "${var.nombre}-tfstate-${data.aws_caller_identity.actual.account_id}"
  lifecycle { prevent_destroy = true }
}

resource "aws_s3_bucket_versioning" "estado" {
  bucket = aws_s3_bucket.estado.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "estado" {
  bucket = aws_s3_bucket.estado.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.estado.arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_public_access_block" "estado" {
  bucket                  = aws_s3_bucket.estado.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "estado" {
  bucket = aws_s3_bucket.estado.id
  rule { object_ownership = "BucketOwnerEnforced" }
}

resource "aws_s3_bucket_lifecycle_configuration" "estado" {
  bucket = aws_s3_bucket.estado.id
  rule {
    id     = "versiones-antiguas"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration { noncurrent_days = 90 }
  }
}

data "aws_iam_policy_document" "solo_tls" {
  statement {
    sid       = "SoloTLS"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.estado.arn, "${aws_s3_bucket.estado.arn}/*"]
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "estado" {
  bucket = aws_s3_bucket.estado.id
  policy = data.aws_iam_policy_document.solo_tls.json
}

output "bucket_estado" { value = aws_s3_bucket.estado.bucket }
output "kms_estado" { value = aws_kms_key.estado.arn }
