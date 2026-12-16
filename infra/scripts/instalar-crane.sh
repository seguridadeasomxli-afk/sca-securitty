#!/usr/bin/env bash
# Instala crane (go-containerregistry) verificando su SHA-256. Versión y hash en deploy.yml (env).
set -euo pipefail
: "${CRANE_VERSION:?}" "${CRANE_SHA256:?}"
d=$(mktemp -d)
curl -sSfL -o "$d/crane.tgz" "https://github.com/google/go-containerregistry/releases/download/${CRANE_VERSION}/go-containerregistry_Linux_x86_64.tar.gz"
echo "${CRANE_SHA256}  $d/crane.tgz" | sha256sum -c -
tar -xzf "$d/crane.tgz" -C "$d" crane
sudo install -m 0755 "$d/crane" /usr/local/bin/crane
crane version
