// kobo-selfnote sends the highlights made in a Kobo's stock reader to a
// Selfnote instance. It runs on a computer with the Kobo plugged in, or on the
// Kobo itself.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"

	"golang.org/x/term"
)

const usage = `kobo-selfnote sends the highlights on a Kobo to your Selfnote.

Usage:
  kobo-selfnote login             connect to a Selfnote instance and keep a token
  kobo-selfnote sync              send the highlights Selfnote does not have yet
  kobo-selfnote install-agent     (macOS) sync whenever the Kobo is plugged in
  kobo-selfnote uninstall-agent   (macOS) remove that agent

Run a command with -h for its flags.
`

func main() {
	if len(os.Args) < 2 {
		fmt.Fprint(os.Stderr, usage)
		os.Exit(2)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	var err error
	switch cmd, args := os.Args[1], os.Args[2:]; cmd {
	case "login":
		err = cmdLogin(ctx, args)
	case "sync":
		err = cmdSync(ctx, args)
	case "install-agent":
		err = cmdInstallAgent(args)
	case "uninstall-agent":
		err = uninstallAgent()
	case "-h", "--help", "help":
		fmt.Print(usage)
	default:
		fmt.Fprintf(os.Stderr, "unknown command %q\n\n%s", cmd, usage)
		os.Exit(2)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "kobo-selfnote:", err)
		if errors.As(err, &transientError{}) {
			os.Exit(exitTransient)
		}
		os.Exit(1)
	}
}

// exitTransient (EX_TEMPFAIL) tells kobo/run.sh that trying again may work.
// Every other failure is final until something changes.
const exitTransient = 75

// exitOnInterrupt makes Ctrl-C end the program while a prompt is waiting on
// the terminal: a blocked read never looks at the context, and a password
// prompt has echo switched off. The returned func stands it down once the
// prompts are done and the context can do its job.
func exitOnInterrupt(ctx context.Context) (standDown func()) {
	fd := int(os.Stdin.Fd())
	state, _ := term.GetState(fd) // nil when stdin is not a terminal
	done := make(chan struct{})
	go func() {
		select {
		case <-ctx.Done():
			if state != nil {
				term.Restore(fd, state)
			}
			fmt.Fprintln(os.Stderr)
			os.Exit(130)
		case <-done:
		}
	}()
	return func() { close(done) }
}

// Config is everything kept between runs.
type Config struct {
	// API base, e.g. "https://notes.example.com/api".
	BaseURL string `json:"base_url"`
	Token   string `json:"token"`
}

func configPath(explicit string) (string, error) {
	if explicit != "" {
		return explicit, nil
	}
	if env := os.Getenv("KOBO_SELFNOTE_CONFIG"); env != "" {
		return env, nil
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("no config directory here; pass -config: %w", err)
	}
	return filepath.Join(dir, "kobo-selfnote", "config.json"), nil
}

func loadConfig(path string) (Config, error) {
	var c Config
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return c, errors.New("not connected yet; run: kobo-selfnote login")
	}
	if err != nil {
		return c, err
	}
	if err := json.Unmarshal(raw, &c); err != nil {
		return c, fmt.Errorf("%s: %w", path, err)
	}
	if c.BaseURL == "" || c.Token == "" {
		return c, fmt.Errorf("%s is incomplete; run: kobo-selfnote login", path)
	}
	return c, nil
}

func saveConfig(path string, c Config) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, append(raw, '\n'), 0o600)
}

func cmdLogin(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("login", flag.ExitOnError)
	rawURL := fs.String("url", "", "your Selfnote address, e.g. selfnote.example.com")
	email := fs.String("email", "", "account email")
	token := fs.String("token", "", "use this personal access token (snp_...) instead of logging in")
	cfgFlag := fs.String("config", "", "where to keep the connection")
	fs.Parse(args)

	path, err := configPath(*cfgFlag)
	if err != nil {
		return err
	}
	in := bufio.NewReader(os.Stdin)
	prompting := sync.OnceFunc(exitOnInterrupt(ctx))
	defer prompting()
	if *rawURL == "" {
		if *rawURL, err = prompt(in, "Selfnote address: "); err != nil {
			return err
		}
	}
	baseURL, err := normaliseBaseURL(*rawURL)
	if err != nil {
		return err
	}

	if *token == "" {
		if *email == "" {
			if *email, err = prompt(in, "Email: "); err != nil {
				return err
			}
		}
		password, err := promptPassword(in, "Password: ")
		if err != nil {
			return err
		}
		prompting()
		host, _ := os.Hostname()
		if *token, err = login(ctx, baseURL, *email, password, strings.TrimSpace("Kobo highlights "+host)); err != nil {
			return fmt.Errorf("logging in: %w", err)
		}
	}

	if err := newClient(baseURL, *token).check(ctx); err != nil {
		return fmt.Errorf("checking the token: %w", err)
	}
	if err := saveConfig(path, Config{BaseURL: baseURL, Token: *token}); err != nil {
		return err
	}
	fmt.Printf("Connected to %s. Token saved in %s\n", baseURL, path)
	return nil
}

