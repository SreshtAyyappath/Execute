FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
COPY migrations migrations
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /execute .
FROM scratch
COPY --from=build /execute /execute
USER 65532:65532
ENTRYPOINT ["/execute"]
