#!/bin/sh
# Puts kobo-selfnote on a Kobo over SSH, or takes it off again.
#
#   kobo/install.sh <kobo-ip>             install or update
#   kobo/install.sh <kobo-ip> uninstall   remove everything this put there
#
# Kobo's sshd forces root through its own setup script, which ends in a plain
# shell and drops whatever command was asked for. So there is no scp and no
# "ssh host command": everything, the binary included, is fed to that shell on
# stdin.
set -eu

host=${1:?usage: kobo/install.sh <kobo-ip> [uninstall]}
action=${2:-install}
here=$(cd "$(dirname "$0")" && pwd)
bin=$here/../dist/kobo-selfnote-armv7

DIR=/usr/local/kobo-selfnote
HOOK=/libexec/dhcpcd-hooks/90-kobo-selfnote

remote() { ssh -T -o ConnectTimeout=10 "root@$host"; }

# put <local file> <remote path> <mode>: prints shell that recreates the file.
put() {
	echo "base64 -d >'$2.new' <<'KOBO_SELFNOTE_EOF'"
	base64 <"$1" | fold -w 76
	echo "KOBO_SELFNOTE_EOF"
	echo "chmod $3 '$2.new' && mv '$2.new' '$2'"
}

if [ "$action" = uninstall ]; then
	echo "rm -f $HOOK && rm -rf $DIR && echo 'Removed from the Kobo.'" | remote
	exit
fi
if [ "$action" != install ]; then
	echo "unknown action: $action" >&2
	exit 2
fi
if [ ! -f "$bin" ]; then
	echo "no $bin; run: make kobo" >&2
	exit 1
fi

# The connection made by "kobo-selfnote login" on this computer.
config=${KOBO_SELFNOTE_CONFIG:-}
if [ -z "$config" ]; then
	for c in "$HOME/Library/Application Support/kobo-selfnote/config.json" \
		"${XDG_CONFIG_HOME:-$HOME/.config}/kobo-selfnote/config.json"; do
		[ -f "$c" ] && config=$c && break
	done
fi

{
	echo "set -e"
	echo "mkdir -p $DIR && chmod 700 $DIR"
	put "$bin" "$DIR/kobo-selfnote" 755
	put "$here/run.sh" "$DIR/run.sh" 755
	# A connection already on the device stays: it may be a token of its own.
	if [ -n "$config" ] && [ -f "$config" ]; then
		echo "if [ ! -s $DIR/config.json ]; then"
		put "$config" "$DIR/config.json" 600
		echo "fi"
	fi
	# Proves the build runs on this Kobo and can read its library. 75 is a copy
	# caught mid-write, which the next sync will not be.
	echo "$DIR/kobo-selfnote sync -dry-run >/dev/null || [ \$? -eq 75 ]"
	# Last, so the hook never points at a half-installed sync.
	put "$here/dhcpcd-hook" "$HOOK" 444
	echo "[ -s $DIR/config.json ] || echo 'No connection on the Kobo yet: log in there with -config $DIR/config.json'"
	echo "echo 'Installed. Highlights sync each time the Kobo connects to Wi-Fi; log at $DIR/sync.log'"
} | remote
