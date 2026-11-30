# Native production dependencies are installed on each selected target, never copied from the host.
FROM node:24.21.0-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20 AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global pnpm@12.6.0
WORKDIR /workspace
COPY . .
RUN pnpm install --frozen-lockfile \
    && pnpm build \
    && node scripts/assemble-release.mjs \
    && mv "release/patchbay-$(node -p "require('./apps/cli/package.json').version")-linux-$(node -p process.arch)" /opt/patchbay

FROM node:24.21.0-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20
ENV NODE_ENV=production \
    PATCHBAY_DATA_DIR=/var/lib/patchbay \
    PATCHBAY_HOST=0.0.0.0 \
    PATCHBAY_PORT=7331
COPY --from=build /opt/patchbay /opt/patchbay
COPY scripts/docker-readiness.mjs /opt/patchbay/healthcheck.mjs
RUN mkdir -m 0700 /var/lib/patchbay && chown node:node /var/lib/patchbay
USER node
WORKDIR /opt/patchbay
VOLUME ["/var/lib/patchbay"]
EXPOSE 7331 4000
HEALTHCHECK --interval=5s --timeout=3s --start-period=30s \
  CMD ["node", "/opt/patchbay/healthcheck.mjs"]
ENTRYPOINT ["/opt/patchbay/bin/patchbay"]
CMD ["serve"]
