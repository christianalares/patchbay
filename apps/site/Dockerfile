FROM node:24.21.0-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20 AS build
RUN npm install --global pnpm@12.6.0
WORKDIR /workspace
COPY . .
ARG OPENPANEL_CLIENT_ID
ARG RAILWAY_GIT_COMMIT_SHA
RUN pnpm --filter @patchbay/site install --frozen-lockfile \
    && pnpm --filter @patchbay/site build

FROM node:24.21.0-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /opt/patchbay-site
COPY --from=build /workspace/apps/site/.output/ ./
USER node
EXPOSE 3000
CMD ["node", "server/index.mjs"]
