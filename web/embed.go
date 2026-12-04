// Package web holds the built web page (web/dist), embedded into the binary.
// Build it first with `pnpm build` in this directory (or `make build`).
package web

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var dist embed.FS

// Dist is the contents of web/dist.
func Dist() fs.FS {
	sub, err := fs.Sub(dist, "dist")
	if err != nil {
		panic(err) // "dist" is a fixed, valid path
	}
	return sub
}
