FROM node:22-alpine AS build

WORKDIR /app

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY frontend/ ./

ARG VITE_API_BASE_URL=/api/v1
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

ARG VITE_UPLOAD_DIRECT_ORIGIN=
ENV VITE_UPLOAD_DIRECT_ORIGIN=${VITE_UPLOAD_DIRECT_ORIGIN}

ARG VITE_UPLOAD_RELAY_ORIGIN=
ENV VITE_UPLOAD_RELAY_ORIGIN=${VITE_UPLOAD_RELAY_ORIGIN}

RUN npm run build

FROM caddy:2-alpine

COPY --from=build /app/dist /srv
