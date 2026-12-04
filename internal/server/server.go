// Package server is the HTTP API and the web page.
package server

import (
	"errors"
	"io/fs"
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/static"

	"github.com/abu-maryam-rumaisha/split-bill/internal/split"
)

// ErrorBody is the JSON returned with a 4xx status.
type ErrorBody struct {
	Error string `json:"error"`
}

// New returns the app: POST /api/split, and the web page served from site.
func New(site fs.FS) *fiber.App {
	app := fiber.New()
	app.Post("/api/split", handleSplit)
	app.Get("/*", ignoreIfModifiedSince, static.New("", static.Config{
		FS:             site,
		ModifyResponse: cacheHeaders,
	}))
	return app
}

// Embedded files have no modification time, so every build would look
// "unchanged" to a browser revalidating with If-Modified-Since, and it would
// keep an old page after an upgrade. Ignore that header, and don't send
// Last-Modified at all.
func ignoreIfModifiedSince(c fiber.Ctx) error {
	c.Request().Header.Del(fiber.HeaderIfModifiedSince)
	return c.Next()
}

// cacheHeaders lets browsers keep Vite's content-hashed /assets/ files forever,
// and makes them check for a new index.html every time.
func cacheHeaders(c fiber.Ctx) error {
	c.Response().Header.Del(fiber.HeaderLastModified)
	if strings.HasPrefix(c.Path(), "/assets/") {
		c.Set(fiber.HeaderCacheControl, "public, max-age=31536000, immutable")
	} else {
		c.Set(fiber.HeaderCacheControl, "no-cache")
	}
	return nil
}

func handleSplit(c fiber.Ctx) error {
	var req split.Request
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(ErrorBody{Error: "The request is not valid JSON"})
	}
	res, err := split.Calculate(req)
	if err != nil {
		var e *split.Error
		if errors.As(err, &e) {
			return c.Status(fiber.StatusUnprocessableEntity).JSON(ErrorBody{Error: e.Error()})
		}
		return err
	}
	return c.JSON(res)
}
