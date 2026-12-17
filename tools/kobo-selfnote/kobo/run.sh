#!/bin/sh
# Runs one sync on the Kobo and keeps a short log of it. The dhcpcd hook starts
# this each time Wi-Fi gets an address; it is safe to run by hand too.
DIR=/usr/local/kobo-selfnote
LOG=$DIR/sync.log

# One at a time: dhcpcd reports several events for a single connection.
exec 9>/tmp/kobo-selfnote.lock
flock -n 9 || exit 0

{
	echo "--- $(date '+%Y-%m-%d %H:%M:%S')"
	# The address arrives a moment before the network is usable, and Nickel can
	# be mid-write when the database is copied. Either clears up on a retry.
	tries=0
	until "$DIR/kobo-selfnote" sync -if-present -config "$DIR/config.json"; do
		tries=$((tries + 1))
		[ "$tries" -ge 3 ] && break
		sleep 10
	done
} >>"$LOG" 2>&1

tail -n 200 "$LOG" >"$LOG.tmp" && mv "$LOG.tmp" "$LOG"
