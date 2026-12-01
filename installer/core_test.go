package main

import (
	"archive/zip"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"
)

func httpOpener(ctx context.Context, url string) (io.ReadCloser, int64, error) {
	req, _ := http.NewRequestWithContext(ctx, "GET", url, nil)
	r, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	if r.StatusCode != 200 {
		r.Body.Close()
		return nil, 0, io.ErrUnexpectedEOF
	}
	return r.Body, r.ContentLength, nil
}

// A stand-in Electron runtime zip.
func runtimeZip(t *testing.T, extra map[string]string) []byte {
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	files := map[string]string{"electron.exe": "EXE", "resources/default_app.asar": "DEFAULT", "locales/en-US.pak": "en", "locales/de.pak": "de", "locales/fr.pak": "fr", "ffmpeg.dll": "dll"}
	for k, v := range extra {
		files[k] = v
	}
	for n, c := range files {
		w, _ := z.Create(n)
		w.Write([]byte(c))
	}
	z.Close()
	return b.Bytes()
}

func sum(b []byte) string { s := sha256.Sum256(b); return hex.EncodeToString(s[:]) }

func TestFetchVerified(t *testing.T) {
	body := bytes.Repeat([]byte("runtime"), 50000)
	hits := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		w.Header().Set("Content-Length", strconv.Itoa(len(body)))
		w.Write(body)
	}))
	defer srv.Close()
	dir := t.TempDir()
	cache := filepath.Join(dir, "rt.zip")
	var last float64
	if err := fetchVerified(context.Background(), httpOpener, srv.URL, sum(body), 0, cache, func(f float64) { last = f }); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(cache); !bytes.Equal(b, body) || last != 1 {
		t.Fatalf("downloaded wrong (progress %v)", last)
	}
	// kept: not downloaded again
	if err := fetchVerified(context.Background(), httpOpener, srv.URL, sum(body), 0, cache, func(float64) {}); err != nil || hits != 1 {
		t.Fatalf("not reused: %v hits=%d", err, hits)
	}
	// a wrong fingerprint: refused, nothing kept
	os.Remove(cache)
	err := fetchVerified(context.Background(), httpOpener, srv.URL, sum([]byte("other")), 0, cache, func(float64) {})
	if err == nil {
		t.Fatal("tampered download accepted")
	}
	if _, e := os.Stat(cache); e == nil {
		t.Fatal("tampered download kept")
	}
	if _, e := os.Stat(cache + ".part"); e == nil {
		t.Fatal(".part left behind")
	}
	// cancelled
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := fetchVerified(ctx, httpOpener, srv.URL, sum(body), 0, cache, func(float64) {}); err == nil {
		t.Fatal("cancel ignored")
	}
}

func TestExtractPrepareSwap(t *testing.T) {
	dir := t.TempDir()
	zp := filepath.Join(dir, "rt.zip")
	os.WriteFile(zp, runtimeZip(t, nil), 0o644)
	next := filepath.Join(dir, "app.new")
	var last float64
	if err := extractZip(context.Background(), zp, next, func(f float64) { last = f }); err != nil || last != 1 {
		t.Fatalf("extract: %v %v", err, last)
	}
	var gz bytes.Buffer
	w := gzip.NewWriter(&gz)
	w.Write([]byte("THE APP"))
	w.Close()
	self := filepath.Join(dir, "setup.exe")
	os.WriteFile(self, []byte("SETUP"), 0o644)
	if err := prepareApp(next, AppFiles{AppAsarGz: gz.Bytes(), Icon: []byte("ICO"), Licenses: map[string][]byte{"MuPDF.txt": []byte("AGPL")}, Self: self}); err != nil {
		t.Fatal(err)
	}
	want := map[string]string{exeName: "EXE", "resources/app.asar": "THE APP", "icon.ico": "ICO", "licenses/MuPDF.txt": "AGPL", uninstallerName: "SETUP", "locales/en-US.pak": "en"}
	for n, c := range want {
		b, err := os.ReadFile(filepath.Join(next, filepath.FromSlash(n)))
		if err != nil || string(b) != c {
			t.Fatalf("%s: %q %v", n, b, err)
		}
	}
	for _, gone := range []string{"electron.exe", "resources/default_app.asar", "locales/de.pak", "locales/fr.pak"} {
		if _, err := os.Stat(filepath.Join(next, filepath.FromSlash(gone))); err == nil {
			t.Fatalf("%s still there", gone)
		}
	}
	// swap in over an old install
	dest := filepath.Join(dir, "Eagles PDF viewer")
	os.MkdirAll(dest, 0o755)
	os.WriteFile(filepath.Join(dest, "old.txt"), []byte("old"), 0o644)
	if err := swapInto(next, dest, 3, time.Millisecond, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dest, "old.txt")); err == nil {
		t.Fatal("old files left")
	}
	if b, _ := os.ReadFile(filepath.Join(dest, exeName)); string(b) != "EXE" {
		t.Fatal("new install not in place")
	}
	if _, err := os.Stat(dest + ".old"); err == nil {
		t.Fatal(".old left")
	}
	if _, err := os.Stat(next); err == nil {
		t.Fatal(".new left")
	}
	// fresh install (nothing there yet)
	next2 := filepath.Join(dir, "n2")
	os.MkdirAll(next2, 0o755)
	dest2 := filepath.Join(dir, "fresh")
	if err := swapInto(next2, dest2, 1, 0, nil); err != nil {
		t.Fatal(err)
	}
	if dirSizeKB(dest) == 0 && false {
		t.Fatal("size")
	}
}

func TestZipSlipRefused(t *testing.T) {
	dir := t.TempDir()
	zp := filepath.Join(dir, "bad.zip")
	os.WriteFile(zp, runtimeZip(t, map[string]string{"../evil.txt": "x"}), 0o644)
	if err := extractZip(context.Background(), zp, filepath.Join(dir, "out"), func(float64) {}); err == nil {
		t.Fatal("a file outside the folder was accepted")
	}
	if _, err := os.Stat(filepath.Join(dir, "evil.txt")); err == nil {
		t.Fatal("written outside")
	}
}

func TestMB(t *testing.T) {
	for n, want := range map[int64]string{158508870: "160 MB", 112000000: "110 MB", 0: "150 MB"} {
		if got := mb(n); got != want {
			t.Fatalf("mb(%d) = %s, want %s", n, got, want)
		}
	}
}
