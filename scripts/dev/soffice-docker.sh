#!/bin/sh
# 로컬(macOS) 개발용: LibreOffice가 없을 때 Docker 이미지로 대신 실행한다.
# .env.local에 SOFFICE_BIN=./scripts/dev/soffice-docker.sh
# 이미지: docker build -t pff-lo -f scripts/dev/Dockerfile.soffice scripts/dev
# 인자 중 경로가 들어 있는 임시 폴더를 같은 경로로 마운트한다.
dir=""
for a in "$@"; do case "$a" in /*) dir=$(dirname "$a");; esac; done
exec docker run --rm -v "$dir:$dir" -e HOME=/tmp pff-lo soffice "$@"
