package main

import (
	"database/sql"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The Bookmark table exactly as firmware 4.46 creates it, and the columns of
// content this tool reads.
const fixtureSchema = `
CREATE TABLE Bookmark ( BookmarkID TEXT NOT NULL, VolumeID TEXT NOT NULL, ContentID TEXT NOT NULL, StartContainerPath TEXT NOT NULL, StartContainerChildIndex INTEGER NOT NULL, StartOffset INTEGER NOT NULL, EndContainerPath TEXT NOT NULL, EndContainerChildIndex INTEGER NOT NULL, EndOffset INTEGER NOT NULL, Text TEXT, Annotation TEXT, ExtraAnnotationData BLOB, DateCreated TEXT, ChapterProgress REAL NOT NULL DEFAULT 0, Hidden BOOL NOT NULL DEFAULT 0, Version TEXT, DateModified TEXT, Creator TEXT, UUID TEXT, UserID TEXT, SyncTime TEXT, Published BIT default false, ContextString TEXT, Type TEXT, Color INTEGER DEFAULT 0, PRIMARY KEY (BookmarkID) );
CREATE TABLE content ( ContentID TEXT NOT NULL, ContentType TEXT NOT NULL, MimeType TEXT NOT NULL, Title TEXT COLLATE NOCASE, Attribution TEXT COLLATE NOCASE, PRIMARY KEY (ContentID) );`

const (
	libera = "file:///mnt/onboard/Libera - Lea Ypi.epub"
	store  = "ebfd1ff3-692f-494c-ac2c-931607b85c90"
	gone   = "file:///mnt/onboard/Removed Book - Someone.epub"
)

// newFixture builds a database the way a running Kobo leaves it: in WAL mode
// with the newest rows not yet checkpointed into the main file. The returned
// handle keeps the WAL alive; closing it would checkpoint and hide the case.
func newFixture(t *testing.T) (string, *sql.DB) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "KoboReader.sqlite")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { db.Close() })
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	var mode string
	if err := db.QueryRow("pragma journal_mode=wal").Scan(&mode); err != nil || mode != "wal" {
		t.Fatalf("journal_mode = %q, %v", mode, err)
	}
	exec("pragma wal_autocheckpoint=0")
	exec(fixtureSchema)

	exec(`insert into content values (?, '6', 'application/epub+zip', 'Libera: Diventare grandi alla fine della storia', 'Lea Ypi')`, libera)
	exec(`insert into content values (?, '6', 'application/x-kobo-epub+zip', 'Katabasis', 'R. F. Kuang,Giovanna Scocchera')`, store)
	// A chapter row sharing the volume's file must not be mistaken for the book.
	exec(`insert into content values (?, '9', 'application/xhtml+xml', 'Capitolo 1', null)`, libera+"#(0)OEBPS/ch1.xhtml")

	bookmark := func(id, volume, text string, note any, created string, typ any, color int) {
		exec(`insert into Bookmark (BookmarkID, VolumeID, ContentID, StartContainerPath, StartContainerChildIndex,
			StartOffset, EndContainerPath, EndContainerChildIndex, EndOffset, Text, Annotation, DateCreated,
			ChapterProgress, Type, Color)
			values (?, ?, ?, 'span#kobo\.12\.1', -99, 4, 'span#kobo\.12\.3', -99, 20, ?, ?, ?, 0.25, ?, ?)`,
			id, volume, volume+"#(0)OEBPS/ch1.xhtml", text, note, created, typ, color)
	}
	// Inserted out of order: reading order comes from DateCreated.
	bookmark("b-2", libera, "Seconda frase.", "una nota\nsu due righe", "2026-12-13T21:10:00.000", "note", 2)
	bookmark("b-1", libera, "  Prima frase,\n      spezzata dal layout.  ", nil, "2026-12-13T21:05:00.000", "highlight", 0)
	bookmark("b-dogear", libera, "Testo della pagina", nil, "2026-12-13T21:06:00.000", "dogear", 0)
	bookmark("b-markup", libera, "", nil, "2026-12-13T21:07:00.000", "markup", 0)
	bookmark("b-empty", libera, "   ", nil, "2026-12-13T21:08:00.000", "highlight", 0)
	// Blank to a reader, not to SQL's trim: a line break and a no-break space.
	bookmark("b-blank", libera, "\n ", nil, "2026-12-13T21:08:30.000", "highlight", 0)
	bookmark("b-hidden", libera, "Tolta dal lettore.", nil, "2026-12-13T21:09:00.000", "highlight", 0)
	exec(`update Bookmark set Hidden = 1 where BookmarkID = 'b-hidden'`)
	bookmark("b-hidden-text", libera, "Tolta anche questa.", nil, "2026-12-13T21:09:30.000", "highlight", 0)
	exec(`update Bookmark set Hidden = 'true' where BookmarkID = 'b-hidden-text'`)
	bookmark("s-1", store, "Hell is other academics.", nil, "2026-12-14T08:00:00Z", nil, 0)
	bookmark("g-1", gone, "Still here.", nil, "2026-12-01T10:00:00.000", "highlight", 0)

	if _, err := os.Stat(path + "-wal"); err != nil {
		t.Fatalf("fixture has no WAL, so it does not exercise the live-device case: %v", err)
	}
	return path, db
}

