FROM node:22-slim AS base

# LibreOffice (DOCX→PDF 변환용, D-22)
RUN apt-get update && apt-get install -y --no-install-recommends libreoffice && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --only=production

COPY . .

# standalone 출력에서 필요한 파일만 남김 (next.config.mjs output: 'standalone')
# 실제 Dockerfile에서는 .next가 이미 빌드된 상태로 복사된다고 가정.

EXPOSE 3000

CMD ["node", "standalone/server.js"]
