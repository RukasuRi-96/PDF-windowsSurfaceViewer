//go:build windows

// Eagles PDF viewer setup for Windows: a small window that installs the app
// for the current user (no administrator rights), or, run as
// "Uninstall Eagles PDF viewer.exe --uninstall" (from Settings > Apps),
// removes it. It runs no scripts and starts no programs but its own copy
// (to uninstall from %TEMP%) and the app (when asked to open it).
//
// Install: download the official Electron runtime from GitHub (checked
// against its SHA-256; kept in %TEMP% until it's installed), unpack it next
// to the install folder, put the app in (it's inside this program), swap it
// in for the old version, register it (Settings > Apps, "Open with") and
// make the Start menu (and Desktop) shortcuts.
package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

//go:embed payload
var payload embed.FS

const (
	appName   = "Eagles PDF viewer"
	appID     = "Eagles.PDFViewer" // the app's AppUserModelID (electron/main.js)
	publisher = "Eagles"
	homepage  = "https://github.com/RukasuRi-96/PDF-windowsSurfaceViewer"
	uninstKey = `Software\Microsoft\Windows\CurrentVersion\Uninstall\EaglesPDF`
	classes   = `Software\Classes`
)

var (
	user32   = windows.NewLazySystemDLL("user32.dll")
	gdi32    = windows.NewLazySystemDLL("gdi32.dll")
	comctl32 = windows.NewLazySystemDLL("comctl32.dll")
	kernel32 = windows.NewLazySystemDLL("kernel32.dll")
	ole32    = windows.NewLazySystemDLL("ole32.dll")
	shell32  = windows.NewLazySystemDLL("shell32.dll")
	advapi32 = windows.NewLazySystemDLL("advapi32.dll")
	winhttp  = windows.NewLazySystemDLL("winhttp.dll")

	pRegisterClassExW     = user32.NewProc("RegisterClassExW")
	pCreateWindowExW      = user32.NewProc("CreateWindowExW")
	pDefWindowProcW       = user32.NewProc("DefWindowProcW")
	pGetMessageW          = user32.NewProc("GetMessageW")
	pTranslateMessage     = user32.NewProc("TranslateMessage")
	pDispatchMessageW     = user32.NewProc("DispatchMessageW")
	pIsDialogMessageW     = user32.NewProc("IsDialogMessageW")
	pPostMessageW         = user32.NewProc("PostMessageW")
	pSendMessageW         = user32.NewProc("SendMessageW")
	pPostQuitMessage      = user32.NewProc("PostQuitMessage")
	pShowWindow           = user32.NewProc("ShowWindow")
	pUpdateWindow         = user32.NewProc("UpdateWindow")
	pSetWindowTextW       = user32.NewProc("SetWindowTextW")
	pEnableWindow         = user32.NewProc("EnableWindow")
	pDestroyWindow        = user32.NewProc("DestroyWindow")
	pMessageBoxW          = user32.NewProc("MessageBoxW")
	pLoadCursorW          = user32.NewProc("LoadCursorW")
	pLoadImageW           = user32.NewProc("LoadImageW")
	pGetSystemMetrics     = user32.NewProc("GetSystemMetrics")
	pGetDpiForSystem      = user32.NewProc("GetDpiForSystem")
	pAdjustWindowRectEx   = user32.NewProc("AdjustWindowRectEx")
	pGetSysColorBrush     = user32.NewProc("GetSysColorBrush")
	pSetFocus             = user32.NewProc("SetFocus")
	pSetForegroundWindow  = user32.NewProc("SetForegroundWindow")
	pMoveWindow           = user32.NewProc("MoveWindow")
	pCreateFontW          = gdi32.NewProc("CreateFontW")
	pSetBkMode            = gdi32.NewProc("SetBkMode")
	pInitCommonControlsEx = comctl32.NewProc("InitCommonControlsEx")
	pGetModuleHandleW     = kernel32.NewProc("GetModuleHandleW")
	pCoCreateInstance     = ole32.NewProc("CoCreateInstance")
	pSHChangeNotify       = shell32.NewProc("SHChangeNotify")
	pRegDeleteTreeW       = advapi32.NewProc("RegDeleteTreeW")

	pWinHttpOpen            = winhttp.NewProc("WinHttpOpen")
	pWinHttpConnect         = winhttp.NewProc("WinHttpConnect")
	pWinHttpOpenRequest     = winhttp.NewProc("WinHttpOpenRequest")
	pWinHttpSendRequest     = winhttp.NewProc("WinHttpSendRequest")
	pWinHttpReceiveResponse = winhttp.NewProc("WinHttpReceiveResponse")
	pWinHttpQueryHeaders    = winhttp.NewProc("WinHttpQueryHeaders")
	pWinHttpReadData        = winhttp.NewProc("WinHttpReadData")
	pWinHttpCloseHandle     = winhttp.NewProc("WinHttpCloseHandle")
)

