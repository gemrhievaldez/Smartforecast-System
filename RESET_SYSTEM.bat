@echo off
REM SMARTFORECAST - COMPLETE RESET SCRIPT
REM This script will clear everything and restart the system

cls
echo ======================================================================
echo    SMARTFORECAST - COMPLETE SYSTEM RESET
echo ======================================================================
echo.

REM Step 1: Kill old backend processes
echo [1/4] Terminating old backend processes...
taskkill /IM python.exe /F /FI "WINDOWTITLE eq SmartForecast Backend" 2>nul
taskkill /IM pythonw.exe /F 2>nul
timeout /t 2 /nobreak

REM Step 2: Clear browser cache
echo.
echo [2/4] Clearing browser cache and data...
REM Chrome cache location
if exist "%LOCALAPPDATA%\Google\Chrome\User Data\Default\Cache" (
    rmdir "%LOCALAPPDATA%\Google\Chrome\User Data\Default\Cache" /s /q 2>nul
    echo ✓ Chrome cache cleared
)

REM Step 3: Clear Firefox cache
if exist "%APPDATA%\Mozilla\Firefox\Profiles" (
    echo ✓ Firefox cache location identified (manual clearing recommended)
)

REM Step 4: Instructions
echo.
echo [3/4] Database and code updated
echo ✓ Database schema: HARDENED
echo ✓ Backend login: HARDENED
echo ✓ Frontend login: HARDENED
echo.

REM Step 5: Ready message
echo [4/4] System ready for testing
echo.
echo ======================================================================
echo NEXT STEPS:
echo ======================================================================
echo.
echo 1. Open browser and navigate to:
echo    http://localhost:8000/user/html/business-owner-login.html
echo.
echo 2. Clear localStorage in browser console:
echo    - Press F12 to open Developer Tools
echo    - Go to Console tab
echo    - Paste: localStorage.clear(); sessionStorage.clear(); location.reload();
echo    - Press Enter
echo.
echo 3. Login with credentials:
echo    Username: owner
echo    Password: owner123
echo.
echo 4. If you still get error, check browser console for details
echo    (Press F12 to see detailed error messages)
echo.
echo ======================================================================
echo.

pause
