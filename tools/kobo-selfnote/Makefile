.PHONY: build kobo kobo-install kobo-uninstall test

# For this computer: sync with the Kobo plugged in over USB.
build:
	go build -o bin/kobo-selfnote .

# For the Kobo itself: a static 32-bit ARM binary with no C dependencies.
kobo:
	CGO_ENABLED=0 GOOS=linux GOARCH=arm GOARM=7 go build -trimpath -ldflags "-s -w" -o dist/kobo-selfnote-armv7 .

# Onto the Kobo over SSH, so it syncs by itself on Wi-Fi: make kobo-install KOBO=192.168.1.42
kobo-install: kobo
	sh kobo/install.sh $(KOBO)

kobo-uninstall:
	sh kobo/install.sh $(KOBO) uninstall

test:
	go vet ./...
	go test ./...
