package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	// The Kobo's root filesystem is not guaranteed to carry a CA bundle Go can
	// find. This one is only used when the system has none.
	_ "golang.org/x/crypto/x509roots/fallback"
)

// The server rejects larger batches outright.
const maxBatch = 500

// Client talks to a Selfnote instance's REST API.
type Client struct {
	BaseURL string
	Token   string
	HTTP    *http.Client
}

func newClient(baseURL, token string) *Client {
	// Generous: the server shells out to a Node helper to build each page edit.
	return &Client{BaseURL: baseURL, Token: token, HTTP: &http.Client{Timeout: 90 * time.Second}}
}

// APIError is a non-2xx answer. Message is the server's own text, which is
// written for people.
type APIError struct {
	Status  int
	Message string
}

func (e *APIError) Error() string {
	if e.Message != "" {
		return e.Message
	}
	return fmt.Sprintf("the server answered %d", e.Status)
}

// normaliseBaseURL accepts what a person types ("notes.example.com") and
// returns the API base. It mirrors normaliseBaseUrl in
// apps/ereader/src/selfnote.ts: an instance serves REST under /api, and https
// is the default so a password never goes out in the clear by accident.
func normaliseBaseURL(input string) (string, error) {
	trimmed := strings.TrimSpace(input)
	if strings.Trim(trimmed, "/") == "" {
		return "", errors.New("enter your Selfnote address")
	}
	// Before any slashes are trimmed, or a bare "https://" loses its scheme.
	lower := strings.ToLower(trimmed)
	if !strings.HasPrefix(lower, "http://") && !strings.HasPrefix(lower, "https://") {
		trimmed = "https://" + trimmed
	}
	u, err := url.Parse(trimmed)
	if err != nil || u.Hostname() == "" {
		return "", errors.New("that does not look like an address")
	}
	p := strings.TrimRight(u.Path, "/")
	if !strings.HasSuffix(p, "/api") {
		p += "/api"
	}
	return u.Scheme + "://" + u.Host + p, nil
}

func (c *Client) do(ctx context.Context, method, path string, in, out any) error {
	var body io.Reader
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.BaseURL+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("content-type", "application/json")
	if c.Token != "" {
		req.Header.Set("authorization", "Bearer "+c.Token)
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return err
	}
	if res.StatusCode < 200 || res.StatusCode > 299 {
		var e struct {
			Error string `json:"error"`
		}
		if json.Unmarshal(raw, &e) != nil || e.Error == "" {
			// A body the handler never saw is rejected by the framework in
			// plain text, and that text is the only clue to what was wrong.
			if text := strings.TrimSpace(string(raw)); text != "" && len(text) <= 300 {
				e.Error = fmt.Sprintf("%d: %s", res.StatusCode, text)
			}
		}
		return &APIError{Status: res.StatusCode, Message: e.Error}
	}
	if out == nil || len(raw) == 0 {
		return nil
	}
	return json.Unmarshal(raw, out)
}

// login trades an email and password for a personal access token and returns
// only the token. The password is never stored and the session it opened is
// dropped, so the user can revoke this device from their account page without
// changing their password.
func login(ctx context.Context, baseURL, email, password, tokenName string) (string, error) {
	c := newClient(baseURL, "")
	var session struct {
		AccessToken string `json:"access_token"`
	}
	creds := map[string]string{"email": strings.TrimSpace(email), "password": password}
	if err := c.do(ctx, http.MethodPost, "/auth/login", creds, &session); err != nil {
		return "", err
	}
	c.Token = session.AccessToken
	// Before minting: a token made for an account that then fails this check
	// would be live on the server and stored nowhere.
	if err := c.check(ctx); err != nil {
		return "", err
	}
	var minted struct {
		Token string `json:"token"`
	}
	if err := c.do(ctx, http.MethodPost, "/auth/tokens", map[string]string{"name": tokenName}, &minted); err != nil {
		return "", err
	}
	if minted.Token == "" {
		return "", errors.New("the server did not return a token")
	}
	return minted.Token, nil
}

// check confirms the token works and the account has somewhere to put a page.
func (c *Client) check(ctx context.Context) error {
	var workspaces []struct {
		ID string `json:"id"`
	}
	if err := c.do(ctx, http.MethodGet, "/workspaces", nil, &workspaces); err != nil {
		return err
	}
	if len(workspaces) == 0 {
		return errors.New("this account has no workspace yet; create one in Selfnote first")
	}
	return nil
}

type ingestRequest struct {
	Book       Book        `json:"book"`
	Highlights []Highlight `json:"highlights"`
}

type ingestResult struct {
	DocumentID string `json:"document_id"`
	Applied    int    `json:"applied"`
	Skipped    int    `json:"skipped"`
}

// sendHighlights pushes one book's highlights onto that book's page, creating
// the page the first time. The server keeps a ledger of highlight ids, so
// sending everything every time is safe and is how a dropped response recovers.
func (c *Client) sendHighlights(ctx context.Context, book Book) (applied, skipped int, err error) {
	for start := 0; start < len(book.Highlights); start += maxBatch {
		end := min(start+maxBatch, len(book.Highlights))
		var res ingestResult
		req := ingestRequest{Book: book, Highlights: book.Highlights[start:end]}
		if err := c.do(ctx, http.MethodPost, "/integrations/highlights", req, &res); err != nil {
			return applied, skipped, err
		}
		applied += res.Applied
		skipped += res.Skipped
	}
	return applied, skipped, nil
}
