FROM node:24-alpine AS source
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=npm_ca,target=/run/npm-ca.pem if [ -f /run/npm-ca.pem ]; then export NODE_EXTRA_CA_CERTS=/run/npm-ca.pem; fi && npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY public/ public/
COPY src/ src/
FROM source AS server-build
RUN npm run build:server

FROM python:3.12-slim AS converter
RUN apt-get update && apt-get install -y --no-install-recommends libreoffice-writer libreoffice-calc libreoffice-impress fonts-liberation fontconfig && rm -rf /var/lib/apt/lists/* \
    && mkdir /ipc && chown 10001:10001 /ipc
COPY backend/preview.py backend/storage.py /worker/
RUN chmod -R a+rX /worker
ENV HOME=/tmp
USER 10001:10001
CMD ["python3", "-B", "/worker/preview.py"]

FROM python:3.12-slim AS runtime
WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN python -m pip install --no-cache-dir -r backend/requirements.txt
COPY backend/*.py backend/
COPY backend/*.sql backend/
RUN mkdir data /ipc && chown 10001:10001 /ipc && chmod -R a+rX backend && chown 10001:10001 data
USER 10001:10001
EXPOSE 8080
FROM runtime AS server
COPY --from=server-build --chmod=755 /app/dist-server/ dist-server/
CMD ["python3", "-B", "backend/server.py", "--host", "0.0.0.0"]

FROM runtime AS services
USER root
COPY backend/requirements-services.txt backend/
RUN python -m pip install --no-cache-dir -r backend/requirements-services.txt
USER 10001:10001
CMD ["python3", "-B", "-m", "uvicorn", "api_service:app", "--app-dir", "backend", "--host", "0.0.0.0", "--port", "8080", "--no-access-log", "--forwarded-allow-ips", "*"]

FROM services AS combined
USER root
RUN apt-get update && apt-get install -y --no-install-recommends nginx openssl && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /etc/delo-tls
COPY --chmod=644 nginx.conf /etc/nginx/nginx.conf
COPY --chmod=755 scripts/gateway-tls.sh scripts/start-server.sh /app/
COPY --from=server-build /app/dist-server/ /srv/frontend/
RUN chmod -R a+rX /srv/frontend
USER 10001:10001
EXPOSE 8443
CMD ["/app/start-server.sh"]

FROM source AS build
ARG VITE_API_BASE_URL=""
RUN npm run build

FROM nginx:alpine
COPY nginx.frontend.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/ /srv/frontend/
RUN chmod -R a+rX /srv/frontend && nginx -t
EXPOSE 80
