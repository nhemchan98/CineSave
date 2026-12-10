!macro NSIS_HOOK_PREINSTALL
  IfFileExists "$LOCALAPPDATA\Documentary Film\uninstall.exe" 0 +2
    ExecWait '"$LOCALAPPDATA\Documentary Film\uninstall.exe" /S'
  Delete "$DESKTOP\Documentary Film.lnk"
  Delete "$SMPROGRAMS\Documentary Film.lnk"
!macroend
