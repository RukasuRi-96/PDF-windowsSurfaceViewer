// Eagles PDF viewer setup: the parts that don't need Windows (and are
// tested on any system): fetching the app runtime and checking it,
// unpacking it, putting the app's own files in, and swapping the new
// install in for the old one so a failure never leaves a half-removed app.
package main

import (
	"archive/zip"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Config is written by tools/build-win.js (payload/config.json).
type Config struct {
	Version        string `json:"version"`
	Electron       string `json:"electron"`
	ElectronURL    string `json:"electronUrl"`
	ElectronSHA256 string `json:"electronSha256"`
	ElectronSize   int64  `json:"electronSize"`
}

var errCancelled = errors.New("cancelled")

// Opener starts a download: the body and its size (0 if not known).
type Opener func(ctx context.Context, url string) (io.ReadCloser, int64, error)

func fileSHA256(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// fetchVerified makes sure `cache` holds the file at url with the given
// SHA-256: kept from an earlier run if it matches, else downloaded (to a
// .part file, checked, then renamed). prog gets 0..1.
func fetchVerified(ctx context.Context, open Opener, url, want string, size int64, cache string, prog func(float64)) error {
	want = strings.ToLower(want)
	if got, err := fileSHA256(cache); err == nil && got == want {
		prog(1)
		return nil
	}
	os.Remove(cache)
	body, n, err := open(ctx, url)
	if err != nil {
		return fmt.Errorf("the download couldn't start: %w", err)
	}
	defer body.Close()
	if n <= 0 {
		n = size
	}
	part := cache + ".part"
	f, err := os.Create(part)
	if err != nil {
		return err
	}
	h := sha256.New()
	buf := make([]byte, 256<<10)
	var got int64
	for {
		if ctx.Err() != nil {
			f.Close()
			os.Remove(part)
			return errCancelled
		}
		k, rerr := body.Read(buf)
		if k > 0 {
			if _, werr := f.Write(buf[:k]); werr != nil {
				f.Close()
				os.Remove(part)
				return werr
			}
			h.Write(buf[:k])
			got += int64(k)
			if n > 0 {
				prog(min(1, float64(got)/float64(n)))
			}
		}
		if rerr == io.EOF {
			break
		}
		if rerr != nil {
			f.Close()
			os.Remove(part)
			if ctx.Err() != nil {
				return errCancelled
			}
			return fmt.Errorf("the download stopped: %w", rerr)
		}
	}
	if err := f.Close(); err != nil {
		os.Remove(part)
		return err
	}
	if hex.EncodeToString(h.Sum(nil)) != want {
		os.Remove(part)
		return errors.New("the download didn't pass its safety check (SHA-256); please try again")
	}
	return os.Rename(part, cache)
}

// extractZip unpacks zipPath into dir (which it creates). Names that would
// land outside dir are refused. prog gets 0..1 by bytes written.
func extractZip(ctx context.Context, zipPath, dir string, prog func(float64)) error {
	r, err := zip.OpenReader(zipPath)
	if err != nil {
		return fmt.Errorf("the runtime couldn't be opened: %w", err)
	}
	defer r.Close()
	var total, done int64
	for _, f := range r.File {
		total += int64(f.UncompressedSize64)
	}
	root, _ := filepath.Abs(dir)
	if err := os.MkdirAll(root, 0o755); err != nil {
		return err
	}
	buf := make([]byte, 256<<10)
	for _, f := range r.File {
		if ctx.Err() != nil {
			return errCancelled
		}
		name := filepath.FromSlash(strings.ReplaceAll(f.Name, `\`, "/"))
		target := filepath.Join(root, name)
		if target != root && !strings.HasPrefix(target, root+string(os.PathSeparator)) {
			return fmt.Errorf("the runtime has a file outside its folder: %s", f.Name)
		}
		if f.FileInfo().IsDir() || strings.HasSuffix(f.Name, "/") {
			if err := os.MkdirAll(target, 0o755); err != nil {
				return err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		src, err := f.Open()
		if err != nil {
			return err
		}
		dst, err := os.Create(target)
		if err != nil {
			src.Close()
			return err
		}
		for {
			k, rerr := src.Read(buf)
			if k > 0 {
				if _, werr := dst.Write(buf[:k]); werr != nil {
					src.Close()
					dst.Close()
					return werr
				}
				done += int64(k)
				if total > 0 {
					prog(min(1, float64(done)/float64(total)))
				}
			}
			if rerr == io.EOF {
				break
			}
			if rerr != nil {
				src.Close()
				dst.Close()
				return rerr
			}
		}
		src.Close()
		if err := dst.Close(); err != nil {
			return err
		}
	}
	prog(1)
	return nil
}

// AppFiles are the app's own files that go into the runtime folder.
type AppFiles struct {
	AppAsarGz []byte            // resources\app.asar, gzipped
	Icon      []byte            // icon.ico
	Licenses  map[string][]byte // licenses\<name>
	Self      string            // this program, copied in as the uninstaller ("" to skip)
}

const exeName = "EaglesPDF.exe"
const uninstallerName = "Uninstall Eagles PDF viewer.exe"

// prepareApp turns the unpacked Electron runtime in dir into the app:
// electron.exe becomes EaglesPDF.exe, the default app goes, only English UI
// strings stay, and the app, its icon, licenses and uninstaller go in.
func prepareApp(dir string, a AppFiles) error {
	if err := os.Rename(filepath.Join(dir, "electron.exe"), filepath.Join(dir, exeName)); err != nil {
		return fmt.Errorf("the runtime is incomplete: %w", err)
	}
	os.Remove(filepath.Join(dir, "resources", "default_app.asar"))
	if ents, err := os.ReadDir(filepath.Join(dir, "locales")); err == nil {
		for _, e := range ents {
			n := strings.ToLower(e.Name())
			if strings.HasSuffix(n, ".pak") && n != "en-us.pak" && n != "en-gb.pak" {
				os.Remove(filepath.Join(dir, "locales", e.Name()))
			}
		}
	}
	zr, err := gzip.NewReader(strings.NewReader(string(a.AppAsarGz)))
	if err != nil {
		return err
	}
	out, err := os.Create(filepath.Join(dir, "resources", "app.asar"))
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, zr); err != nil {
		out.Close()
		return err
	}
	if err := out.Close(); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "icon.ico"), a.Icon, 0o644); err != nil {
		return err
	}
	if len(a.Licenses) > 0 {
		ld := filepath.Join(dir, "licenses")
		os.MkdirAll(ld, 0o755)
		for n, b := range a.Licenses {
			if err := os.WriteFile(filepath.Join(ld, filepath.Base(n)), b, 0o644); err != nil {
				return err
			}
		}
	}
	if a.Self != "" {
		if err := copyFile(a.Self, filepath.Join(dir, uninstallerName)); err != nil {
			return err
		}
	}
	return nil
}

func copyFile(from, to string) error {
	src, err := os.Open(from)
	if err != nil {
		return err
	}
	defer src.Close()
	dst, err := os.Create(to)
	if err != nil {
		return err
	}
	if _, err := io.Copy(dst, src); err != nil {
		dst.Close()
		return err
	}
	return dst.Close()
}

// errInUse: the old install couldn't be moved aside (something still uses it).
var errInUse = errors.New("Windows wouldn't let go of the installed version: something is still using it. Nothing was changed. Restart your PC, then run setup again")

// swapInto puts the finished install `next` at dest: the old one (if any) is
// moved aside first (tried for a while, calling `nudge` between tries, e.g.
// to close the app), then removed. If it can't be moved, nothing changes.
func swapInto(next, dest string, tries int, wait time.Duration, nudge func()) error {
	old := dest + ".old"
	os.RemoveAll(old)
	if _, err := os.Stat(dest); err == nil {
		moved := false
		for i := 0; i < tries && !moved; i++ {
			if err := os.Rename(dest, old); err == nil {
				moved = true
				break
			}
			if nudge != nil {
				nudge()
			}
			time.Sleep(wait)
		}
		if !moved {
			return errInUse
		}
	}
	// (antivirus may still be checking the new files: tried for a while too)
	var err error
	for i := 0; i < max(tries, 1); i++ {
		if err = os.Rename(next, dest); err == nil {
			break
		}
		time.Sleep(wait)
	}
	if err != nil {
		// put the old one back
		if _, e := os.Stat(old); e == nil {
			os.Rename(old, dest)
		}
		return fmt.Errorf("the new version couldn't be put in place: %w", err)
	}
	os.RemoveAll(old)
	return nil
}

// dirSize in KB (for Settings > Apps).
func dirSizeKB(dir string) uint32 {
	var n int64
	filepath.Walk(dir, func(_ string, fi os.FileInfo, err error) error {
		if err == nil && !fi.IsDir() {
			n += fi.Size()
		}
		return nil
	})
	return uint32(n / 1024)
}

// mb: a size for people ("160 MB").
func mb(n int64) string {
	if n <= 0 {
		return "150 MB"
	}
	return fmt.Sprintf("%d MB", (n+5e6)/1e7*10)
}

func max(a, b int) int {
	if a > b {
		return a
	}
	return b
}

func min(a, b float64) float64 {
	if a < b {
		return a
	}
	return b
}