// ---- Win32 constants and structs
const (
	wsOverlapped   = 0x00000000
	wsCaption      = 0x00C00000
	wsSysMenu      = 0x00080000
	wsMinimizeBox  = 0x00020000
	wsChild        = 0x40000000
	wsVisible      = 0x10000000
	wsTabStop      = 0x00010000
	bsPushButton   = 0x0
	bsDefPush      = 0x1
	bsAutoCheckbox = 0x3
	ssNoPrefix     = 0x80
	pbsSmooth      = 0x1

	wmDestroy        = 0x0002
	wmClose          = 0x0010
	wmSetFont        = 0x0030
	wmSetIcon        = 0x0080
	wmCommand        = 0x0111
	wmCtlColorStatic = 0x0138
	wmCtlColorBtn    = 0x0135
	wmApp            = 0x8000
	wmUpdate         = wmApp + 1
	wmFinished       = wmApp + 2

	pbmSetPos     = 0x0402
	pbmSetRange32 = 0x0406
	bmGetCheck    = 0x00F0
	bmSetCheck    = 0x00F1
	bstChecked    = 1

	swHide = 0
	swShow = 5

	colorWindow  = 5
	idcArrow     = 32512
	imageIcon    = 1
	lrDefault    = 0x0040
	lrShared     = 0x8000
	smCxScreen   = 0
	smCyScreen   = 1
	smCxSmIcon   = 49
	transparent  = 1
	iccProgress  = 0x00000020
	iccStandard  = 0x00004000
	mbOK         = 0x0
	mbYesNo      = 0x4
	mbIconError  = 0x10
	mbIconWarn   = 0x30
	mbIconInfo   = 0x40
	idYes        = 6
	idOK         = 1
	idCancel     = 2
	idCheck      = 100
	shcneAssoc   = 0x08000000
	shcnfIDList  = 0x0
	clsctxInproc = 0x1
	vtLPWSTR     = 31
)

type wndClassExW struct {
	cbSize        uint32
	style         uint32
	lpfnWndProc   uintptr
	cbClsExtra    int32
	cbWndExtra    int32
	hInstance     uintptr
	hIcon         uintptr
	hCursor       uintptr
	hbrBackground uintptr
	lpszMenuName  *uint16
	lpszClassName *uint16
	hIconSm       uintptr
}

type msgT struct {
	hwnd     uintptr
	message  uint32
	wParam   uintptr
	lParam   uintptr
	time     uint32
	pt       [2]int32
	lPrivate uint32
}

type rectT struct{ left, top, right, bottom int32 }

func u16(s string) *uint16 { p, _ := windows.UTF16PtrFromString(s); return p }

func send(h uintptr, m uint32, w, l uintptr) uintptr {
	r, _, _ := pSendMessageW.Call(h, uintptr(m), w, l)
	return r
}

func messageBox(owner uintptr, text, title string, flags uint32) int {
	r, _, _ := pMessageBoxW.Call(owner, uintptr(unsafe.Pointer(u16(text))), uintptr(unsafe.Pointer(u16(title))), uintptr(flags))
	return int(r)
}

// ---- the window: a title, some text, a tick box, a progress bar, two buttons
type ui struct {
	hwnd, title, body, check, bar, ok, cancel uintptr
	fontText, fontTitle                       uintptr
	dpi                                       int
	mu                                        sync.Mutex
	status                                    string
	frac                                      float64
	err                                       error
	working                                   bool
	cancelFn                                  context.CancelFunc
	cancellable                               bool
	page                                      string // "welcome", "working", "done", "error"
	onOK                                      func()
}

var W ui

func (u *ui) s(v int) int32 { return int32(v * u.dpi / 96) }

func (u *ui) set(h uintptr, text string) { pSetWindowTextW.Call(h, uintptr(unsafe.Pointer(u16(text)))) }
func show(h uintptr, on bool) {
	if on {
		pShowWindow.Call(h, swShow)
	} else {
		pShowWindow.Call(h, swHide)
	}
}
func enable(h uintptr, on bool) {
	v := uintptr(0)
	if on {
		v = 1
	}
	pEnableWindow.Call(h, v)
}

func (u *ui) checked() bool { return send(u.check, bmGetCheck, 0, 0) == bstChecked }

// page shows one step of setup.
func (u *ui) showPage(title, body, check string, checked bool, ok, cancel string, bar bool) {
	u.set(u.title, title)
	u.set(u.body, body)
	show(u.check, check != "")
	if check != "" {
		u.set(u.check, check)
		v := uintptr(0)
		if checked {
			v = bstChecked
		}
		send(u.check, bmSetCheck, v, 0)
	}
	show(u.bar, bar)
	show(u.ok, ok != "")
	if ok != "" {
		u.set(u.ok, ok)
		enable(u.ok, true)
		pSetFocus.Call(u.ok)
	}
	show(u.cancel, cancel != "")
	if cancel != "" {
		u.set(u.cancel, cancel)
		enable(u.cancel, true)
	}
	x := 540 - 28 - 120
	if cancel != "" {
		x -= 120 + 12
	}
	pMoveWindow.Call(u.ok, uintptr(u.s(x)), uintptr(u.s(258)), uintptr(u.s(120)), uintptr(u.s(34)), 1)
}

func (u *ui) progress(status string, frac float64) {
	u.mu.Lock()
	u.status, u.frac = status, frac
	u.mu.Unlock()
	pPostMessageW.Call(u.hwnd, wmUpdate, 0, 0)
}

func (u *ui) finish(err error) {
	u.mu.Lock()
	u.err = err
	u.working = false
	u.mu.Unlock()
	pPostMessageW.Call(u.hwnd, wmFinished, 0, 0)
}

var onFinished func(err error)

