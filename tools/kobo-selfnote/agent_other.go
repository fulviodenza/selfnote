//go:build !darwin

package main

import "errors"

var errAgentUnsupported = errors.New("the plug-in agent is macOS only")

func cmdInstallAgent([]string) error { return errAgentUnsupported }

func uninstallAgent() error { return errAgentUnsupported }
