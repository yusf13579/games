@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul

echo ==============================================
echo       MAJLIS TARNEEB - ANDROID APK BUILDER
echo ==============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed.
  echo Install Node.js 22 or newer, then run this file again.
  pause
  exit /b 1
)

for /f %%v in ('node -p "Number(process.versions.node.split('.')[0])"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 22 (
  echo [ERROR] Node.js 22 or newer is required. Current version:
  node --version
  pause
  exit /b 1
)

if "%ANDROID_HOME%"=="" if exist "%LOCALAPPDATA%\Android\Sdk" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if "%ANDROID_SDK_ROOT%"=="" if not "%ANDROID_HOME%"=="" set "ANDROID_SDK_ROOT=%ANDROID_HOME%"
if "%ANDROID_HOME%"=="" (
  echo [ERROR] Android SDK was not found.
  echo Install Android Studio, then install Android SDK Platform and Build Tools.
  echo Usually the SDK path is: %%LOCALAPPDATA%%\Android\Sdk
  pause
  exit /b 1
)

if not exist "%ANDROID_HOME%\platform-tools" (
  echo [ERROR] Android SDK tools were not found in:
  echo %ANDROID_HOME%
  echo Open Android Studio ^> Tools ^> SDK Manager and install Android SDK Platform-Tools,
  echo Android SDK Build-Tools, and Android 16 / API 36 (or a newer stable API).
  pause
  exit /b 1
)

echo [1/5] Installing project packages...
call npm install
if errorlevel 1 goto fail

echo [2/5] Preparing mobile app files...
call npm run prepare:mobile
if errorlevel 1 goto fail

echo [3/5] Creating Android project if needed...
if not exist "android\gradlew.bat" (
  call npx cap add android
  if errorlevel 1 goto fail
)

echo [4/5] Syncing app and configuring local network permission...
node scripts\configure-android.js
if errorlevel 1 goto fail
call npx cap sync android
if errorlevel 1 goto fail
(echo sdk.dir=%ANDROID_HOME:\=/%)>android\local.properties

echo [5/5] Building debug APK...
pushd android
call gradlew.bat assembleDebug
if errorlevel 1 (
  popd
  goto fail
)
popd

echo.
echo ==============================================
echo BUILD COMPLETED
 echo APK: android\app\build\outputs\apk\debug\app-debug.apk
echo Copy this file to your Android phone and install it.
echo ==============================================
start "" "%CD%\android\app\build\outputs\apk\debug"
pause
exit /b 0

:fail
echo.
echo [ERROR] APK build failed. Read the error above.
pause
exit /b 1
