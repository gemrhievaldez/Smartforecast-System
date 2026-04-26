# SmartForecast - Full System Startup Script (PowerShell)
# Starts backend and frontend servers automatically.

$APP_DIR = $PSScriptRoot
Set-Location $APP_DIR

Clear-Host
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  SMARTFORECAST - SYSTEM STARTUP" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Detect Python
$PYTHON_REL_PATH = "python"
if (Test-Path "$APP_DIR\.venv\Scripts\python.exe") {
    Write-Host "[Using virtual environment...]" -ForegroundColor Gray
    $PYTHON_REL_PATH = ".\.venv\Scripts\python.exe"
} else {
    try {
        & python --version | Out-Null
        $PYTHON_REL_PATH = "python"
    } catch {
        try {
            & py --version | Out-Null
            $PYTHON_REL_PATH = "py"
        } catch {
            Write-Host "ERROR: Python is not installed or not in your PATH." -ForegroundColor Red
            Write-Host "Please install Python from python.org" -ForegroundColor Yellow
            Read-Host "Press Enter to exit..."
            exit
        }
    }
}

# 2. Check MySQL
Write-Host "[Checking MySQL...]" -ForegroundColor Yellow
$mysqlCheck = netstat -ano | findstr :3306
if (-not $mysqlCheck) {
    Write-Host "WARNING: MySQL does not seem to be running on port 3306." -ForegroundColor Magenta
    Write-Host "Please ensure your MySQL server is started for the database to work." -ForegroundColor Yellow
    Write-Host ""
}

# 3. Database Setup (Required)

Write-Host "[1/4] Ensuring Database is ready..." -ForegroundColor Yellow
$env:DB_PASSWORD = "Zaine#2026"
& $PYTHON_REL_PATH backend/create_tables.py
& $PYTHON_REL_PATH backend/create_default_user.py
Write-Host "      Done." -ForegroundColor Green
Write-Host ""

# Kill old servers before starting new ones
Write-Host "[STOPPING OLD SERVERS]" -ForegroundColor Yellow
taskkill /F /IM python.exe 2>$null | Out-Null
Start-Sleep -Seconds 2
net stop mysqld 2>$null | Out-Null
Start-Sleep -Seconds 1
Write-Host "      Old processes terminated." -ForegroundColor Green
Write-Host ""


# 4. Start Backend
Write-Host "[2/4] Starting Backend API (Port 8001)..." -ForegroundColor Yellow
$backendWorkingDir = "$APP_DIR\backend"
# If using venv, adjust path for the backend subfolder
$backendPython = $PYTHON_REL_PATH
if ($PYTHON_REL_PATH -eq ".\.venv\Scripts\python.exe") {
    $backendPython = "..\.venv\Scripts\python.exe"
}
$backendArgs = @("-ExecutionPolicy", "Bypass", "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle = 'SmartForecast Backend'; cd '$backendWorkingDir'; & `"$backendPython`" server.py")
Start-Process powershell -ArgumentList $backendArgs -WorkingDirectory $backendWorkingDir

# Wait and check if port 8001 starts listening
$backendReady = $false
for ($i = 1; $i -le 10; $i++) {
    Write-Host "      Checking Backend (Attempt $i/10)..." -NoNewline
    $check = Get-NetTCPConnection -LocalPort 8001 -ErrorAction SilentlyContinue
    if ($check) {
        Write-Host " Ready!" -ForegroundColor Green
        $backendReady = $true
        break
    }
    Write-Host " Waiting..." -ForegroundColor Gray
    Start-Sleep -Seconds 2
}

if (-not $backendReady) {
    Write-Host "WARNING: Backend failed to start on port 8001. Check the new window for errors." -ForegroundColor Red
}
Write-Host ""

# 5. Start Frontend
Write-Host "[3/4] Starting Frontend Server (Port 8000)..." -ForegroundColor Yellow
$frontendWorkingDir = "$APP_DIR"
$frontendArgs = @("-ExecutionPolicy", "Bypass", "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle = 'SmartForecast Frontend'; & `"$PYTHON_REL_PATH`" frontend_server.py")
Start-Process powershell -ArgumentList $frontendArgs -WorkingDirectory $frontendWorkingDir

# Wait and check if port 8000 starts listening
$frontendReady = $false
for ($i = 1; $i -le 10; $i++) {
    Write-Host "      Checking Frontend (Attempt $i/10)..." -NoNewline
    $check = Get-NetTCPConnection -LocalPort 8000 -ErrorAction SilentlyContinue
    if ($check) {
        Write-Host " Ready!" -ForegroundColor Green
        $frontendReady = $true
        break
    }
    Write-Host " Waiting..." -ForegroundColor Gray
    Start-Sleep -Seconds 2
}

if (-not $frontendReady) {
    Write-Host "WARNING: Frontend failed to start on port 8000. Check the new window for errors." -ForegroundColor Red
}
Write-Host ""

# 6. Open Browser
Write-Host "[4/4] Opening browser..." -ForegroundColor Yellow
Start-Process "http://localhost:8000/html/Login.html"
Write-Host ""


Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  SYSTEM IS RUNNING!" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Login Credentials:" -ForegroundColor White
Write-Host "  - Business Owner: owner / owner123"
Write-Host "  - Staff:          staff / staff123"
Write-Host "  - Admin:          admin / admin123"
Write-Host ""
Write-Host "  IMPORTANT: Keep the two new PowerShell windows open." -ForegroundColor Yellow
Write-Host "  If a window closes, check for errors in that console." -ForegroundColor Yellow
Write-Host ""
Write-Host "Press ENTER to close this launcher window..."
Read-Host
