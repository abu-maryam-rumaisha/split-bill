.PHONY: build web run dev test lint clean

# Build the web page, then the Go binary that embeds it.
build: web
	go build -o bin/split-bill .

web:
	cd web && pnpm install --frozen-lockfile && pnpm build

run: build
	./bin/split-bill

# Go API on :3000 and Vite on :5173 (proxies /api to the Go server).
# The Go build embeds web/dist, so run `make web` once first.
dev:
	go run . & cd web && pnpm dev

test:
	go test ./...
	cd web && pnpm typecheck && pnpm lint && pnpm test

clean:
	rm -rf bin web/dist
