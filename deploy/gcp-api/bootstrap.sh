#!/usr/bin/env bash
# Operator-only, on the existing host. Do not modify the worker service.
set -euo pipefail
[[ $EUID == 0 ]]
source_dir=$(cd "$(dirname "$0")" && pwd)
getent group sportos-api >/dev/null || groupadd --system sportos-api
id sportos-api >/dev/null 2>&1 || useradd --system --gid sportos-api --home-dir /nonexistent --shell /usr/sbin/nologin sportos-api
install -d -o root -g root -m 0755 /opt/sportos-api /opt/sportos-api/releases
install -d -o sportos-api -g sportos-api -m 0700 /var/lib/sportos-api /var/lib/sportos-api/uploads
install -o root -g root -m 0644 "$source_dir/sportos-api.service" /etc/systemd/system/sportos-api.service
install -o root -g root -m 0755 "$source_dir/install.sh" /usr/local/sbin/sportos-api-install
systemctl daemon-reload
systemd-analyze verify /etc/systemd/system/sportos-api.service
