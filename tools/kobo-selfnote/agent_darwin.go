package main

import (
	"bytes"
	"encoding/xml"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"time"
)

const agentLabel = "app.selfnote.kobo"

func agentPlistPath() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, "Library", "LaunchAgents", agentLabel+".plist"), nil
}

// agentPlist describes a launchd agent that runs a sync on every volume mount.
// launchd cannot filter by volume, so the sync itself exits quietly when the
// volume that appeared is not a Kobo.
func agentPlist(exe, configPath, logPath string) []byte {
	esc := func(s string) string {
		var b bytes.Buffer
		xml.EscapeText(&b, []byte(s))
		return b.String()
	}
	return []byte(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>` + agentLabel + `</string>
	<key>ProgramArguments</key>
	<array>
		<string>` + esc(exe) + `</string>
		<string>sync</string>
		<string>-if-present</string>
		<string>-config</string>
		<string>` + esc(configPath) + `</string>
	</array>
	<key>StartOnMount</key>
	<true/>
	<key>StandardOutPath</key>
	<string>` + esc(logPath) + `</string>
	<key>StandardErrorPath</key>
	<string>` + esc(logPath) + `</string>
</dict>
</plist>
`)
}

func cmdInstallAgent(args []string) error {
	fs := flag.NewFlagSet("install-agent", flag.ExitOnError)
	cfgFlag := fs.String("config", "", "where the connection is kept")
	fs.Parse(args)

	cfgPath, err := configPath(*cfgFlag)
	if err != nil {
		return err
	}
	if cfgPath, err = filepath.Abs(cfgPath); err != nil {
		return err
	}
	if _, err := loadConfig(cfgPath); err != nil {
		return err
	}
	// The agent keeps pointing at this binary, so it has to stay where it is.
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if exe, err = filepath.EvalSymlinks(exe); err != nil {
		return err
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	logPath := filepath.Join(home, "Library", "Logs", "kobo-selfnote.log")
	plistPath, err := agentPlistPath()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(plistPath), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(plistPath, agentPlist(exe, cfgPath, logPath), 0o644); err != nil {
		return err
	}

	domain := fmt.Sprintf("gui/%d", os.Getuid())
	// Replace a previous install; failing because there was none is fine.
	_ = exec.Command("launchctl", "bootout", domain+"/"+agentLabel).Run()
	// bootout returns before launchd has finished letting go of the old agent,
	// and a bootstrap that arrives in that window fails with an I/O error.
	var out []byte
	for attempt := 0; ; attempt++ {
		if out, err = exec.Command("launchctl", "bootstrap", domain, plistPath).CombinedOutput(); err == nil {
			break
		}
		if attempt == 4 {
			return fmt.Errorf("launchctl bootstrap: %v: %s", err, bytes.TrimSpace(out))
		}
		time.Sleep(300 * time.Millisecond)
	}
	fmt.Printf("Installed. Highlights sync when the Kobo is plugged in; log at %s\n", logPath)
	return nil
}

func uninstallAgent() error {
	plistPath, err := agentPlistPath()
	if err != nil {
		return err
	}
	_ = exec.Command("launchctl", "bootout", fmt.Sprintf("gui/%d/%s", os.Getuid(), agentLabel)).Run()
	if err := os.Remove(plistPath); err != nil && !os.IsNotExist(err) {
		return err
	}
	fmt.Println("Removed.")
	return nil
}
