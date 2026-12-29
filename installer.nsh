; the reminders start the game at login. A real uninstall takes that entry away, an update keeps it
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Rusty Striker"
  ${endIf}
!macroend