func wndProc(hwnd uintptr, msg uint32, wp, lp uintptr) uintptr {
	u := &W
	switch msg {
	case wmCommand:
		id := int(wp & 0xffff)
		switch id {
		case idOK:
			if u.onOK != nil && isOn(u.ok) {
				u.onOK()
			}
			return 0
		case idCancel:
			pPostMessageW.Call(hwnd, wmClose, 0, 0)
			return 0
		}
	case wmClose:
		u.mu.Lock()
		working, cancellable := u.working, u.cancellable
		u.mu.Unlock()
		if working {
			if cancellable && messageBox(hwnd, "Stop setup now? Your installed version (if any) isn't changed.", appName, mbYesNo|mbIconWarn) == idYes {
				u.mu.Lock()
				if u.cancelFn != nil {
					u.cancelFn()
				}
				u.mu.Unlock()
			}
			return 0
		}
		pDestroyWindow.Call(hwnd)
		return 0
	case wmDestroy:
		pPostQuitMessage.Call(0)
		return 0
	case wmCtlColorStatic, wmCtlColorBtn:
		pSetBkMode.Call(wp, transparent)
		r, _, _ := pGetSysColorBrush.Call(colorWindow)
		return r
	case wmUpdate:
		u.mu.Lock()
		st, f := u.status, u.frac
		u.mu.Unlock()
		u.set(u.body, st)
		send(u.bar, pbmSetPos, uintptr(int(f*1000)), 0)
		return 0
	case wmFinished:
		u.mu.Lock()
		err := u.err
		u.mu.Unlock()
		if onFinished != nil {
			onFinished(err)
		}
		return 0
	}
	r, _, _ := pDefWindowProcW.Call(hwnd, uintptr(msg), wp, lp)
	return r
}

var (
	pIsWindowEnabled = user32.NewProc("IsWindowEnabled")
	pIsWindowVisible = user32.NewProc("IsWindowVisible")
)

// isOn: the button is there and can be pressed (Enter presses OK even when
// it's hidden).
func isOn(h uintptr) bool {
	e, _, _ := pIsWindowEnabled.Call(h)
	v, _, _ := pIsWindowVisible.Call(h)
	return e != 0 && v != 0
}

func (u *ui) create(title string) error {
	icc := struct{ size, icc uint32 }{8, iccProgress | iccStandard}
	pInitCommonControlsEx.Call(uintptr(unsafe.Pointer(&icc)))
	u.dpi = 96
	if pGetDpiForSystem.Find() == nil {
		if d, _, _ := pGetDpiForSystem.Call(); d > 0 {
			u.dpi = int(d)
		}
	}
	hinst, _, _ := pGetModuleHandleW.Call(0)
	icon, _, _ := pLoadImageW.Call(hinst, uintptr(unsafe.Pointer(u16("APP"))), imageIcon, 0, 0, lrDefault|lrShared)
	smx, _, _ := pGetSystemMetrics.Call(smCxSmIcon)
	small, _, _ := pLoadImageW.Call(hinst, uintptr(unsafe.Pointer(u16("APP"))), imageIcon, smx, smx, lrShared)
	cursor, _, _ := pLoadCursorW.Call(0, idcArrow)
	brush, _, _ := pGetSysColorBrush.Call(colorWindow)
	cls := u16("EaglesPDFSetup")
	wc := wndClassExW{
		lpfnWndProc: syscall.NewCallback(wndProc), hInstance: hinst, hIcon: icon, hCursor: cursor,
		hbrBackground: brush, lpszClassName: cls, hIconSm: small,
	}
	wc.cbSize = uint32(unsafe.Sizeof(wc))
	if r, _, err := pRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc))); r == 0 {
		return fmt.Errorf("the setup window couldn't be made: %v", err)
	}
	cw, ch := u.s(540), u.s(312)
	style := uint32(wsOverlapped | wsCaption | wsSysMenu | wsMinimizeBox)
	rc := rectT{0, 0, cw, ch}
	pAdjustWindowRectEx.Call(uintptr(unsafe.Pointer(&rc)), uintptr(style), 0, 0)
	ww, wh := rc.right-rc.left, rc.bottom-rc.top
	sw, _, _ := pGetSystemMetrics.Call(smCxScreen)
	sh, _, _ := pGetSystemMetrics.Call(smCyScreen)
	x, y := (int32(sw)-ww)/2, (int32(sh)-wh)/2
	h, _, err := pCreateWindowExW.Call(0, uintptr(unsafe.Pointer(cls)), uintptr(unsafe.Pointer(u16(title))), uintptr(style),
		uintptr(x), uintptr(y), uintptr(ww), uintptr(wh), 0, 0, hinst, 0)
	if h == 0 {
		return fmt.Errorf("the setup window couldn't be made: %v", err)
	}
	u.hwnd = h
	if icon != 0 {
		send(h, wmSetIcon, 0, small)
		send(h, wmSetIcon, 1, icon)
	}
	font := func(pt, weight int) uintptr {
		f, _, _ := pCreateFontW.Call(uintptr(-int32(pt*u.dpi/72)), 0, 0, 0, uintptr(weight), 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(u16("Segoe UI"))))
		return f
	}
	u.fontText, u.fontTitle = font(10, 400), font(15, 600)
	child := func(class, text string, style uint32, x, y, w, hh int, id int) uintptr {
		c, _, _ := pCreateWindowExW.Call(0, uintptr(unsafe.Pointer(u16(class))), uintptr(unsafe.Pointer(u16(text))),
			uintptr(wsChild|wsVisible|style), uintptr(u.s(x)), uintptr(u.s(y)), uintptr(u.s(w)), uintptr(u.s(hh)), h, uintptr(id), hinst, 0)
		send(c, wmSetFont, u.fontText, 1)
		return c
	}
	u.title = child("STATIC", "", ssNoPrefix, 28, 22, 484, 34, 0)
	send(u.title, wmSetFont, u.fontTitle, 1)
	u.body = child("STATIC", "", ssNoPrefix, 28, 66, 484, 132, 0)
	u.check = child("BUTTON", "", wsTabStop|bsAutoCheckbox, 28, 204, 484, 26, idCheck)
	u.bar = child("msctls_progress32", "", pbsSmooth, 28, 208, 484, 18, 0)
	send(u.bar, pbmSetRange32, 0, 1000)
	u.ok = child("BUTTON", "OK", wsTabStop|bsDefPush, 540-28-120-12-120, 258, 120, 34, idOK)
	u.cancel = child("BUTTON", "Cancel", wsTabStop|bsPushButton, 540-28-120, 258, 120, 34, idCancel)
	return nil
}

