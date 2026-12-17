package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeSelfnote implements the parts of the API this tool calls, following
// server/api/src/integrations.rs: a bearer token, a 500-highlight cap, and a
// ledger of ids per book that makes re-sending a no-op.
type fakeSelfnote struct {
	mu       sync.Mutex
	token    string
	ledger   map[string]map[string]bool // book key -> highlight ids
	pages    map[string][]string        // book key -> texts in page order
	requests []ingestWire
	trashed  map[string]bool
	// An account that has not made a workspace yet, and how many personal
	// access tokens have been handed out.
	noWorkspace bool
	minted      int
}

type ingestWire struct {
	Book struct {
		Key    string  `json:"key"`
		Title  *string `json:"title"`
		Author string  `json:"author"`
	} `json:"book"`
	Highlights []struct {
		ID        string         `json:"id"`
		Text      string         `json:"text"`
		Note      string         `json:"note"`
		Color     string         `json:"color"`
		CreatedAt string         `json:"created_at"`
		Locator   map[string]any `json:"locator"`
	} `json:"highlights"`
}

func newFake(t *testing.T) (*fakeSelfnote, *Client) {
	t.Helper()
	f := &fakeSelfnote{
		token:   "snp_test",
		ledger:  map[string]map[string]bool{},
		pages:   map[string][]string{},
		trashed: map[string]bool{},
	}
	mux := http.NewServeMux()
	fail := func(w http.ResponseWriter, status int, msg string) {
		w.WriteHeader(status)
		json.NewEncoder(w).Encode(map[string]string{"error": msg})
	}
	authed := func(w http.ResponseWriter, r *http.Request, want string) bool {
		if r.Header.Get("authorization") != "Bearer "+want {
			fail(w, http.StatusUnauthorized, "unauthorized")
			return false
		}
		return true
	}
	mux.HandleFunc("POST /api/auth/login", func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Email, Password string }
		json.NewDecoder(r.Body).Decode(&body)
		if body.Email != "me@example.com" || body.Password != "hunter2" {
			fail(w, http.StatusUnauthorized, "invalid email or password")
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"access_token": "jwt", "refresh_token": "r"})
	})
	mux.HandleFunc("POST /api/auth/tokens", func(w http.ResponseWriter, r *http.Request) {
		if !authed(w, r, "jwt") {
			return
		}
		f.mu.Lock()
		f.minted++
		f.mu.Unlock()
		json.NewEncoder(w).Encode(map[string]string{"token": f.token})
	})
	mux.HandleFunc("GET /api/workspaces", func(w http.ResponseWriter, r *http.Request) {
		// A session and a personal access token both open this.
		if r.Header.Get("authorization") != "Bearer jwt" && !authed(w, r, f.token) {
			return
		}
		if f.noWorkspace {
			fmt.Fprint(w, `[]`)
			return
		}
		fmt.Fprint(w, `[{"id":"ws-1","name":"Home"}]`)
	})
	mux.HandleFunc("POST /api/integrations/highlights", func(w http.ResponseWriter, r *http.Request) {
		if !authed(w, r, f.token) {
			return
		}
		var req ingestWire
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Book.Title == nil {
			// serde rejects a body with no book.title before the handler runs.
			fail(w, http.StatusUnprocessableEntity, "malformed body")
			return
		}
		f.mu.Lock()
		defer f.mu.Unlock()
		f.requests = append(f.requests, req)
		switch {
		case strings.TrimSpace(req.Book.Key) == "":
			fail(w, http.StatusBadRequest, "book.key must not be empty")
			return
		case len(req.Highlights) == 0:
			fail(w, http.StatusBadRequest, "highlights must not be empty")
			return
		case len(req.Highlights) > 500:
			fail(w, http.StatusBadRequest, "send at most 500 highlights per request and split the rest across calls")
			return
		case f.trashed[req.Book.Key]:
			fail(w, http.StatusConflict, "the page for this book is in the trash; restore it or pick a page")
			return
		}
		seen := f.ledger[req.Book.Key]
		if seen == nil {
			seen = map[string]bool{}
			f.ledger[req.Book.Key] = seen
		}
		applied := 0
		for i, h := range req.Highlights {
			// The deployed API parses this strictly and rejects the whole body
			// in plain text; only newer builds tolerate a missing offset.
			if _, err := time.Parse(time.RFC3339, h.CreatedAt); h.CreatedAt != "" && err != nil {
				w.WriteHeader(http.StatusUnprocessableEntity)
				fmt.Fprintf(w, "Failed to deserialize the JSON body into the target type: highlights[%d].created_at: premature end of input", i)
				return
			}
			if strings.TrimSpace(h.ID) == "" || strings.TrimSpace(h.Text) == "" {
				fail(w, http.StatusBadRequest, "every highlight needs a stable id")
				return
			}
			if seen[h.ID] {
				continue
			}
			seen[h.ID] = true
			f.pages[req.Book.Key] = append(f.pages[req.Book.Key], h.Text)
			applied++
		}
		json.NewEncoder(w).Encode(map[string]any{
			"document_id": "doc-" + req.Book.Key, "book_id": "book-" + req.Book.Key,
			"applied": applied, "skipped": len(req.Highlights) - applied,
		})
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return f, newClient(srv.URL+"/api", f.token)
}

func TestNormaliseBaseURL(t *testing.T) {
	for in, want := range map[string]string{
		"notes.example.com":                 "https://notes.example.com/api",
		" https://selfnote.example.com/ ":   "https://selfnote.example.com/api",
		"https://selfnote.example.com/api/": "https://selfnote.example.com/api",
		"http://localhost:8080":             "http://localhost:8080/api",
		"HTTPS://example.com/notes":         "HTTPS://example.com/notes/api",
	} {
		got, err := normaliseBaseURL(in)
		if err != nil || !strings.EqualFold(got, want) {
			t.Errorf("normaliseBaseURL(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	for _, bad := range []string{"", "   ", "https://"} {
		if got, err := normaliseBaseURL(bad); err == nil {
			t.Errorf("normaliseBaseURL(%q) = %q; want an error", bad, got)
		}
	}
}

func TestLogin(t *testing.T) {
	f, c := newFake(t)
	token, err := login(context.Background(), c.BaseURL, " me@example.com ", "hunter2", "Kobo highlights")
	if err != nil || token != f.token {
		t.Fatalf("login = %q, %v", token, err)
	}
	_, err = login(context.Background(), c.BaseURL, "me@example.com", "wrong", "Kobo highlights")
	if err == nil || err.Error() != "invalid email or password" {
		t.Errorf("bad password error = %v; want the server's own message", err)
	}
}

// A login that is going to fail the workspace check must fail before a token
// exists: one minted first would be live on the server and saved nowhere.
func TestLoginMintsNothingForAnAccountItCannotUse(t *testing.T) {
	f, c := newFake(t)
	f.noWorkspace = true
	_, err := login(context.Background(), c.BaseURL, "me@example.com", "hunter2", "Kobo highlights")
	if err == nil || !strings.Contains(err.Error(), "no workspace") {
		t.Errorf("err = %v; want the missing workspace reported", err)
	}
	if f.minted != 0 {
		t.Errorf("minted %d tokens for an account with nowhere to put a page", f.minted)
	}
}

// A revoked token or a dead connection fails every book the same way, so the
// run stops at the first instead of waiting each one out.
func TestSyncStopsWhenNoBookCanSucceed(t *testing.T) {
	books := []Book{
		{Key: "kobo:a", Title: "First", Highlights: []Highlight{{ID: "1", Text: "x"}}},
		{Key: "kobo:b", Title: "Second", Highlights: []Highlight{{ID: "2", Text: "y"}}},
	}

	_, c := newFake(t)
	c.Token = "snp_revoked"
	var out bytes.Buffer
	err := syncBooks(context.Background(), c, books, &out)
	if err == nil || !strings.Contains(err.Error(), "kobo-selfnote login") || errors.As(err, &transientError{}) {
		t.Errorf("revoked token: err = %v; want a final error that says to log in again", err)
	}
	if out.Len() != 0 {
		t.Errorf("revoked token: carried on past the first book:\n%s", out.String())
	}

	srv := httptest.NewServer(http.NotFoundHandler())
	gone := newClient(srv.URL+"/api", "snp_test")
	srv.Close()
	out.Reset()
	err = syncBooks(context.Background(), gone, books, &out)
	if !errors.As(err, &transientError{}) {
		t.Errorf("no connection: err = %v; want one a retry may clear", err)
	}
	if out.Len() != 0 {
		t.Errorf("no connection: carried on past the first book:\n%s", out.String())
	}
}

// The whole path: a Kobo database in, pages out, and a second run that changes
// nothing.
func TestSyncEndToEnd(t *testing.T) {
	path, db := newFixture(t)
	f, c := newFake(t)
	sync := func() string {
		t.Helper()
		books, err := readBooks(path)
		if err != nil {
			t.Fatal(err)
		}
		var out bytes.Buffer
		if err := syncBooks(context.Background(), c, books, &out); err != nil {
			t.Fatalf("sync: %v\n%s", err, out.String())
		}
		return out.String()
	}

	out := sync()
	page := f.pages["kobo:"+libera]
	if len(page) != 2 || page[0] != "Prima frase, spezzata dal layout." || page[1] != "Seconda frase." {
		t.Errorf("page = %q", page)
	}
	if !strings.Contains(out, "Libera: Diventare grandi alla fine della storia: 2 new, 0 already there") {
		t.Errorf("output:\n%s", out)
	}
	first := f.requests[0]
	if first.Highlights[0].CreatedAt == "" || first.Highlights[0].Locator["source"] != "kobo" {
		t.Errorf("request lost the timestamp or locator: %+v", first.Highlights[0])
	}

	out = sync()
	if len(f.pages["kobo:"+libera]) != 2 {
		t.Errorf("second sync duplicated highlights: %q", f.pages["kobo:"+libera])
	}
	if !strings.Contains(out, "up to date (2)") {
		t.Errorf("second sync output:\n%s", out)
	}

	// A highlight made after the first sync is the only thing that lands.
	if _, err := db.Exec(`insert into Bookmark (BookmarkID, VolumeID, ContentID, StartContainerPath,
		StartContainerChildIndex, StartOffset, EndContainerPath, EndContainerChildIndex, EndOffset, Text,
		DateCreated, Type) values ('b-3', ?, ?, 'p', -99, 0, 'p', -99, 9, 'Terza frase.', '2026-12-14T09:00:00.000', 'highlight')`,
		libera, libera+"#(0)OEBPS/ch2.xhtml"); err != nil {
		t.Fatal(err)
	}
	out = sync()
	if page := f.pages["kobo:"+libera]; len(page) != 3 || page[2] != "Terza frase." {
		t.Errorf("page after a new highlight = %q", page)
	}
	if !strings.Contains(out, "1 new, 2 already there") {
		t.Errorf("third sync output:\n%s", out)
	}
}

func TestSendHighlightsSplitsLargeBooks(t *testing.T) {
	f, c := newFake(t)
	book := Book{Key: "kobo:big", Title: "Big"}
	for i := range 1201 {
		book.Highlights = append(book.Highlights, Highlight{ID: fmt.Sprint("h-", i), Text: fmt.Sprint("line ", i)})
	}
	applied, skipped, err := c.sendHighlights(context.Background(), book)
	if err != nil || applied != 1201 || skipped != 0 {
		t.Fatalf("applied %d, skipped %d, err %v", applied, skipped, err)
	}
	if len(f.requests) != 3 {
		t.Errorf("sent %d requests, want 3", len(f.requests))
	}
	if page := f.pages["kobo:big"]; page[0] != "line 0" || page[1200] != "line 1200" {
		t.Errorf("batches landed out of order: first %q, last %q", page[0], page[1200])
	}
}

func TestSyncKeepsGoingPastAFailedBook(t *testing.T) {
	f, c := newFake(t)
	f.trashed["kobo:a"] = true
	books := []Book{
		{Key: "kobo:a", Title: "Trashed", Highlights: []Highlight{{ID: "1", Text: "x"}}},
		{Key: "kobo:b", Title: "", Highlights: []Highlight{{ID: "2", Text: "y"}}},
	}
	var out bytes.Buffer
	err := syncBooks(context.Background(), c, books, &out)
	if err == nil || !strings.Contains(err.Error(), "1 of 2 books") {
		t.Errorf("err = %v; a failed book should fail the run", err)
	}
	if !strings.Contains(out.String(), "Trashed: failed: the page for this book is in the trash") {
		t.Errorf("output should carry the server's reason:\n%s", out.String())
	}
	// The untitled book still sent an explicit empty title, which the server requires.
	if len(f.pages["kobo:b"]) != 1 {
		t.Errorf("the book after the failure did not sync:\n%s", out.String())
	}
}

func TestFrameworkRejectionIsReadable(t *testing.T) {
	_, c := newFake(t)
	book := Book{Key: "kobo:x", Title: "X", Highlights: []Highlight{{ID: "1", Text: "x", CreatedAt: "2026-12-14T02:19:51.150"}}}
	_, _, err := c.sendHighlights(context.Background(), book)
	if err == nil || !strings.Contains(err.Error(), "422: Failed to deserialize") || !strings.Contains(err.Error(), "created_at") {
		t.Errorf("err = %v; a plain-text rejection should be passed on, not swallowed", err)
	}
}

func TestBadTokenIsReported(t *testing.T) {
	_, c := newFake(t)
	c.Token = "snp_revoked"
	err := c.check(context.Background())
	if apiErr, ok := err.(*APIError); !ok || apiErr.Status != http.StatusUnauthorized {
		t.Errorf("err = %#v; want a 401 APIError", err)
	}
}
