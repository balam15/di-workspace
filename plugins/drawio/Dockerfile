ARG NGINX_BASE=repo.maybank.co.id/docker-proxy/library/nginx:1.30.4-alpine3.24
FROM ${NGINX_BASE}
COPY site/ /usr/share/nginx/html/
COPY default.conf.template /etc/nginx/templates/default.conf.template
RUN chmod -R a+rX /usr/share/nginx/html
# Draw.io's documented PreConfig base URL for self-hosted subdirectory deployment.
RUN sed -i 's|window.DRAWIO_BASE_URL = null;|window.DRAWIO_BASE_URL = "https://repo.maybank.co.id/di-drawio";|' /usr/share/nginx/html/js/PreConfig.js \
 && grep -Fq 'window.DRAWIO_BASE_URL = "https://repo.maybank.co.id/di-drawio";' /usr/share/nginx/html/js/PreConfig.js
ENV FRAME_ANCESTORS="'none'"
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
