; Offline per-user Windows installer. Only the program files listed at build
; time can be removed. Books, settings, backups and exports stay untouched.
Unicode true
ManifestDPIAware true
ManifestSupportedOS all
RequestExecutionLevel user
CRCCheck force
SetCompressor zlib
SetDatablockOptimize on
SetOverwrite on
AllowSkipFiles off
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!define APPID "com.sjbooks.desktop"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPID}"
!define DEST "$LOCALAPPDATA\Programs\SJ Books"
Name "SJ Books"
OutFile ".build/SJ-Books-${VERSION}-Windows-x64-Setup.exe"
InstallDir "${DEST}"
BrandingText "SJ Books   ${VERSION}   /   Windows x64"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1033 "ProductName" "SJ Books"
VIAddVersionKey /LANG=1033 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "CompanyName" "SJ Books"
VIAddVersionKey /LANG=1033 "FileDescription" "SJ Books Setup"
VIAddVersionKey /LANG=1033 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Copyright SJ Books"

!define MUI_ICON ".build/icon.ico"
!define MUI_UNICON ".build/icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP ".build/wizard.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP ".build/wizard.bmp"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Welcome to SJ Books"
!define MUI_WELCOMEPAGE_TEXT "Set up SJ Books for your Windows account. You can work offline and keep your books on this computer.$\r$\n$\r$\nIf you already use SJ Books, back up your records and close the app before continuing.$\r$\n$\r$\nChoose Next to review shortcuts and disk space."
!insertmacro MUI_PAGE_WELCOME
!define MUI_COMPONENTSPAGE_SMALLDESC
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "SJ Books is ready"
!define MUI_FINISHPAGE_TEXT "Find SJ Books in the Start menu. Open the app to get started.$\r$\n$\r$\nKeep a regular backup of your books on another drive."
!define MUI_FINISHPAGE_RUN "$INSTDIR\SJ Books.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open SJ Books"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "This removes SJ Books and its shortcuts from your Windows account. Your local books, settings and backup files will stay on this computer.$\r$\n$\r$\nClose SJ Books before continuing."
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
!insertmacro MUI_LANGUAGE "English"

!macro Prepare
  ; Keep this fixed even if /D is passed to Setup.
  SetShellVarContext current
  StrCpy $INSTDIR "${DEST}"
  System::Call 'kernel32::CreateMutexW(p0,i0,w"Local\${APPID}.setup")p.r0?e'
  Pop $1
  ${If} $1 == 183
    MessageBox MB_ICONEXCLAMATION|MB_OK "SJ Books Setup is already running." /SD IDOK
    SetErrorLevel 1618
    Quit
  ${EndIf}
!macroend
Function .onInit
  ${Unless} ${AtLeastWin10}
  ${OrUnless} ${IsNativeAMD64}
    MessageBox MB_ICONSTOP|MB_OK "This installer requires a Windows 10 or later PC with an x64 processor." /SD IDOK
    SetErrorLevel 1633
    Quit
  ${EndUnless}
  !insertmacro Prepare
FunctionEnd
Function un.onInit
  !insertmacro Prepare
FunctionEnd

; Open for writing without sharing, never terminate a process with unsaved work.
!macro CheckClosed
  retry:
  IfFileExists "$INSTDIR\SJ Books.exe" 0 done
  System::Call 'kernel32::CreateFileW(w"$INSTDIR\SJ Books.exe",i0x40000000,i0,p0,i3,i0,p0)p.r0'
  ${If} $0 = -1
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "SJ Books is open or its files are locked. Close the app and choose Retry." /SD IDCANCEL IDRETRY retry
    Abort "SJ Books could not be closed."
  ${EndIf}
  System::Call 'kernel32::CloseHandle(p r0)'
  done:
!macroend

Section "SJ Books and Start menu shortcut" App
  SectionIn RO
  !insertmacro CheckClosed
  SetOutPath "$INSTDIR"
  File /r ".build/SJ Books-win32-x64/*"
  SetOutPath "$INSTDIR"
  ClearErrors
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "SJ Books"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REGKEY}" "Publisher" "SJ Books"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${REGKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\SJ Books.exe,0"
  WriteRegDWORD HKCU "${REGKEY}" "EstimatedSize" ${SIZE_KIB}
  WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
  CreateShortCut "$SMPROGRAMS\SJ Books.lnk" "$INSTDIR\SJ Books.exe"
  IfErrors 0 +2
    Abort "Setup could not register SJ Books. Check permissions and rerun Setup."
  WinShell::SetLnkAUMI "$SMPROGRAMS\SJ Books.lnk" "${APPID}"
SectionEnd
Section "Desktop shortcut" Shortcut
  CreateShortCut "$DESKTOP\SJ Books.lnk" "$INSTDIR\SJ Books.exe"
  WinShell::SetLnkAUMI "$DESKTOP\SJ Books.lnk" "${APPID}"
SectionEnd
!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${App} "Installs SJ Books in $INSTDIR and adds it to your Start menu."
  !insertmacro MUI_DESCRIPTION_TEXT ${Shortcut} "Adds an icon to your desktop so you can launch SJ Books directly."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
  !insertmacro CheckClosed
  SetOutPath "$TEMP"
  ClearErrors
  !include ".build/remove-files.nsh"
  IfErrors 0 +2
    Abort "Some program files are still in use. Close SJ Books and retry removal."
  !include ".build/remove-dirs.nsh"
  Delete "$SMPROGRAMS\SJ Books.lnk"
  Delete "$DESKTOP\SJ Books.lnk"
  DeleteRegKey HKCU "${REGKEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
