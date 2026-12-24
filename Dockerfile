FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=npm_ca,target=/run/npm-ca.pem if [ -f /run/npm-ca.pem ]; then export NODE_EXTRA_CA_CERTS=/run/npm-ca.pem; fi && npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY public/ public/
COPY src/ src/
ARG VITE_API_BASE_URL=""
RUN npm run build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/ /srv/frontend/
RUN chmod -R a+rX /srv/frontend && nginx -t
EXPOSE 80
