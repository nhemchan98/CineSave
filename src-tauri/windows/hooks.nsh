!macro NSIS_HOOK_PREINSTALL
  IfFileExists "$LOCALAPPDATA\Documentary Film\uninstall.exe" 0 +2
    ExecWait '"$LOCALAPPDATA\Documentary Film\uninstall.exe" /S'
  Delete "$DESKTOP\Documentary Film.lnk"
  Delete "$SMPROGRAMS\Documentary Film.lnk"
  IfFileExists "$LOCALAPPDATA\CineSave\uninstall.exe" 0 +2
    ExecWait '"$LOCALAPPDATA\CineSave\uninstall.exe" /S'
  Delete "$DESKTOP\CineSave.lnk"
  Delete "$SMPROGRAMS\CineSave.lnk"
!macroend