func prompt(in *bufio.Reader, label string) (string, error) {
	fmt.Fprint(os.Stderr, label)
	line, err := in.ReadString('\n')
	if err != nil && line == "" {
		fmt.Fprintln(os.Stderr)
		if errors.Is(err, io.EOF) {
			return "", errors.New("nothing to read the answer from; run login in a terminal, or pass -token")
		}
		return "", err
	}
	return strings.TrimSpace(line), nil
}

func promptPassword(in *bufio.Reader, label string) (string, error) {
	fd := int(os.Stdin.Fd())
	if !term.IsTerminal(fd) {
		// Piped in, as when a script drives the login.
		line, err := in.ReadString('\n')
		if err != nil && line == "" {
			return "", err
		}
		return strings.TrimRight(line, "\r\n"), nil
	}
	fmt.Fprint(os.Stderr, label)
	raw, err := term.ReadPassword(fd)
	fmt.Fprintln(os.Stderr)
	return string(raw), err
}

func cmdSync(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("sync", flag.ExitOnError)
	dbFlag := fs.String("db", "", "path to KoboReader.sqlite (default: find a connected Kobo)")
	cfgFlag := fs.String("config", "", "where the connection is kept")
	dryRun := fs.Bool("dry-run", false, "show what would be sent without sending it")
	ifPresent := fs.Bool("if-present", false, "exit quietly when no Kobo is connected")
	fs.Parse(args)

	dbPath, err := findDB(*dbFlag)
	if errors.Is(err, errNoKobo) && *ifPresent {
		return nil
	}
	if err != nil {
		return err
	}
	books, err := readBooks(dbPath)
	if err != nil {
		return err
	}
	if *dryRun {
		printBooks(os.Stdout, books)
		return nil
	}

	path, err := configPath(*cfgFlag)
	if err != nil {
		return err
	}
	cfg, err := loadConfig(path)
	if err != nil {
		return err
	}
	return syncBooks(ctx, newClient(cfg.BaseURL, cfg.Token), books, os.Stdout)
}

// syncBooks sends each book in turn. One book failing (its page is in the
// trash, say) does not stop the others; the error is reported at the end. A
// failure that is not about the book stops the run, because every book after
// it would wait out the same timeout to fail the same way.
func syncBooks(ctx context.Context, c *Client, books []Book, out io.Writer) error {
	if len(books) == 0 {
		fmt.Fprintln(out, "No highlights on this Kobo yet.")
		return nil
	}
	failed := 0
	for _, b := range books {
		applied, skipped, err := c.sendHighlights(ctx, b)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		var apiErr *APIError
		switch {
		case err != nil && !errors.As(err, &apiErr):
			// No answer at all: the network, DNS or TLS.
			return transientError{fmt.Errorf("could not reach %s: %w", c.BaseURL, err)}
		case err != nil && apiErr.Status == http.StatusUnauthorized:
			return fmt.Errorf("%w; run: kobo-selfnote login", err)
		case err != nil && (apiErr.Status == http.StatusBadGateway ||
			apiErr.Status == http.StatusServiceUnavailable || apiErr.Status == http.StatusGatewayTimeout):
			// The proxy answered for an API that is down or restarting.
			return transientError{fmt.Errorf("%s is not answering: %w", c.BaseURL, err)}
		case err != nil:
			failed++
			fmt.Fprintf(out, "%s: failed: %v\n", displayTitle(b), err)
		case applied == 0:
			fmt.Fprintf(out, "%s: up to date (%d)\n", displayTitle(b), skipped)
		default:
			fmt.Fprintf(out, "%s: %d new, %d already there\n", displayTitle(b), applied, skipped)
		}
	}
	if failed > 0 {
		return fmt.Errorf("%d of %d books did not sync", failed, len(books))
	}
	return nil
}

func printBooks(out io.Writer, books []Book) {
	if len(books) == 0 {
		fmt.Fprintln(out, "No highlights on this Kobo yet.")
		return
	}
	for _, b := range books {
		fmt.Fprintf(out, "%s (%d)\n", displayTitle(b), len(b.Highlights))
		for _, h := range b.Highlights {
			fmt.Fprintf(out, "  > %s\n", h.Text)
			if h.Note != "" {
				fmt.Fprintf(out, "    %s\n", h.Note)
			}
		}
	}
}

func displayTitle(b Book) string {
	if b.Title == "" {
		return "Untitled book"
	}
	return b.Title
}