// present shows the window (once its first page is filled in).
func (u *ui) present() {
	pShowWindow.Call(u.hwnd, swShow)
	pUpdateWindow.Call(u.hwnd)
	pSetForegroundWindow.Call(u.hwnd)
	pSetFocus.Call(u.ok)
}

func (u *ui) loop() {
	var m msgT
	for {
		r, _, _ := pGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			return
		}
		if d, _, _ := pIsDialogMessageW.Call(u.hwnd, uintptr(unsafe.Pointer(&m))); d != 0 {
			continue
		}
		pTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		pDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
}

// runWork runs fn off the window's thread; the window shows its progress.
func (u *ui) runWork(cancellable bool, fn func(ctx context.Context) error) {
	ctx, cancel := context.WithCancel(context.Background())
	u.mu.Lock()
	u.working, u.cancelFn, u.cancellable, u.err = true, cancel, cancellable, nil
	u.mu.Unlock()
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED)
		defer windows.CoUninitialize()
		var err error
		func() {
			defer func() {
				if r := recover(); r != nil {
					err = fmt.Errorf("something went wrong: %v", r)
				}
			}()
			err = fn(ctx)
		}()
		u.finish(err)
	}()
}

// ---- places
type places struct {
	dest, data, programs, desktop, temp string
}

func knownFolder(id *windows.KNOWNFOLDERID, fallback string) string {
	if p, err := windows.KnownFolderPath(id, 0); err == nil && p != "" {
		return p
	}
	return os.ExpandEnv(fallback)
}

func where() places {
	local := knownFolder(windows.FOLDERID_LocalAppData, "${LOCALAPPDATA}")
	roaming := knownFolder(windows.FOLDERID_RoamingAppData, "${APPDATA}")
	return places{
		dest:     filepath.Join(local, "Programs", appName),
		data:     filepath.Join(roaming, appName),
		programs: knownFolder(windows.FOLDERID_Programs, `${APPDATA}\Microsoft\Windows\Start Menu\Programs`),
		desktop:  knownFolder(windows.FOLDERID_Desktop, `${USERPROFILE}\Desktop`),
		temp:     os.TempDir(),
	}
}

// ---- the running app
func appProcesses() []uint32 {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil
	}
	defer windows.CloseHandle(snap)
	var pe windows.ProcessEntry32
	pe.Size = uint32(unsafe.Sizeof(pe))
	var ids []uint32
	for err = windows.Process32First(snap, &pe); err == nil; err = windows.Process32Next(snap, &pe) {
		if strings.EqualFold(windows.UTF16ToString(pe.ExeFile[:]), exeName) && pe.ProcessID != uint32(os.Getpid()) {
			ids = append(ids, pe.ProcessID)
		}
	}
	return ids
}

func closeApp() {
	for _, id := range appProcesses() {
		h, err := windows.OpenProcess(windows.PROCESS_TERMINATE|windows.SYNCHRONIZE, false, id)
		if err != nil {
			continue
		}
		windows.TerminateProcess(h, 1)
		windows.WaitForSingleObject(h, 5000)
		windows.CloseHandle(h)
	}
	for i := 0; i < 20 && len(appProcesses()) > 0; i++ {
		time.Sleep(250 * time.Millisecond)
	}
}

// askToCloseApp: true to go on (the app isn't running, or was closed).
func askToCloseApp(owner uintptr, action string) bool {
	if len(appProcesses()) == 0 {
		return true
	}
	if messageBox(owner, appName+" is open.\n\nClose it for you and "+action+"? Save your work first: anything not saved is lost.\n\n(Choose No to close it yourself, then try again.)", appName, mbYesNo|mbIconWarn) != idYes {
		return false
	}
	closeApp()
	return true
}

// ---- download through Windows (system proxy settings, Windows certificates)
type httpBody struct {
	req, conn, sess uintptr
	once            sync.Once
	done            chan struct{}
}

func (b *httpBody) Read(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	var n uint32
	r, _, err := pWinHttpReadData.Call(b.req, uintptr(unsafe.Pointer(&p[0])), uintptr(len(p)), uintptr(unsafe.Pointer(&n)))
	if r == 0 {
		return 0, fmt.Errorf("reading the download: %v", err)
	}
	if n == 0 {
		return 0, io.EOF
	}
	return int(n), nil
}

// Close is safe to call more than once (a cancel closes it too, which also
// stops a read that's waiting).
func (b *httpBody) Close() error {
	b.once.Do(func() {
		close(b.done)
		for _, h := range []uintptr{b.req, b.conn, b.sess} {
			if h != 0 {
				pWinHttpCloseHandle.Call(h)
			}
		}
	})
	return nil
}