func TestReadBooks(t *testing.T) {
	path, _ := newFixture(t)
	books, err := readBooks(path)
	if err != nil {
		t.Fatal(err)
	}
	byKey := map[string]Book{}
	for _, b := range books {
		byKey[b.Key] = b
	}
	if len(books) != 3 || len(byKey) != 3 {
		t.Fatalf("got %d books, want 3: %+v", len(books), books)
	}

	b := byKey["kobo:"+libera]
	if b.Title != "Libera: Diventare grandi alla fine della storia" || b.Author != "Lea Ypi" {
		t.Errorf("sideloaded book metadata = %q by %q", b.Title, b.Author)
	}
	if len(b.Highlights) != 2 {
		t.Fatalf("got %d highlights, want 2 (dog-ear, markup, blank and hidden excluded): %+v", len(b.Highlights), b.Highlights)
	}
	first, second := b.Highlights[0], b.Highlights[1]
	if first.ID != "b-1" || second.ID != "b-2" {
		t.Errorf("order = %s, %s; want reading order b-1, b-2", first.ID, second.ID)
	}
	if first.Text != "Prima frase, spezzata dal layout." {
		t.Errorf("text = %q; layout whitespace should be collapsed", first.Text)
	}
	if first.Note != "" || first.Color != "kobo:0" || first.CreatedAt != "2026-12-13T21:05:00Z" {
		t.Errorf("first = %+v", first)
	}
	if second.Note != "una nota su due righe" || second.Color != "kobo:2" {
		t.Errorf("second = %+v", second)
	}
	if first.Locator["content_id"] != libera+"#(0)OEBPS/ch1.xhtml" || first.Locator["start_offset"] != int64(4) {
		t.Errorf("locator = %+v", first.Locator)
	}

	if s := byKey["kobo:"+store]; s.Title != "Katabasis" || len(s.Highlights) != 1 || s.Highlights[0].ID != "s-1" {
		t.Errorf("store book with a null Type = %+v", s)
	}
	if g := byKey["kobo:"+gone]; g.Title != "Removed Book - Someone" || g.Author != "" {
		t.Errorf("book with no library row = %q by %q; want the file name", g.Title, g.Author)
	}
}

// A Bookmark table from before Type, Color and Hidden existed still reads, and
// every row in it is a highlight.
func TestReadBooksOnAnOlderSchema(t *testing.T) {
	path := filepath.Join(t.TempDir(), "KoboReader.sqlite")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, q := range []string{
		`CREATE TABLE Bookmark ( BookmarkID TEXT NOT NULL, VolumeID TEXT NOT NULL, ContentID TEXT NOT NULL, StartContainerPath TEXT NOT NULL, StartContainerChildIndex INTEGER NOT NULL, StartOffset INTEGER NOT NULL, EndContainerPath TEXT NOT NULL, EndContainerChildIndex INTEGER NOT NULL, EndOffset INTEGER NOT NULL, Text TEXT, Annotation TEXT, ExtraAnnotationData BLOB, DateCreated TEXT, ChapterProgress REAL NOT NULL DEFAULT 0, PRIMARY KEY (BookmarkID) )`,
		`CREATE TABLE content ( ContentID TEXT NOT NULL, ContentType TEXT NOT NULL, MimeType TEXT NOT NULL, Title TEXT COLLATE NOCASE, Attribution TEXT COLLATE NOCASE, PRIMARY KEY (ContentID) )`,
		`insert into Bookmark values ('old-1', '` + libera + `', 'c', 'p', -99, 0, 'p', -99, 5, 'Una frase.', null, null, '2014-03-01T10:00:00.000', 0.5)`,
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	books, err := readBooks(path)
	if err != nil {
		t.Fatal(err)
	}
	if len(books) != 1 || len(books[0].Highlights) != 1 {
		t.Fatalf("books = %+v", books)
	}
	if h := books[0].Highlights[0]; h.ID != "old-1" || h.Text != "Una frase." || h.Color != "" {
		t.Errorf("highlight = %+v; want it read, with no colour to report", h)
	}
}

func TestReadBooksSaysWhenItIsNotAKoboDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "other.sqlite")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`create table notes (id integer)`); err != nil {
		t.Fatal(err)
	}
	if _, err := readBooks(path); err == nil || !strings.Contains(err.Error(), "no Bookmark table") {
		t.Errorf("err = %v; want it to name the missing table", err)
	}
}

func TestReadBooksLeavesTheDeviceAlone(t *testing.T) {
	path, db := newFixture(t)
	db.Close() // checkpoints and removes the WAL, as a cleanly ejected Kobo has
	before, err := os.ReadDir(filepath.Dir(path))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := readBooks(path); err != nil {
		t.Fatal(err)
	}
	after, err := os.ReadDir(filepath.Dir(path))
	if err != nil {
		t.Fatal(err)
	}
	if len(after) != len(before) {
		t.Errorf("reading created files next to the database: before %v, after %v", before, after)
	}
}

func TestKoboTime(t *testing.T) {
	for in, want := range map[string]string{
		"2026-12-14T02:19:51.150":   "2026-12-14T02:19:51.15Z", // what the device really wrote
		"2026-12-14T02:14:14Z":      "2026-12-14T02:14:14Z",
		"2026-12-14T03:14:14+01:00": "2026-12-14T02:14:14Z",
		"2026-12-14T02:19:51":       "2026-12-14T02:19:51Z",
		"":                          "",
		"0000-00-00T00:00:00.000":   "",
	} {
		if got := koboTime(in); got != want {
			t.Errorf("koboTime(%q) = %q; want %q", in, got, want)
		}
	}
}

func TestFindDBExplicit(t *testing.T) {
	if _, err := findDB(filepath.Join(t.TempDir(), "missing.sqlite")); err == nil {
		t.Error("a -db path that does not exist should be an error, not a fallback")
	}
}
