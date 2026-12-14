@echo off
setlocal
set "APP_HOME=%~dp0"
set "GRADLE_VERSION=8.9"
set "INSTALL_DIR=%USERPROFILE%\.gradle\wrapper\dists\gradle-%GRADLE_VERSION%-bin\expense-tracker"
set "GRADLE_BIN=%INSTALL_DIR%\gradle-%GRADLE_VERSION%\bin\gradle.bat"
if not exist "%GRADLE_BIN%" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$tmp=Join-Path $env:TEMP 'expense-tracker-gradle'; New-Item -ItemType Directory -Force -Path $tmp | Out-Null; Invoke-WebRequest 'https://services.gradle.org/distributions/gradle-%GRADLE_VERSION%-bin.zip' -OutFile (Join-Path $tmp 'gradle.zip'); Expand-Archive -Force (Join-Path $tmp 'gradle.zip') $tmp; New-Item -ItemType Directory -Force -Path '%INSTALL_DIR%' | Out-Null; Move-Item -Force (Join-Path $tmp 'gradle-%GRADLE_VERSION%') '%INSTALL_DIR%'"
  if errorlevel 1 exit /b 1
)
call "%GRADLE_BIN%" -p "%APP_HOME%" %*
exit /b %ERRORLEVEL%
