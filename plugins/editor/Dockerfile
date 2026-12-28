FROM repo.maybank.co.id/docker-proxy/library/node:22-bookworm-slim AS build
WORKDIR /app
ENV NPM_CONFIG_REGISTRY=https://registry.npmjs.org/ NPM_CONFIG_UPDATE_NOTIFIER=false
COPY package.json ./
# Resolve only in Jenkins. No package lifecycle scripts, no CDN or external binaries.
RUN npm install --package-lock-only --ignore-scripts --omit=optional --no-audit --no-fund && node -e 'const l=require("./package-lock.json");for(const [n,v] of Object.entries(l.packages)){if(!n)continue;if(!v.resolved||new URL(v.resolved).origin!=="https://registry.npmjs.org"||!v.integrity)throw Error("Unapproved npm source: "+n)}' && npm ci --ignore-scripts --omit=optional --no-audit --no-fund
COPY build.mjs ./
COPY src/ ./src/
RUN --network=none npm run build
FROM repo.maybank.co.id/docker-proxy/library/nginx:1.30.4-alpine3.24
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/ /usr/share/nginx/html/
COPY --from=build /app/package-lock.json /usr/share/nginx/editor-build-lock.json
RUN chmod -R a+rX /usr/share/nginx/html
EXPOSE 8080
