package main

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

// Kobo's stock reader (Nickel) keeps the whole library, highlights included, in
// one SQLite file on the partition it exposes over USB.
const dbRelPath = ".kobo/KoboReader.sqlite"

var errNoKobo = errors.New("no Kobo found: plug it in, or pass -db")

// Highlight is one underlined passage, in the shape Selfnote's ingest takes.
type Highlight struct {
	// Nickel's BookmarkID. It never changes for the life of the highlight, which
	// is what lets the server drop anything it has already written.
	ID        string         `json:"id"`
	Text      string         `json:"text"`
	Note      string         `json:"note,omitempty"`
	Color     string         `json:"color,omitempty"`
	CreatedAt string         `json:"created_at,omitempty"`
	Locator   map[string]any `json:"locator,omitempty"`
}

// Book is a volume with at least one highlight.
type Book struct {
	Key        string      `json:"key"`
	Title      string      `json:"title"`
	Author     string      `json:"author,omitempty"`
	Highlights []Highlight `json:"-"`
}

// findDB locates the database: on the device itself, or on a Kobo mounted on
// the computer this runs on.
func findDB(explicit string) (string, error) {
	if explicit != "" {
		if _, err := os.Stat(explicit); err != nil {
			return "", err
		}
		return explicit, nil
	}
	for _, pattern := range []string{
		"/mnt/onboard/" + dbRelPath,   // on the Kobo
		"/Volumes/*/" + dbRelPath,     // macOS
		"/media/*/*/" + dbRelPath,     // Linux
		"/run/media/*/*/" + dbRelPath, // Linux, udisks2
	} {
		if matches, _ := filepath.Glob(pattern); len(matches) > 0 {
			return matches[0], nil
		}
	}
	return "", errNoKobo
}

// snapshot copies the database somewhere private before it is opened. The file
// is in WAL mode, so opening it in place makes SQLite create -shm and -wal
// files beside it: on the device's own storage over USB, and next to a database
// Nickel still has open when this runs on the Kobo. A copy cannot disturb
// either. It is as large as the library database (0.6 MB for a hundred books)
// and on the Kobo it sits in RAM for the length of one sync. If Nickel
// checkpoints mid-copy the snapshot can come out stale or unreadable; the next
// sync picks up whatever this one missed, because the server skips what it
// already has.
func snapshot(dbPath string) (string, func(), error) {
	dir, err := os.MkdirTemp("", "kobo-selfnote-")
	if err != nil {
		return "", nil, err
	}
	cleanup := func() { os.RemoveAll(dir) }
	dst := filepath.Join(dir, "KoboReader.sqlite")
	if err := copyFile(dbPath, dst); err != nil {
		cleanup()
		return "", nil, err
	}
	// Highlights made since the last checkpoint live only in the WAL.
	if err := copyFile(dbPath+"-wal", dst+"-wal"); err != nil && !errors.Is(err, os.ErrNotExist) {
		cleanup()
		return "", nil, err
	}
	return dst, cleanup, nil
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}

// transientError marks a failure that a retry a few seconds later can clear:
// a network that is not usable yet, or a database copied while Nickel was
// writing it. main exits with exitTransient for these, and nothing else.
type transientError struct{ err error }

func (e transientError) Error() string { return e.err.Error() }
func (e transientError) Unwrap() error { return e.err }

// highlightsQuery builds the read for the columns this Bookmark table has.
// Type, Color and Hidden were added by later firmware; a table without one is
// read as if every row held that column's default.
//
// Dog-ears and stylus markup share the table with highlights, and Type tells
// them apart. A hidden row is one Nickel no longer shows, so it is not sent:
// the server writes a highlight once and never takes it back.
func highlightsQuery(has map[string]bool) string {
	typ, color, visible := "'highlight'", "null", ""
	if has["type"] {
		typ = "coalesce(b.Type, 'highlight')"
	}
	if has["color"] {
		color = "b.Color"
	}
	if has["hidden"] {
		// Both spellings a BOOL column can hold in SQLite.
		visible = "\n  and lower(coalesce(b.Hidden, 0)) not in ('1', 'true')"
	}
	return `
select b.BookmarkID, b.VolumeID, b.ContentID, b.Text, b.Annotation, b.DateCreated,
       ` + color + `, b.ChapterProgress,
       b.StartContainerPath, b.StartOffset, b.EndContainerPath, b.EndOffset,
       c.Title, c.Attribution
from Bookmark b
left join content c on c.ContentID = b.VolumeID and c.ContentType = '6'
where ` + typ + ` in ('highlight', 'note')` + visible + `
  and trim(coalesce(b.Text, '')) <> ''
order by b.VolumeID, b.DateCreated, b.BookmarkID`
}

