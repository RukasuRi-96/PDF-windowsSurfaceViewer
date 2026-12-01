@echo off
setlocal
rem Removes Eagles PDF viewer: the app, its shortcuts, its "Open with" entry
rem and its entry in Settings (Apps), and saved updates; your settings too if
rem you say so. Your PDFs are never touched. Plain commands only.
title Uninstall Eagles PDF viewer
set "DEST=%LOCALAPPDATA%\Programs\Eagles PDF viewer"
set "DATA=%APPDATA%\Eagles PDF viewer"
echo.
echo  Uninstalling Eagles PDF viewer...

rem Close the app and wait until it has gone (up to 20 seconds).
taskkill /im EaglesPDF.exe /f >nul 2>&1
for /l %%i in (1,1,20) do (
  tasklist /fi "imagename eq EaglesPDF.exe" 2>nul | find /i "EaglesPDF.exe" >nul || goto closed
  timeout /t 1 /nobreak >nul
)
:closed

rem Shortcuts: Start menu, Desktop (also a OneDrive Desktop).
del /f /q "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Eagles PDF viewer.lnk" >nul 2>&1
del /f /q "%USERPROFILE%\Desktop\Eagles PDF viewer.lnk" >nul 2>&1
if defined OneDrive del /f /q "%OneDrive%\Desktop\Eagles PDF viewer.lnk" >nul 2>&1

rem "Open with", the PDF file type entry, and the entry in Settings (Apps).
reg delete "HKCU\Software\Classes\EaglesPDF.Document" /f >nul 2>&1
reg delete "HKCU\Software\Classes\.pdf\OpenWithProgids" /v "EaglesPDF.Document" /f >nul 2>&1
reg delete "HKCU\Software\Classes\Applications\EaglesPDF.exe" /f >nul 2>&1
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\EaglesPDF" /f >nul 2>&1

rem Saved updates, and anything left by an interrupted install.
if exist "%DATA%\versions" rmdir /s /q "%DATA%\versions"
if exist "%DATA%\update" rmdir /s /q "%DATA%\update"
if exist "%DEST%.old" rmdir /s /q "%DEST%.old"
if exist "%DEST%.new" rmdir /s /q "%DEST%.new"

rem Your settings, signatures and keyboard shortcuts: only if you say so.
echo.
choice /c YN /n /m " Also remove your settings, signatures and keyboard shortcuts? [Y/N] "
if errorlevel 2 goto keepdata
if exist "%DATA%" rmdir /s /q "%DATA%"
if exist "%APPDATA%\Inkleaf PDF" rmdir /s /q "%APPDATA%\Inkleaf PDF"
echo  Settings removed.
:keepdata

rem The program folder last. This file may be inside it, so step out of the
rem folder first and finish on this one line.
cd /d "%TEMP%"
(if exist "%DEST%" rmdir /s /q "%DEST%" >nul 2>&1) & if exist "%DEST%" (echo. & echo  Some files could not be removed because something is still using them: & echo    %DEST% & echo  Restart your PC, then run this again or delete that folder. & echo. & pause & exit /b 1) else (echo. & echo  Eagles PDF viewer has been removed. Your PDFs are untouched. & echo  If you pinned it to the taskbar or Start, right-click the pin and choose Unpin. & echo. & pause & exit /b 0)
