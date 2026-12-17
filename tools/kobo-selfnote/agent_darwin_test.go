package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestAgentPlistIsValid(t *testing.T) {
	// Paths a person could really have: a space, an ampersand, an angle bracket.
	plist := agentPlist("/Users/me/My Tools/kobo-selfnote", "/Users/me/R&D <x>/config.json", "/Users/me/Library/Logs/kobo-selfnote.log")
	path := filepath.Join(t.TempDir(), agentLabel+".plist")
	if err := os.WriteFile(path, plist, 0o644); err != nil {
		t.Fatal(err)
	}
	if out, err := exec.Command("plutil", "-lint", path).CombinedOutput(); err != nil {
		t.Fatalf("plutil rejected the plist: %v: %s", err, out)
	}
	out, err := exec.Command("plutil", "-extract", "ProgramArguments", "json", "-o", "-", path).Output()
	if err != nil {
		t.Fatal(err)
	}
	want := `["/Users/me/My Tools/kobo-selfnote","sync","-if-present","-config","/Users/me/R&D <x>/config.json"]`
	if got := strings.ReplaceAll(strings.TrimSpace(string(out)), `\/`, "/"); got != want {
		t.Errorf("ProgramArguments = %s\nwant %s", got, want)
	}
}
