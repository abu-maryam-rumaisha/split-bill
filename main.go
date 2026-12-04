// Command split-bill serves the bill splitter on http://localhost:3000
// (or the port in $PORT).
package main

import (
	"log"
	"os"

	"github.com/abu-maryam-rumaisha/split-bill/internal/server"
	"github.com/abu-maryam-rumaisha/split-bill/web"
)

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "3000"
	}
	app := server.New(web.Dist())
	log.Fatal(app.Listen(":" + port))
}
