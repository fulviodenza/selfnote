# kobo-selfnote

Sends the passages you highlight in a Kobo's stock reader to your Selfnote. Each book gets
a page, each highlight becomes a quote on it, and a note you typed on the Kobo lands under
its quote. The Kobo keeps its own reader, so store books and their DRM keep working.

It reads the `Bookmark` table of the Kobo's `KoboReader.sqlite` and posts to
`POST /integrations/highlights`. The server keeps a ledger of highlight ids, so every sync
sends everything and only what is new is written. Nothing is stored locally except the
access token.

It is a Go module of its own, with no part in the pnpm or Cargo workspaces. Everything
below runs from this directory and needs Go 1.27 or newer.

## Use it over USB

```sh
make build
./bin/kobo-selfnote login            # address, email, password; keeps only a token
./bin/kobo-selfnote sync -dry-run    # with the Kobo plugged in: what would be sent
./bin/kobo-selfnote sync
./bin/kobo-selfnote install-agent    # macOS: sync by itself whenever the Kobo is plugged in
```

`login -token snp_...` stores a personal access token you minted yourself (Connections, in
the web app) instead of asking for a password. The token is kept in
`kobo-selfnote/config.json` under your user config directory; `-config` or
`KOBO_SELFNOTE_CONFIG` moves it.

The Kobo is never written to. The database is copied to a temp directory and read there.

## On the Kobo itself

Installed on the Kobo, it syncs by itself every time the Kobo connects to Wi-Fi. No cable,
no computer.

```sh
make kobo-install KOBO=192.168.1.42     # the Kobo's address, from Settings > Device information
make kobo-uninstall KOBO=192.168.1.42   # take it all off again
```

`make kobo-install` builds `dist/kobo-selfnote-armv7`, a static binary for the Kobo's CPU,
and puts it on the device over SSH. That needs SSH on the Kobo, set up once:

1. Plug the Kobo in and rename `.kobo/ssh-disabled` to `ssh-enabled`. Eject and restart it.
2. With the Kobo on Wi-Fi, run `ssh root@<address>`. The first login asks you to set a
   root password. Until you do, anyone on the network can log in without one.
3. In that shell, add your public key, since `ssh-copy-id` does not work against it:

   ```sh
   mkdir -p ~/.ssh && chmod 700 ~/.ssh
   echo 'ssh-ed25519 AAAA... you@computer' >> ~/.ssh/authorized_keys
   chmod 600 ~/.ssh/authorized_keys
   ```

Keep the Kobo awake while installing; it drops Wi-Fi when idle.

What gets installed, all on the Kobo's system partition:

- `/usr/local/kobo-selfnote/kobo-selfnote`, the ARM build.
- `/usr/local/kobo-selfnote/config.json`, the connection from `login` on this computer.
  One already there is left alone, so the Kobo can have a token of its own:
  `kobo-selfnote login -config /usr/local/kobo-selfnote/config.json`, run on the Kobo.
- `/usr/local/kobo-selfnote/run.sh`, which runs one sync and logs it to `sync.log` beside it.
- `/libexec/dhcpcd-hooks/90-kobo-selfnote`, which starts `run.sh` when Wi-Fi gets an address.
  Kobo's own clock sync (`50-ntpdate`) hooks in the same way.

The Kobo only turns Wi-Fi on when something asks for it, so a highlight goes out the next
time it connects: when you tap Sync, open the store, or it wakes with Wi-Fi on. A firmware
update can remove the hook; run `make kobo-install` again if syncing stops.

Each sync copies the library database into `/tmp`, which is RAM on a Kobo, for as long as
it takes to read it. That is 0.6 MB for a hundred books; a library large enough to make
the database hundreds of megabytes will not fit.

Checked on one Kobo, firmware 4.46.23852. Kobo's sshd forces root through a setup script
that drops the requested command, so `scp` and `ssh host command` do not work there;
`kobo/install.sh` feeds everything to that shell on stdin.

## What it does not do

- A note added or edited on a highlight after that highlight has synced does not update
  the page: the server skips ids it has already seen.
- Deleting a highlight on the Kobo does not remove its quote from the page.
- Dog-ears and stylus markup are skipped.
- A book you copied onto the Kobo yourself is known by its file path. Rename or move the
  file and the Kobo treats it as a new book, which gets a new page.
- Running `login` again mints another token with the same name. Revoke the old one under
  Connections in the web app.

## Tests

```sh
make test    # go vet and go test
```