func winOpener(ctx context.Context, raw string) (io.ReadCloser, int64, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" {
		return nil, 0, errors.New("not an https address")
	}
	ua := u16("EaglesPDF-Setup")
	// automatic proxy (Windows 8.1+), else the default one
	sess, _, _ := pWinHttpOpen.Call(uintptr(unsafe.Pointer(ua)), 4, 0, 0, 0)
	if sess == 0 {
		sess, _, _ = pWinHttpOpen.Call(uintptr(unsafe.Pointer(ua)), 0, 0, 0, 0)
	}
	if sess == 0 {
		return nil, 0, errors.New("Windows couldn't start a download")
	}
	b := &httpBody{sess: sess, done: make(chan struct{})}
	port := 443
	b.conn, _, _ = pWinHttpConnect.Call(sess, uintptr(unsafe.Pointer(u16(u.Hostname()))), uintptr(port), 0)
	if b.conn == 0 {
		b.Close()
		return nil, 0, errors.New("couldn't reach " + u.Hostname())
	}
	path := u.RequestURI()
	b.req, _, _ = pWinHttpOpenRequest.Call(b.conn, uintptr(unsafe.Pointer(u16("GET"))), uintptr(unsafe.Pointer(u16(path))), 0, 0, 0, 0x00800000)
	if b.req == 0 {
		b.Close()
		return nil, 0, errors.New("couldn't ask for the download")
	}
	if r, _, err := pWinHttpSendRequest.Call(b.req, 0, 0, 0, 0, 0, 0); r == 0 {
		b.Close()
		return nil, 0, fmt.Errorf("couldn't reach %s (are you online?): %v", u.Hostname(), err)
	}
	if r, _, err := pWinHttpReceiveResponse.Call(b.req, 0); r == 0 {
		b.Close()
		return nil, 0, fmt.Errorf("no answer from %s: %v", u.Hostname(), err)
	}
	var status, size uint32
	l := uint32(4)
	pWinHttpQueryHeaders.Call(b.req, 19|0x20000000, 0, uintptr(unsafe.Pointer(&status)), uintptr(unsafe.Pointer(&l)), 0)
	if status != 200 {
		b.Close()
		return nil, 0, fmt.Errorf("the download answered %d", status)
	}
	l = 4
	pWinHttpQueryHeaders.Call(b.req, 5|0x20000000, 0, uintptr(unsafe.Pointer(&size)), uintptr(unsafe.Pointer(&l)), 0)
	go func() {
		select {
		case <-ctx.Done():
			b.Close()
		case <-b.done:
		}
	}()
	return b, int64(size), nil
}

