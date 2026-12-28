# DI Workspace isolated engine staging. No distro packages or external API access.
FROM repo.maybank.co.id/docker-proxy/oven/bun:1.4.5-slim AS build
WORKDIR /app
ENV BUN_CONFIG_REGISTRY=https://registry.npmjs.org/ NPM_CONFIG_REGISTRY=https://registry.npmjs.org/
COPY vendor/ /app/
COPY smoke-yjs.ts /app/apps/api/di-smoke-yjs.ts
RUN test "$(bun --version)" = "$(cat .bun-version)" && bun install --frozen-lockfile --ignore-scripts --registry=https://registry.npmjs.org/
RUN --network=none bun run --filter @apps/docs build && bun run --filter @apps/sheets build && bun run --filter @apps/slides build \
    && test -s dist/docs/index.html && test -s dist/sheets/index.html && test -s dist/slides/index.html
FROM repo.maybank.co.id/docker-proxy/oven/bun:1.4.5-slim
WORKDIR /app
COPY --from=build /app/ /app/
RUN chmod -R a+rX /app
RUN mkdir -p /app/data /app/backups /run/eigen && chown 1000:1000 /app/data /app/backups /run/eigen
ENV PRODUCTION=1 NODE_ENV=production MAIL_ENABLED=0 EIGEN_DEMO=0 COMPOSE_PROFILES="" \
    EIGEN_DATA_ROOT=/app/data EIGEN_BACKUPS_DIR=/app/backups EIGEN_CONTROL_SOCKET=/run/eigen/control.sock \
    EIGEN_API_PORT=8000 DOMAIN=repo.maybank.co.id MAIL_DOMAIN=maybank.co.id API_URL=https://repo.maybank.co.id VITE_API_HOST=/eigen \
    TRUSTED_NETWORKS=127.0.0.0/8,::1 HOME=/tmp
LABEL org.opencontainers.image.title="DI Workspace Eigen isolated engine" org.opencontainers.image.version="0.5.2" org.opencontainers.image.licenses="MIT"
USER 1000:1000
WORKDIR /app/apps/api
RUN test -r /app/tsconfig.json && test -x /app/apps/api && test -r /app/apps/api/src/index.ts
ENTRYPOINT ["bun", "run", "src/index.ts"]