// bookmarkColumns lists the Bookmark table's columns, lower-cased.
func bookmarkColumns(db *sql.DB) (map[string]bool, error) {
	rows, err := db.Query("select name from pragma_table_info('Bookmark')")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	has := map[string]bool{}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		has[strings.ToLower(name)] = true
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(has) == 0 {
		return nil, errors.New("no Bookmark table in it")
	}
	return has, nil
}

// readBooks returns every book that has highlights, each with its highlights in
// the order they were made.
func readBooks(dbPath string) ([]Book, error) {
	copyPath, cleanup, err := snapshot(dbPath)
	if err != nil {
		return nil, fmt.Errorf("copying the Kobo database: %w", err)
	}
	defer cleanup()

	books, err := readSnapshot(copyPath)
	if err != nil {
		// A copy taken mid-write can fail in any of the reads; the next one
		// will not have been.
		return nil, transientError{fmt.Errorf("reading highlights: %w", err)}
	}
	return books, nil
}

func readSnapshot(copyPath string) ([]Book, error) {
	db, err := sql.Open("sqlite", copyPath)
	if err != nil {
		return nil, err
	}
	defer db.Close()

	has, err := bookmarkColumns(db)
	if err != nil {
		return nil, err
	}
	rows, err := db.Query(highlightsQuery(has))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var books []Book
	for rows.Next() {
		var (
			id, volume, content    string
			text, note, created    sql.NullString
			color                  sql.NullInt64
			progress               sql.NullFloat64
			startPath, endPath     string
			startOffset, endOffset int64
			title, author          sql.NullString
		)
		if err := rows.Scan(&id, &volume, &content, &text, &note, &created, &color, &progress,
			&startPath, &startOffset, &endPath, &endOffset, &title, &author); err != nil {
			return nil, err
		}
		// SQL trim only knows spaces. Text that is nothing but line breaks or
		// no-break spaces collapses to empty here, and the server refuses a
		// whole batch over one empty highlight.
		quote := collapseSpace(text.String)
		if quote == "" {
			continue
		}
		if len(books) == 0 || books[len(books)-1].Key != bookKey(volume) {
			books = append(books, Book{
				Key:    bookKey(volume),
				Title:  bookTitle(title.String, volume),
				Author: strings.TrimSpace(author.String),
			})
		}
		h := Highlight{
			ID:        id,
			Text:      quote,
			Note:      collapseSpace(note.String),
			CreatedAt: koboTime(created.String),
			Locator: map[string]any{
				"source":           "kobo",
				"content_id":       content,
				"start_path":       startPath,
				"start_offset":     startOffset,
				"end_path":         endPath,
				"end_offset":       endOffset,
				"chapter_progress": progress.Float64,
			},
		}
		// Nickel's own number, not a colour name: the numbering differs between
		// models, and the server records a highlight once and never revises it,
		// so a wrong guess here would be permanent.
		if color.Valid {
			h.Color = fmt.Sprintf("kobo:%d", color.Int64)
		}
		b := &books[len(books)-1]
		b.Highlights = append(b.Highlights, h)
	}
	return books, rows.Err()
}

// koboTime turns Nickel's timestamps into RFC 3339. Nickel writes UTC and
// usually leaves the offset off ("2026-12-14T02:19:51.150"), which a Selfnote
// API older than its lenient parser rejects, taking the whole batch with it.
// A value that cannot be read is dropped: the server only sorts by it.
func koboTime(s string) string {
	s = strings.TrimSpace(s)
	if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
		return t.UTC().Format(time.RFC3339Nano)
	}
	if t, err := time.Parse("2006-01-02T15:04:05.999999999", s); err == nil {
		return t.UTC().Format(time.RFC3339Nano)
	}
	return ""
}

// bookKey namespaces Nickel's VolumeID (a store UUID, or a file:// path for a
// sideloaded book) so it cannot collide with a key another client chose.
func bookKey(volumeID string) string { return "kobo:" + volumeID }

// bookTitle falls back to the file name when the library row is gone, which
// happens when a book is removed but its highlights are kept.
func bookTitle(title, volumeID string) string {
	if t := strings.TrimSpace(title); t != "" {
		return t
	}
	if rest, ok := strings.CutPrefix(volumeID, "file://"); ok {
		base := path.Base(rest)
		return strings.TrimSuffix(base, path.Ext(base))
	}
	return ""
}

// collapseSpace flattens the line breaks and indentation Nickel copies out of
// the book's layout. The server puts the text into one block verbatim, so
// anything left in would show up as stray gaps in the quote.
func collapseSpace(s string) string { return strings.Join(strings.Fields(s), " ") }