// ---- Windows registry: Settings > Apps, "Open with"
func setValues(path string, values map[string]interface{}) error {
	k, _, err := registry.CreateKey(registry.CURRENT_USER, path, registry.ALL_ACCESS)
	if err != nil {
		return err
	}
	defer k.Close()
	for n, v := range values {
		switch x := v.(type) {
		case string:
			err = k.SetStringValue(n, x)
		case uint32:
			err = k.SetDWordValue(n, x)
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func register(p places, version string) error {
	exe := filepath.Join(p.dest, exeName)
	icon := filepath.Join(p.dest, "icon.ico")
	open := `"` + exe + `" "%1"`
	steps := []struct {
		path string
		v    map[string]interface{}
	}{
		{uninstKey, map[string]interface{}{
			"DisplayName": appName, "DisplayIcon": icon, "DisplayVersion": version, "Publisher": publisher,
			"InstallLocation": p.dest, "UninstallString": `"` + filepath.Join(p.dest, uninstallerName) + `" --uninstall`,
			"URLInfoAbout": homepage, "NoModify": uint32(1), "NoRepair": uint32(1), "EstimatedSize": dirSizeKB(p.dest),
		}},
		{classes + `\EaglesPDF.Document`, map[string]interface{}{"": "PDF Document"}},
		{classes + `\EaglesPDF.Document\DefaultIcon`, map[string]interface{}{"": `"` + icon + `",0`}},
		{classes + `\EaglesPDF.Document\shell\open`, map[string]interface{}{"FriendlyAppName": appName}},
		{classes + `\EaglesPDF.Document\shell\open\command`, map[string]interface{}{"": open}},
		{classes + `\.pdf\OpenWithProgids`, map[string]interface{}{"EaglesPDF.Document": ""}},
		{classes + `\Applications\` + exeName, map[string]interface{}{"FriendlyAppName": appName}},
		{classes + `\Applications\` + exeName + `\SupportedTypes`, map[string]interface{}{".pdf": ""}},
		{classes + `\Applications\` + exeName + `\DefaultIcon`, map[string]interface{}{"": `"` + icon + `",0`}},
		{classes + `\Applications\` + exeName + `\shell\open\command`, map[string]interface{}{"": open}},
	}
	for _, s := range steps {
		if err := setValues(s.path, s.v); err != nil {
			return fmt.Errorf("Windows settings couldn't be saved: %w", err)
		}
	}
	pSHChangeNotify.Call(shcneAssoc, shcnfIDList, 0, 0)
	return nil
}

func unregister() {
	for _, k := range []string{uninstKey, classes + `\EaglesPDF.Document`, classes + `\Applications\` + exeName} {
		pRegDeleteTreeW.Call(uintptr(registry.CURRENT_USER), uintptr(unsafe.Pointer(u16(k))))
		registry.DeleteKey(registry.CURRENT_USER, k)
	}
	if k, err := registry.OpenKey(registry.CURRENT_USER, classes+`\.pdf\OpenWithProgids`, registry.SET_VALUE); err == nil {
		k.DeleteValue("EaglesPDF.Document")
		k.Close()
	}
	pSHChangeNotify.Call(shcneAssoc, shcnfIDList, 0, 0)
}

// ---- shortcuts (IShellLinkW, with the app's AppUserModelID)
var (
	clsidShellLink   = windows.GUID{Data1: 0x00021401, Data2: 0, Data3: 0, Data4: [8]byte{0xC0, 0, 0, 0, 0, 0, 0, 0x46}}
	iidShellLinkW    = windows.GUID{Data1: 0x000214F9, Data2: 0, Data3: 0, Data4: [8]byte{0xC0, 0, 0, 0, 0, 0, 0, 0x46}}
	iidPersistFile   = windows.GUID{Data1: 0x0000010B, Data2: 0, Data3: 0, Data4: [8]byte{0xC0, 0, 0, 0, 0, 0, 0, 0x46}}
	iidPropertyStore = windows.GUID{Data1: 0x886D8EEB, Data2: 0x8CF2, Data3: 0x4446, Data4: [8]byte{0x8D, 0x02, 0xCD, 0xBA, 0x1D, 0xBD, 0xCF, 0x99}}
	pkeyAppUserModel = struct {
		fmtid windows.GUID
		pid   uint32
	}{windows.GUID{Data1: 0x9F4C2855, Data2: 0x9F79, Data3: 0x4B39, Data4: [8]byte{0xA8, 0xD0, 0xE1, 0xD4, 0x2D, 0xE1, 0xD5, 0xF3}}, 5}
)

// comCall calls method i of a COM object (its vtable is the object's first field).
func comCall(obj unsafe.Pointer, i int, args ...uintptr) int32 {
	vt := *(**[32]uintptr)(obj)
	r, _, _ := syscall.SyscallN(vt[i], append([]uintptr{uintptr(obj)}, args...)...)
	return int32(r)
}

func makeShortcut(lnk, target, icon, desc string) error {
	var sl unsafe.Pointer
	r, _, _ := pCoCreateInstance.Call(uintptr(unsafe.Pointer(&clsidShellLink)), 0, clsctxInproc, uintptr(unsafe.Pointer(&iidShellLinkW)), uintptr(unsafe.Pointer(&sl)))
	if int32(r) < 0 || sl == nil {
		return fmt.Errorf("shortcut: 0x%x", uint32(r))
	}
	defer comCall(sl, 2)
	tp, wd, dp, ip := u16(target), u16(filepath.Dir(target)), u16(desc), u16(icon)
	comCall(sl, 20, uintptr(unsafe.Pointer(tp))) // SetPath
	comCall(sl, 9, uintptr(unsafe.Pointer(wd)))  // SetWorkingDirectory
	comCall(sl, 7, uintptr(unsafe.Pointer(dp)))  // SetDescription
	comCall(sl, 17, uintptr(unsafe.Pointer(ip)), 0)
	// the app's ID, so the taskbar and pins use this shortcut's icon
	var ps unsafe.Pointer
	if comCall(sl, 0, uintptr(unsafe.Pointer(&iidPropertyStore)), uintptr(unsafe.Pointer(&ps))) >= 0 && ps != nil {
		id := u16(appID)
		pv := struct {
			vt         uint16
			r1, r2, r3 uint16
			p          uintptr
			_          uintptr
		}{vt: vtLPWSTR, p: uintptr(unsafe.Pointer(id))}
		comCall(ps, 6, uintptr(unsafe.Pointer(&pkeyAppUserModel)), uintptr(unsafe.Pointer(&pv))) // SetValue
		comCall(ps, 7)                                                                           // Commit
		comCall(ps, 2)
		runtime.KeepAlive(id)
	}
	var pf unsafe.Pointer
	if hr := comCall(sl, 0, uintptr(unsafe.Pointer(&iidPersistFile)), uintptr(unsafe.Pointer(&pf))); hr < 0 || pf == nil {
		return fmt.Errorf("shortcut: 0x%x", uint32(hr))
	}
	defer comCall(pf, 2)
	lp := u16(lnk)
	if hr := comCall(pf, 6, uintptr(unsafe.Pointer(lp)), 1); hr < 0 { // Save
		return fmt.Errorf("the shortcut couldn't be saved: 0x%x", uint32(hr))
	}
	runtime.KeepAlive(tp)
	runtime.KeepAlive(wd)
	runtime.KeepAlive(dp)
	runtime.KeepAlive(ip)
	runtime.KeepAlive(lp)
	return nil
}

// ---- install

// swapped: the new version is in place (so a later error doesn't mean
// the old one is untouched).
var swapped bool

func loadPayload() (Config, AppFiles, error) {
	var cfg Config
	b, err := payload.ReadFile("payload/config.json")
	if err == nil {
		err = json.Unmarshal(b, &cfg)
	}
	if err != nil {
		return cfg, AppFiles{}, fmt.Errorf("this setup is damaged: %w", err)
	}
	app, err := payload.ReadFile("payload/app.asar.gz")
	if err != nil {
		return cfg, AppFiles{}, fmt.Errorf("this setup is damaged: %w", err)
	}
	icon, _ := payload.ReadFile("payload/icon.ico")
	lic := map[string][]byte{}
	fs.WalkDir(payload, "payload/licenses", func(p string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			if b, e := payload.ReadFile(p); e == nil {
				lic[filepath.Base(p)] = b
			}
		}
		return nil
	})
	return cfg, AppFiles{AppAsarGz: app, Icon: icon, Licenses: lic}, nil
}

func install(ctx context.Context, p places, cfg Config, app AppFiles, desktop bool) error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	app.Self = self
	// 1. the runtime (about 160 MB), checked; kept until it's installed, so
	//    "Try again" doesn't download it again
	//    No internet: the runtime's zip (as published by Electron) next to
	//    this program is used instead, if it passes the same check.
	cache := filepath.Join(p.temp, fmt.Sprintf("eaglespdf-electron-v%s-win32-x64.zip", cfg.Electron))
	local := filepath.Join(filepath.Dir(self), fmt.Sprintf("electron-v%s-win32-x64.zip", cfg.Electron))
	W.progress("Checking the app runtime…", 0)
	if sha, e := fileSHA256(local); e == nil && strings.EqualFold(sha, cfg.ElectronSHA256) {
		cache = local
	} else {
		W.progress("Downloading the app runtime from GitHub…", 0)
		err = fetchVerified(ctx, winOpener, cfg.ElectronURL, cfg.ElectronSHA256, cfg.ElectronSize, cache, func(f float64) {
			W.progress(fmt.Sprintf("Downloading the app runtime from GitHub… %d%%", int(f*100)), f*0.6)
		})
		if err != nil {
			return err
		}
	}
	// 2. unpacked next to the install folder, with the app put in
	next := p.dest + ".new"
	os.RemoveAll(next)
	W.progress("Installing…", 0.6)
	if err := extractZip(ctx, cache, next, func(f float64) { W.progress("Installing…", 0.6+f*0.3) }); err != nil {
		os.RemoveAll(next)
		return err
	}
	if err := prepareApp(next, app); err != nil {
		os.RemoveAll(next)
		return err
	}
	if ctx.Err() != nil {
		os.RemoveAll(next)
		return errCancelled
	}
	// 3. swapped in (the app is closed already; closed again if it started meanwhile)
	W.progress("Putting the new version in place…", 0.92)
	if err := swapInto(next, p.dest, 20, 750*time.Millisecond, closeApp); err != nil {
		os.RemoveAll(next)
		return err
	}
	swapped = true
	// updates saved by the app belong to the old install
	os.RemoveAll(filepath.Join(p.data, "versions"))
	os.RemoveAll(filepath.Join(p.data, "update"))
	removeInkleaf(p)
	// 4. Settings > Apps, "Open with", shortcuts
	W.progress("Adding it to the Start menu…", 0.96)
	if err := register(p, cfg.Version); err != nil {
		return err
	}
	exe := filepath.Join(p.dest, exeName)
	icon := filepath.Join(p.dest, "icon.ico")
	os.MkdirAll(p.programs, 0o755)
	if err := makeShortcut(filepath.Join(p.programs, appName+".lnk"), exe, icon, "Fast touch and pen PDF reader"); err != nil {
		return err
	}
	if desktop {
		makeShortcut(filepath.Join(p.desktop, appName+".lnk"), exe, icon, "Fast touch and pen PDF reader")
	} else {
		os.Remove(filepath.Join(p.desktop, appName+".lnk"))
	}
	if cache != local {
		os.Remove(cache) // installed: the runtime isn't needed any more
	}
	W.progress("Done", 1)
	return nil
}

// removeInkleaf removes the app's first version, "Inkleaf PDF", if it's
// still around (its settings are kept: the app copies them over).
func removeInkleaf(p places) {
	for _, d := range []string{p.programs, p.desktop} {
		os.Remove(filepath.Join(d, "Inkleaf PDF.lnk"))
	}
	for _, k := range []string{uninstKey[:len(uninstKey)-len("EaglesPDF")] + "InkleafPDF", classes + `\InkleafPDF.Document`, classes + `\Applications\InkleafPDF.exe`} {
		pRegDeleteTreeW.Call(uintptr(registry.CURRENT_USER), uintptr(unsafe.Pointer(u16(k))))
		registry.DeleteKey(registry.CURRENT_USER, k)
	}
	if k, err := registry.OpenKey(registry.CURRENT_USER, classes+`\.pdf\OpenWithProgids`, registry.SET_VALUE); err == nil {
		k.DeleteValue("InkleafPDF.Document")
		k.Close()
	}
	os.RemoveAll(filepath.Join(filepath.Dir(p.dest), "Inkleaf PDF"))
}

// ---- uninstall
func uninstall(ctx context.Context, p places, settingsToo bool) error {
	W.progress("Removing…", 0.2)
	for _, d := range []string{p.programs, p.desktop} {
		os.Remove(filepath.Join(d, appName+".lnk"))
	}
	if od := os.Getenv("OneDrive"); od != "" {
		os.Remove(filepath.Join(od, "Desktop", appName+".lnk"))
	}
	unregister()
	os.RemoveAll(filepath.Join(p.data, "versions"))
	os.RemoveAll(filepath.Join(p.data, "update"))
	os.RemoveAll(p.dest + ".new")
	os.RemoveAll(p.dest + ".old")
	if settingsToo {
		os.RemoveAll(p.data)
		os.RemoveAll(filepath.Join(filepath.Dir(p.data), "Inkleaf PDF"))
	}
	W.progress("Removing…", 0.6)
	var err error
	for i := 0; i < 20; i++ {
		if err = os.RemoveAll(p.dest); err == nil {
			break
		}
		closeApp()
		time.Sleep(500 * time.Millisecond)
	}
	if _, e := os.Stat(p.dest); e == nil {
		return errors.New("some files are still in use, so they couldn't be removed:\n" + p.dest + "\n\nRestart your PC, then remove it again (Settings > Apps), or delete that folder.")
	}
	W.progress("Done", 1)
	return nil
}

func main() {
	runtime.LockOSThread()
	p := where()
	args := os.Args[1:]
	has := func(a string) bool {
		for _, x := range args {
			if strings.EqualFold(x, a) {
				return true
			}
		}
		return false
	}
	self, _ := os.Executable()
	// one setup (or uninstall) at a time
	if _, err := windows.CreateMutex(nil, false, u16(`Local\EaglesPDF-Setup`)); err == windows.ERROR_ALREADY_EXISTS && !has("--from-temp") {
		messageBox(0, appName+" setup is already open. Look for its window on the taskbar.", appName, mbOK|mbIconInfo)
		return
	}
	// Copies of the uninstaller left in %TEMP% by an earlier uninstall.
	if old, _ := filepath.Glob(filepath.Join(p.temp, "EaglesPDF-uninstall-*.exe")); len(old) > 0 {
		for _, f := range old {
			if !strings.EqualFold(f, self) {
				os.Remove(f)
			}
		}
	}
	// Settings > Apps runs "Uninstall Eagles PDF viewer.exe --uninstall";
	// opened from the folder, it uninstalls too.
	if has("--uninstall") || strings.EqualFold(filepath.Base(self), uninstallerName) {
		// Run from a copy in %TEMP%, so the install folder (where this
		// program lives) can be removed (as other installers do).
		if !has("--from-temp") {
			tmp := filepath.Join(p.temp, fmt.Sprintf("EaglesPDF-uninstall-%d.exe", os.Getpid()))
			if copyFile(self, tmp) == nil {
				if exec.Command(tmp, "--uninstall", "--from-temp").Start() == nil {
					return
				}
			}
		}
		runUninstall(p)
		return
	}
	runInstall(p)
}

func runInstall(p places) {
	cfg, app, err := loadPayload()
	if err != nil {
		messageBox(0, err.Error(), appName+" setup", mbOK|mbIconError)
		return
	}
	if err := W.create(appName + " setup"); err != nil {
		messageBox(0, err.Error(), appName+" setup", mbOK|mbIconError)
		return
	}
	_, statErr := os.Stat(filepath.Join(p.dest, exeName))
	again := statErr == nil
	verb := "Install"
	if again {
		verb = "Update"
	}
	// a Desktop shortcut: yes for a new install; as before for an update
	_, lnkErr := os.Stat(filepath.Join(p.desktop, appName+".lnk"))
	desktopDefault := !again || lnkErr == nil
	welcome := func() {
		W.page = "welcome"
		intro := "Eagles PDF viewer is installed for you only (no administrator rights needed) in:\n" + p.dest +
			"\n\nSetup downloads the app runtime (about " + mb(cfg.ElectronSize) + ") from GitHub and checks it before using it. Your settings, signatures and PDFs are kept."
		W.showPage(verb+" "+appName+" "+cfg.Version, intro, "Put a shortcut on the Desktop", desktopDefault, verb, "Cancel", false)
	}
	welcome()
	W.present()
	var desktop, open bool
	W.onOK = func() {
		switch W.page {
		case "welcome", "error":
			if W.page == "welcome" {
				desktop = W.checked()
			}
			if !askToCloseApp(W.hwnd, "go on") {
				return
			}
			W.page = "working"
			swapped = false
			W.showPage("Installing "+appName+" "+cfg.Version, "Starting…", "", false, "", "Cancel", true)
			W.runWork(true, func(ctx context.Context) error { return install(ctx, p, cfg, app, desktop) })
		case "done":
			open = W.checked()
			pDestroyWindow.Call(W.hwnd)
		}
	}
	onFinished = func(err error) {
		switch {
		case err == nil:
			W.page = "done"
			W.showPage(appName+" is installed", "You'll find it in the Start menu"+map[bool]string{true: " and on the Desktop", false: ""}[desktop]+
				". It updates itself when a new version is out.\n\nTo remove it: Settings > Apps > Installed apps > "+appName+" > Uninstall.", "Open "+appName+" now", true, "Finish", "", false)
		case errors.Is(err, errCancelled):
			W.page = "welcome"
			welcome()
		default:
			W.page = "error"
			msg := err.Error()
			if swapped {
				msg += "\n\nThe new version is in place; Try again finishes setting it up."
			} else if !errors.Is(err, errInUse) {
				msg += "\n\nYour installed version (if any) wasn't changed."
			}
			W.showPage("Setup couldn't finish", msg, "", false, "Try again", "Close", false)
		}
	}
	W.loop()
	if open {
		exe := filepath.Join(p.dest, exeName)
		c := exec.Command(exe)
		c.Dir = p.dest
		c.Start()
	}
}

func runUninstall(p places) {
	if err := W.create("Uninstall " + appName); err != nil {
		messageBox(0, err.Error(), appName, mbOK|mbIconError)
		return
	}
	W.page = "welcome"
	W.showPage("Remove "+appName+"?", "This removes the app, its shortcuts, its \"Open with\" entry and its entry in Settings. Your PDFs are not touched.",
		"Also remove my settings, signatures and keyboard shortcuts", false, "Remove", "Cancel", false)
	W.present()
	var settingsToo bool
	W.onOK = func() {
		switch W.page {
		case "welcome", "error":
			if W.page == "welcome" {
				settingsToo = W.checked()
			}
			if !askToCloseApp(W.hwnd, "remove it") {
				return
			}
			W.page = "working"
			W.showPage("Removing "+appName, "Removing…", "", false, "", "", true)
			W.runWork(false, func(ctx context.Context) error { return uninstall(ctx, p, settingsToo) })
		case "done":
			pDestroyWindow.Call(W.hwnd)
		}
	}
	onFinished = func(err error) {
		if err == nil {
			W.page = "done"
			W.showPage(appName+" has been removed", "If you pinned it to the taskbar or Start, right-click the pin and choose Unpin.", "", false, "Close", "", false)
			return
		}
		W.page = "error"
		W.showPage("Not everything could be removed", err.Error(), "", false, "Try again", "Close", false)
	}
	W.loop()
}
