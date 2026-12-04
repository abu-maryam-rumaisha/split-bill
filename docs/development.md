# Development

- **Backend:** Go with [Fiber v3](https://gofiber.io). `main.go` starts the server,
  `internal/server` holds the HTTP routes, and `internal/split` does the calculation.
- **Frontend:** [Lit](https://lit.dev) + [Tailwind CSS](https://tailwindcss.com) in strict
  TypeScript, built with [Vite](https://vite.dev) into `web/dist`. That folder is embedded
  into the Go binary (`web/embed.go`), so the binary is the whole app.
- **Tools:** Go 1.26+, Node 24+, and pnpm for everything in `web/`.

## Commands

| Command | What it does |
|---|---|
| `make build` | Builds the page with pnpm, then `bin/split-bill` with it embedded |
| `make run` | Builds, then serves on http://localhost:3000 (or `$PORT`) |
| `make test` | Go tests, then TypeScript typecheck, lint and Vitest |
| `make dev` | Go API on :3000, plus Vite on :5173 with live reload (proxies `/api`) |
| `make clean` | Deletes `bin/` and `web/dist/` |

`web/dist` is not committed, and the Go build needs it, so run `make build` (or
`cd web && pnpm install && pnpm build`) once after cloning. `go test ./internal/...` works
without it.

## Rules

- **Tests with every feature:** Go tests next to the code (`*_test.go`), and Vitest tests
  in `web/src/*.test.ts` (happy-dom stands in for the browser).
- **No `any` in TypeScript:** `tsconfig.json` is `strict`, and ESLint
  (`typescript-eslint` strict, type-checked) rejects `any`, whether written or inferred.
  Data from outside (the API's JSON) is `unknown` until a type guard checks it; see
  `web/src/api.ts`.
- **Document every feature** in [features.md](features.md).
- TypeScript is pinned to 6.0 because `typescript-eslint` doesn't support 7 yet.

## Caching

Embedded files have no modification time, so the server never sends `Last-Modified` and
ignores `If-Modified-Since`. Otherwise browsers would keep an old page after an upgrade.
`index.html` is sent with `Cache-Control: no-cache`, and the content-hashed `/assets/*`
files are cached for a year.
