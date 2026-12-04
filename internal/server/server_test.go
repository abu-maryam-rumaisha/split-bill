package server

import (
	"encoding/json"
	"io"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/abu-maryam-rumaisha/split-bill/internal/split"
)

func testApp() *fstest.MapFS {
	return &fstest.MapFS{
		"index.html":         {Data: []byte("<split-bill-app></split-bill-app>")},
		"assets/app-1a2b.js": {Data: []byte("console.log(1)")},
	}
}

func post(t *testing.T, body string) (int, []byte) {
	t.Helper()
	req := httptest.NewRequest("POST", "/api/split", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	resp, err := New(testApp()).Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	return resp.StatusCode, b
}

func TestSplit(t *testing.T) {
	status, body := post(t, `{
		"people": ["A", "B"],
		"items": [{"name": "Pizza", "unitPrice": "20.00", "units": [["A", "B"]]}],
		"total": "18.00",
		"discount": {"type": "percent", "value": "10"}
	}`)
	if status != 200 {
		t.Fatalf("status %d: %s", status, body)
	}
	var res split.Result
	if err := json.Unmarshal(body, &res); err != nil {
		t.Fatal(err)
	}
	if res.Subtotal != "20.00" || res.People[0].Share != "9.00" || res.People[1].Share != "9.00" {
		t.Errorf("result = %+v", res)
	}
}

func TestSplitErrors(t *testing.T) {
	for body, want := range map[string]int{
		`not json`: 400,
		`{"people": [], "items": [], "total": "1"}`: 422,
	} {
		status, b := post(t, body)
		if status != want {
			t.Errorf("%s: status %d, want %d", body, status, want)
		}
		var e ErrorBody
		if err := json.Unmarshal(b, &e); err != nil || e.Error == "" {
			t.Errorf("%s: body %s is not an error message", body, b)
		}
	}
}

func TestPage(t *testing.T) {
	resp, err := New(testApp()).Test(httptest.NewRequest("GET", "/", nil))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != 200 || !strings.Contains(string(b), "split-bill-app") {
		t.Errorf("GET / = %d %s", resp.StatusCode, b)
	}
}

func TestCacheHeaders(t *testing.T) {
	for path, want := range map[string]string{
		"/":                   "no-cache",
		"/assets/app-1a2b.js": "public, max-age=31536000, immutable",
	} {
		// A browser revalidating an old copy must still get the current file.
		req := httptest.NewRequest("GET", path, nil)
		req.Header.Set("If-Modified-Since", "Mon, 01 Jan 0001 00:00:00 GMT")
		resp, err := New(testApp()).Test(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != 200 {
			t.Errorf("%s: status %d, want 200", path, resp.StatusCode)
		}
		if got := resp.Header.Get("Cache-Control"); got != want {
			t.Errorf("%s: Cache-Control %q, want %q", path, got, want)
		}
		if lm := resp.Header.Get("Last-Modified"); lm != "" {
			t.Errorf("%s: Last-Modified %q, want none", path, lm)
		}
	}
}
