@echo off
SETLOCAL EnableDelayedExpansion
TITLE SmartForecast - System Launcher
COLOR 0B

:: Ensure we are in the script's directory
pushd "%~dp0"
set "ROOT_DIR=%cd%"

echo ============================================================
echo   SMARTFORECAST - SYSTEM STARTUP
echo ============================================================
echo.

:: Start Backend
echo [1/3] Starting Backend API...
start "SmartForecast Backend" cmd /k "cd backend && python server.py"

:: Wait for backend to start
set BACKEND_READY=0
for /l %%i in (1,1,10) do (
    echo [Checking Backend Attempt %%i/10...]
    netstat -ano | findstr :8001 >nul 2>&1
    if !errorlevel! equ 0 (
        set BACKEND_READY=1
        goto :backend_up
    )
    timeout /t 2 /nobreak > nul
)
:backend_up
if !BACKEND_READY! equ 0 (
    echo WARNING: Backend failed to start on port 8001.
) else (
    echo Backend is Ready!
)
echo.

:: Start Frontend
echo [2/3] Starting Frontend Server...
start "SmartForecast Frontend" cmd /k "python frontend_server.py"

:: Wait for frontend to start
set FRONTEND_READY=0
for /l %%i in (1,1,10) do (
    echo [Checking Frontend Attempt %%i/10...]
    netstat -ano | findstr :8000 >nul 2>&1
    if !errorlevel! equ 0 (
        set FRONTEND_READY=1
        goto :frontend_up
    )
    timeout /t 2 /nobreak > nul
)
:frontend_up
if !FRONTEND_READY! equ 0 (
    echo WARNING: Frontend failed to start on port 8000.
) else (
    echo Frontend is Ready!
)
echo.

:: Launch Browser
echo [3/3] Launching SmartForecast...
start http://localhost:8000/html/Login.html

echo.
echo ============================================================
echo   SYSTEM IS RUNNING!
echo ============================================================
echo.
echo   Login Credentials:
echo   - Business Owner: owner / owner123
echo   - Staff:          staff / staff123
echo   - Admin:          admin / admin123
echo.
echo   IMPORTANT: Keep the two new windows open for the system to work.
echo   Press any key to close this launcher...
pause > nul
popd
