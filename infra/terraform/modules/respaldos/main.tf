# Bóveda de respaldos en una CUENTA AWS APARTE (log-archive/respaldos): bucket con Object Lock
# en modo COMPLIANCE. Ni el administrador de producción ni quien robe sus credenciales puede
# borrar o acortar la retención de un respaldo ya escrito (ransomware, error humano).
terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}

variable "nombre" { type = string }
variable "cuentas_escritoras" {
  description = "IDs de las cuentas (producción, staging) cuyos roles de respaldo pueden escribir"
  type        = list(string)
}
variable "retencion_dias" {
  description = "Retención mínima inmutable (COMPLIANCE). Debe ser >= BACKUP_S3_RETENTION_DAYS"
  type        = number
  default     = 35
}
variable "expiracion_dias" {
  description = "Días tras los que S3 borra versiones cuyo bloqueo ya venció"
  type        = number
  default     = 400
}

data "aws_caller_identity" "actual" {}

resource "aws_kms_key" "respaldos" {
  description             = "SCA ${var.nombre}: bóveda de respaldos"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy                  = data.aws_iam_policy_document.kms.json
}

resource "aws_kms_alias" "respaldos" {
  name          = "alias/${var.nombre}-respaldos"
  target_key_id = aws_kms_key.respaldos.key_id
}

data "aws_iam_policy_document" "kms" {
  statement {
    sid       = "CuentaDuena"
    actions   = ["kms:*"]
    resources = ["*"]
    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${data.aws_caller_identity.actual.account_id}:root"]
    }
  }
  statement {
    sid       = "CuentasEscritoras"
    actions   = ["kms:GenerateDataKey", "kms:Decrypt", "kms:DescribeKey"]
    resources = ["*"]
    principals {
      type        = "AWS"
      identifiers = [for c in var.cuentas_escritoras : "arn:aws:iam::${c}:root"]
    }
  }
}

resource "aws_s3_bucket" "boveda" {
  bucket              = "${var.nombre}-respaldos-${data.aws_caller_identity.actual.account_id}"
  object_lock_enabled = true
  lifecycle { prevent_destroy = true }
}

resource "aws_s3_bucket_versioning" "boveda" {
  bucket = aws_s3_bucket.boveda.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_object_lock_configuration" "boveda" {
  bucket = aws_s3_bucket.boveda.id
  rule {
    default_retention {
      mode = "COMPLIANCE"
      days = var.retencion_dias
    }
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "boveda" {
  bucket = aws_s3_bucket.boveda.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.respaldos.arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_public_access_block" "boveda" {
  bucket                  = aws_s3_bucket.boveda.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "boveda" {
  bucket = aws_s3_bucket.boveda.id
  rule { object_ownership = "BucketOwnerEnforced" }
}

resource "aws_s3_bucket_lifecycle_configuration" "boveda" {
  bucket = aws_s3_bucket.boveda.id
  rule {
    id     = "caducidad"
    status = "Enabled"
    filter {}
    transition {
      days          = 30
      storage_class = "GLACIER_IR"
    }
    expiration { days = var.expiracion_dias }
    noncurrent_version_expiration { noncurrent_days = 1 }
  }
}

data "aws_iam_policy_document" "boveda" {
  statement {
    sid       = "SoloTLS"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.boveda.arn, "${aws_s3_bucket.boveda.arn}/*"]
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
  statement {
    sid     = "EscrituraDesdeCuentas"
    actions = ["s3:PutObject", "s3:PutObjectRetention", "s3:GetObject", "s3:GetObjectRetention"]
    principals {
      type        = "AWS"
      identifiers = [for c in var.cuentas_escritoras : "arn:aws:iam::${c}:root"]
    }
    resources = ["${aws_s3_bucket.boveda.arn}/sca/*"]
  }
  statement {
    sid     = "ListadoDesdeCuentas"
    actions = ["s3:ListBucket"]
    principals {
      type        = "AWS"
      identifiers = [for c in var.cuentas_escritoras : "arn:aws:iam::${c}:root"]
    }
    resources = [aws_s3_bucket.boveda.arn]
  }
  statement {
    sid     = "NadieBorraNiAcortaRetencion"
    effect  = "Deny"
    actions = ["s3:DeleteObject", "s3:DeleteObjectVersion", "s3:BypassGovernanceRetention", "s3:PutBucketObjectLockConfiguration"]
    principals {
      type        = "AWS"
      identifiers = [for c in var.cuentas_escritoras : "arn:aws:iam::${c}:root"]
    }
    resources = [aws_s3_bucket.boveda.arn, "${aws_s3_bucket.boveda.arn}/*"]
  }
}

resource "aws_s3_bucket_policy" "boveda" {
  bucket = aws_s3_bucket.boveda.id
  policy = data.aws_iam_policy_document.boveda.json
}

output "bucket" { value = aws_s3_bucket.boveda.bucket }
output "bucket_arn" { value = aws_s3_bucket.boveda.arn }
output "kms_arn" { value = aws_kms_key.respaldos.arn }
