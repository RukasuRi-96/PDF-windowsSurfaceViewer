EAGLES PDF VIEWER  -  fast touch & pen PDF reader for Windows
=============================================================

INSTALL
  1. Right-click EaglesPDF-Setup.zip > "Extract All..." > Extract.
  2. In the folder that opens, double-click  Install Eagles PDF viewer
     (its full name is "Install Eagles PDF viewer.cmd"; Windows usually hides
      the ".cmd" ending). Leave the "files" folder next to it.
     If Windows says "Windows protected your PC", click "More info"
     > "Run anyway". The app isn't code-signed.
  3. Setup downloads the app runtime (about 160 MB) straight from
     Electron's official GitHub releases, checks its SHA-256 fingerprint,
     and installs everything to  %LOCALAPPDATA%\Programs\Eagles PDF viewer.
     It takes a minute or two, then Eagles PDF viewer opens by itself and is
     on your Start menu and Desktop. No admin rights are needed.

UPDATES
  The app updates itself. When a new version is out it tells you (and
  a dot appears on the More (...) button): choose "Update now", then
  "Restart now" or "Later" (it starts the next time you open the app).
  Or More (...) > Check for updates. The update is checked against its
  fingerprint and kept in the app's data folder; nothing else runs and
  the installed files aren't changed. If a new version ever fails to
  start, the app goes back to the previous one and says so. Your
  settings, signatures and PDFs are kept. Updates come from
  github.com/RukasuRi-96/PDF-windowsSurfaceViewer.
  Versions 1.10 to 1.13.0 installed updates differently: install 1.13.1
  or later once with the installer.
  You can also run a new "Install Eagles PDF viewer" the same way. It
  closes the app, sets up the new version next to the old one and only
  then swaps them. If setup says Windows won't let go of the installed
  version, restart your PC and run it again. If you had "Inkleaf PDF"
  (this app's earlier name), setup replaces it and keeps its settings.

  If "Install Eagles PDF viewer" is missing (some antivirus or company
  policies remove .cmd files), open the "files" folder, right-click
  "setup" (setup.ps1) and choose "Run with PowerShell".

  If Windows Security removes a file or says it is a threat: the app is
  not code-signed and its installer is a script, so antivirus judges it
  by behaviour. Versions 1.10 to 1.13.0 also installed updates with a
  hidden PowerShell helper, which often looks like malware; 1.13.1 and
  later don't. See Windows Security > Virus & threat protection >
  Protection history for what was flagged. On a work PC, ask your IT
  team before allowing anything.

FIRST RUN
  Click "Open folder" and pick the folder where your PDFs live.
  Every PDF inside it - including all subfolders - appears on the left.
  Use the filter box to find a file by name. The list updates by itself
  when files are added or removed.

TOUCH & PEN
  Finger drag ............ pan (flick to glide)
  Two-finger pinch ....... zoom around your fingers
  Double-tap ............. zoom in / back to fit width
  Pen .................... uses the selected tool
  Pen eraser end ......... erase
  Pen side button (hold) . lasso: select markups (any tool)
  Resting your palm while the pen is near the screen is ignored.
  The finger button in the toolbar (or T) lets one finger draw instead.

MOUSE
  Middle-button drag ..... pan the page (whatever tool is selected)
  Mouse wheel ............ scrolls pages, or zooms at the pointer.
                           Choose in the  ...  menu: "Mouse wheel scrolls"
                           or "Mouse wheel zooms". Ctrl+wheel always zooms;
                           in zoom mode Shift+wheel scrolls.

TOOLS (tap the active tool again for colors and thickness)
  Select (V)  Pan (H)  Highlight (M)  Pen (P)  Shapes (B)  Signature (S)
  Eraser (E)  Lasso (L)  Snip (C)  Edit content (X)  Measure (R)
  Highlight: in its colour menu choose Words (snaps to text; where
  there is no text it becomes a marker) or Draw (a freehand marker).
  Drawing tools always draw, even on top of other markups.

SELECT, MOVE, EDIT OR DELETE A MARKUP (V)
  With the Select tool, tap any markup: shape, text, callout, pen
  stroke, signature, highlight or measurement. Drag it to move it, drag
  its handles to resize or re-point it, tap it again (or Enter) to
  retype a text box or callout, and press Delete (or the Delete button)
  to remove it. The colored dot next to the tools restyles it.
  Highlights and measurements can be deleted but not moved.

SHAPES (B) - tap the tool again (or its small arrow) to choose
  Box, Line, Arrow, Cloud: drag. Shift keeps lines at 0/45/90 degrees.
  Callout: drag from the spot you're marking to where the text goes,
  then type. Text: tap (or drag to set the width), then type.
  While typing: Enter or Done = finish, Shift+Enter = new line,
  Esc = cancel. The same menu sets text size and a white background.
  To change a shape later, use the Select tool (V), see above.

SIGN (S)
  1. Choose the Signature tool and click "Add signature from file..."
     (a photo or scan: PNG, JPG, GIF, BMP or WebP).
  2. The paper background is removed for you. Slide "Remove
     background" right to remove more, left to keep faint strokes.
     Pick the ink colour and click "Use signature".
  3. Drag the signature into place, drag a corner to resize it, then
     click Place (or press Enter).
  Next time: tap it in My signatures, or just tap the page with the
  Signature tool to place your last one. Tap a placed signature to move,
  resize or delete it (Delete button or Delete key). "Choose folder..."
  lists the images in a folder of signatures.

EDIT THE PAGE'S CONTENT (X)
  Drag a box to erase an area: text, pictures, lines, and the markups
  you added inside it.
  Tap a line of text to retype it, then press Enter. It keeps the
  line's font, size, bold/italic, colour and position. Tap it again to
  change it again, before or after saving.
  Everything is applied when you save (the app asks first for erase
  areas): what is under them is removed from the PDF for good. Use
  Save as to keep the original.

PAGES (button at the top right, or Ctrl+Shift+P)
  A thumbnail of every page. Click one to go there; Ctrl/Shift+click
  selects several. Delete key or the bin button deletes them. The +
  button (or right-click a page; with a finger, press and hold) adds a
  blank page (A4, A3, A5, Letter, Legal, Tabloid, portrait or landscape)
  or pages from another PDF, and duplicates, rotates or moves pages.
  Drag pages with the mouse or pen to reorder them; with a finger,
  drag a page by its grip (the dotted handle), or press and hold it
  until it lifts, then drag it. Drop pages on another PDF open side by
  side to copy them there. Ctrl+Z undoes.
  Page size: the slider at the top of the panel (or - and +), a
  two-finger pinch over the pages, or Ctrl + mouse wheel there. Panel
  size: drag its left edge; double-click the edge for normal width.
  Small pages or a wide panel show the pages in a grid; drag them
  anywhere in it. Both sizes are kept for next time.
  The page you are reading is highlighted. If the PDF names its pages
  (like A-101) or has bookmarks, the names are shown too: the tag button
  at the top of the panel switches between numbers, names or both.
  Ctrl+G (or click the page counter) goes to a page by number or name.

SNIP: COPY PART OF A PAGE AS A PICTURE (C)
  Drag a box, or draw around something (a lasso), with the pen, mouse
  or a finger. It is copied as a picture (other apps can paste it too).
  To paste it at exactly the same size, no keyboard needed: tap the
  page where it should go (in any open PDF). Or press and hold the
  page with a finger (or right-click) > "Paste picture here", or tap
  "Paste" on the "Copied" message. With a keyboard: Ctrl+V.
  Drag the picture to move it, drag a corner to resize it (it keeps its
  proportions), Delete removes it.

PRESS AND HOLD THE PAGE (or right-click)
  Paste here, Snip, Lasso, Select all markups on this page, Open a PDF
  side by side, Close this PDF.

LASSO: SELECT SEVERAL MARKUPS (L, or hold the pen's side button)
  Draw round markups, or over them. Then drag inside the frame to move
  them, drag a corner to resize them (proportions kept), or use the bar:
  Copy, Duplicate, Delete. Paste with press and hold > "Paste here" (or
  Ctrl+V), on any page of any open PDF. Arrow keys nudge them. Each
  change is one undo step.

SEARCH (Ctrl+F)
  Type words: every match is marked, Enter / Shift+Enter (or the
  arrows) go to the next / previous one, the list button shows them all
  with their context. Esc closes it.

MARKUPS LIST (Markups button, top right, or Ctrl+Shift+M)
  Every markup in the PDF, page by page, with its words and colour.
  Choose a kind at the top; tap one to go to it and select it.

TOOLBAR: More (...) > Customize the toolbar (or right-click it)
  Tick the buttons to show. With many, the buttons get smaller so all
  fit. Hidden ones stay in the More (...) menu and on their keys.

TABS: SEVERAL PDFS OPEN AT ONCE
  Opening a PDF adds a tab along the top; the PDF you had open stays
  open. Tap a tab (or Ctrl+Tab / Ctrl+Shift+Tab) to switch. Each tab
  keeps its page, zoom, undo and unsaved changes (blue dot). X on a tab,
  Ctrl+W or a middle-click closes it (asking first about unsaved
  changes). Drag a tab to reorder it (with a finger: hold it a moment,
  or pull it down, then drag). Right-click or hold a tab for its menu.
  Up to 20 tabs; tabs out of view sleep to save memory. The same tabs
  open again next time.

SIDE BY SIDE: UP TO FOUR PANES AT ONCE
  Right-click a PDF in the file list (with a finger: press and hold)
  > "Open side by side", or press Ctrl+Shift+O. Each pane has its own
  tabs. Every PDF works the same: write, draw, sign, snip, change pages,
  undo and save in any of them. The one you touched last is the one in
  use (blue line on its tab); the toolbar, keys and Pages panel follow
  it. Drag a tab onto another pane to move it there, or to the edge of
  a pane for a new pane on that side; drag the bar between two panes to
  resize them. In portrait they stack. The same panes open again next
  time.

LINKS
  Click or tap a link to follow it: a place in the PDF (Backspace comes
  back), another PDF next to it (opens in a tab at its page), or a web or
  e-mail address (asks first, then your browser or mail app; "Don't ask
  again" stops asking). Addresses written in the text work too. With the
  mouse this works with the Select and Pan tools; with a drawing tool,
  Ctrl+click. A finger tap works with any tool.

BACK TO YOUR PREVIOUS VIEW
  Backspace, the back button on your mouse, Alt+Left or the arrow in
  the toolbar go back to where you were before a jump (a page from the
  Pages panel or Go to, a search result, a markup from the list) or a
  long scroll or big zoom. Shift+Backspace, the mouse's forward button or
  Alt+Right go forward again. Backspace no longer deletes markups or
  pages; use the Delete key.

READ TEXT FROM SCANS AND PICTURES (OCR, O)
  Read text in the toolbar (or the O key): drag a box over text, or a
  picture of text, to read it; correct it and Copy it. More (...) >
  Recognize text (OCR) reads whole pages (this one, the selected ones or
  all) and puts the words over them as invisible text, so you can search,
  select and copy them; Ctrl+Z takes it off, Save keeps it. More (...) >
  Read text from a picture file reads a PNG or JPG. Works offline, in
  English. Check the text before you rely on it.

MERGE PDFS
  In the file list, Ctrl+click the PDFs you want (Shift+click for a
  range), right-click one of them > "Merge N PDFs...". Or right-click a
  folder > "Merge all PDFs in this folder..." (subfolders included).
  Set the order, choose where to save; the merged PDF opens.
  With a finger: press and hold a PDF > "Select for merging", tap the
  others, then tap "Merge..." at the bottom of the list.

SAVING
  Ctrl+S saves the annotations straight into the PDF as standard PDF
  annotations, so they show up in Acrobat, Edge, Bluebeam, etc.
  Ctrl+Shift+S = Save as.  Ctrl+Z / Ctrl+Y = undo / redo.
  Autosave: More (...) > Autosave. Each PDF then saves itself a few
  seconds after you stop. Erase areas and retyped text still wait for
  Ctrl+S (they can't be undone), and a file changed by another program
  is never overwritten without asking.

EMBED MARKUPS: More (...) > Embed markups...
  Makes highlights, drawings, shapes, text, signatures and pictures
  part of the pages, so they can no longer be moved, edited or deleted
  (in any PDF app). Choose "Save as a copy..." (the open file keeps its
  editable markups) or "Replace this file".

CHANGE ANY SHORTCUT: More (...) > Keyboard shortcuts (Ctrl+K)
  Search for a command, click "Add shortcut", press the keys you want.

OTHER KEYS
  Ctrl+O open folder   Ctrl+Shift+F filter files   Ctrl+B file list
  Alt+Up / Alt+Down previous / next PDF   Ctrl+0 fit width   Ctrl+9 fit page
  F11 full screen

UNINSTALL
  Settings > Apps > Installed apps > Eagles PDF viewer > Uninstall, or
  run Uninstall.cmd (in the "files" folder of the setup zip, or in the
  app's folder). It closes the app and removes it, its shortcuts and its
  "Open with" entry, and asks whether to remove your settings and
  signatures too (Y for a complete removal). It says "has been removed"
  only once the app's folder is really gone. Your PDFs are never touched.
  Unpin any taskbar or Start pin yourself (right-click > Unpin).

Third-party: MuPDF (AGPL-3.0, Artifex), Electron/Chromium (MIT/BSD),
Lucide icons (ISC). See the 'licenses' folder and LICENSES.chromium.html.
