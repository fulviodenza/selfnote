#!/bin/sh
# Runs one sync on the Kobo and keeps a short log of it. The dhcpcd hook starts
# this each time Wi-Fi gets an address; it is safe to run by hand too.
DIR=/usr/local/kobo-selfnote
LOG=$DIR/sync.log

# One at a time: dhcpcd reports several events for a single connection.
exec 9>/tmp/kobo-selfnote.lock
flock -n 9 || exit 0

# A database copy left in RAM by a run that was killed or slept through.
rm -rf /tmp/kobo-selfnote-*

{
	echo "--- $(date '+%Y-%m-%d %H:%M:%S')"
	# The address arrives a moment before the network is usable, and Nickel can
	# be mid-write when the database is copied. The sync exits 75 for those and
	# a retry clears them; any other failure would only fail again.
	for try in 1 2 3; do
		[ "$try" -gt 1 ] && sleep 10
		"$DIR/kobo-selfnote" sync -if-present -config "$DIR/config.json"
		[ $? -eq 75 ] || break
	done
} >>"$LOG" 2>&1

tail -n 200 "$LOG" >"$LOG.tmp" && mv "$LOG.tmp" "$LOG"
