FROM golang:1.27-alpine AS api
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/*.go ./
COPY backend/migrations migrations
RUN CGO_ENABLED=0 go build -trimpath -o /execute .

FROM node:22-alpine AS web
WORKDIR /src
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM caddy:2-alpine
COPY --from=api /execute /usr/local/bin/execute
COPY --from=web /src/dist /srv
COPY frontend/Caddyfile /etc/caddy/Caddyfile
COPY deploy/start.sh /start.sh
ENTRYPOINT ["sh", "/start.sh"]
