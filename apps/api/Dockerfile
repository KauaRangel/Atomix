FROM node:24-bookworm-slim

ARG TARGETARCH

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
    ffmpeg \
    libchromaprint-tools \
    ca-certificates \
    curl \
    unzip \
    fuse3 \
    util-linux \
 && rm -rf /var/lib/apt/lists/*

RUN set -eux; \
    case "$TARGETARCH" in \
      amd64) RCLONE_ARCH="amd64" ;; \
      arm64) RCLONE_ARCH="arm64" ;; \
      *) echo "Arquitetura nao suportada: $TARGETARCH"; exit 1 ;; \
    esac; \
    cd /tmp; \
    curl -fsSLO "https://downloads.rclone.org/v1.76.0/SHA256SUMS"; \
    curl -fsSLO "https://downloads.rclone.org/v1.76.0/rclone-v1.76.0-linux-${RCLONE_ARCH}.zip"; \
    grep "rclone-v1.76.0-linux-${RCLONE_ARCH}.zip" SHA256SUMS > rclone.sha256; \
    sha256sum -c rclone.sha256; \
    unzip -q "rclone-v1.76.0-linux-${RCLONE_ARCH}.zip" "rclone-v1.76.0-linux-${RCLONE_ARCH}/rclone"; \
    install -m 0755 "rclone-v1.76.0-linux-${RCLONE_ARCH}/rclone" /usr/local/bin/rclone; \
    rclone version | head -n 1; \
    rm -rf /tmp/*

RUN mkdir -p /media/library-1 \
    /media/library-2 \
    /media/library-3 \
    /var/cache/atomix-teledisco \
    /run/rclone

COPY docker/entrypoint.sh /usr/local/bin/atomix-entrypoint
COPY docker/teledisco-token.sh /usr/local/bin/atomix-teledisco-token

RUN chmod 0755 \
    /usr/local/bin/atomix-entrypoint \
    /usr/local/bin/atomix-teledisco-token

WORKDIR /usr/src/app

COPY package.json package-lock.json ./
RUN npm ci

COPY prisma ./prisma
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src

RUN npx prisma generate && npm run build

ENV PORT=3001

EXPOSE 3001

ENTRYPOINT ["/usr/local/bin/atomix-entrypoint"]