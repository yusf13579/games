@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ======================================
echo          مجلس طرنيب - تشغيل اللعبة
echo ======================================
where node >nul 2>nul
if errorlevel 1 (
  echo لم يتم العثور على Node.js. ثبّته أولاً من https://nodejs.org/
  pause
  exit /b 1
)
if not exist node_modules (
  echo جاري تثبيت متطلبات اللعبة لأول مرة...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo فشل تثبيت المتطلبات. تحقق من اتصال الإنترنت ثم أعد المحاولة.
    pause
    exit /b 1
  )
)
echo.
echo شغّل المتصفح على: http://localhost:3000
echo أوقف الخادم بالضغط على Ctrl+C
echo.
call npm start
pause
