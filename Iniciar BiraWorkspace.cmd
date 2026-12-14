@echo off
set ELECTRON_RUN_AS_NODE=
set BIRA_TEST_HIDDEN=
set BIRA_TEST_PROFILE=
setlocal
set "release=%~dp0apps\desktop\release"
set "packageDir=%release%\win-unpacked"
if exist "%~dp0apps\desktop\dist\preload\build-id.json" (
  for /f "usebackq delims=" %%I in ("%~dp0apps\desktop\dist\preload\build-id.json") do (
    if exist "%release%\validado-%%~I\win-unpacked\biraworkspace.exe" set "packageDir=%release%\validado-%%~I\win-unpacked"
  )
)
if exist "%packageDir%\biraworkspace.exe" (
  start "" "%packageDir%\biraworkspace.exe"
) else (
  echo Pacote local ainda nao encontrado. Consulte README.md.
  pause
)
