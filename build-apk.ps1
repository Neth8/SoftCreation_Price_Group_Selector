# SoftCreation SPGS - Android APK Build Automation Script
# Application ID: lk.softcreation.spgs
# Version: 1.1.30

Write-Host "=====================================================================" -ForegroundColor Cyan
Write-Host "   SoftCreation SPGS - Android APK Build Automation Tool" -ForegroundColor Cyan
Write-Host "   Application ID: lk.softcreation.spgs" -ForegroundColor Cyan
Write-Host "   Version: 1.1.30" -ForegroundColor Cyan
Write-Host "=====================================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Check Node.js
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    Write-Host "[ERROR] Node.js is not found in your PATH." -ForegroundColor Red
    Write-Host "Please install Node.js (v18 or higher recommended) from https://nodejs.org" -ForegroundColor Yellow
    exit 1
}

# 2. Check Java / JDK
$javaCmd = Get-Command java -ErrorAction SilentlyContinue
if (-not $javaCmd) {
    Write-Host "[WARNING] Java is not detected in your PATH." -ForegroundColor Yellow
    Write-Host "Android builds require JDK 17 (or Android Studio's bundled JDK)." -ForegroundColor Yellow
    Write-Host "If Gradle fails below, please install JDK 17 and set JAVA_HOME." -ForegroundColor Yellow
    Write-Host ""
}

# 3. Install Capacitor Dependencies if missing
if (-not (Test-Path "node_modules\@capacitor\core")) {
    Write-Host "[1/5] Installing Capacitor dependencies (npm install)..." -ForegroundColor Yellow
    npm install
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERROR] npm install failed. Please check your internet connection." -ForegroundColor Red
        exit 1
    }
} else {
    Write-Host "[1/5] Dependencies already installed." -ForegroundColor Green
}

# 4. Sync web assets into www/ distribution folder
Write-Host "[2/5] Preparing web assets in www/..." -ForegroundColor Yellow
node sync-www.js

# 5. Add Android Platform if not present
if (-not (Test-Path "android")) {
    Write-Host "[3/5] Initializing Android native project (npx cap add android)..." -ForegroundColor Yellow
    npx cap add android
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERROR] Failed to add Android platform." -ForegroundColor Red
        exit 1
    }
} else {
    Write-Host "[3/5] Android native project exists." -ForegroundColor Green
}

# 6. Synchronize web assets with Android project
Write-Host "[4/5] Syncing web assets and plugins to Android project..." -ForegroundColor Yellow
npx cap sync android
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERROR] Capacitor sync failed." -ForegroundColor Red
    exit 1
}

# 7. Build Debug APK with Gradle
Write-Host "[5/5] Compiling Android APK with Gradle (assembleDebug)..." -ForegroundColor Yellow
if (-not (Test-Path "android\gradlew.bat")) {
    Write-Host "[ERROR] gradlew.bat not found in android directory." -ForegroundColor Red
    exit 1
}

Push-Location android
.\gradlew.bat assembleDebug
$gradleCode = $LASTEXITCODE
Pop-Location

# 8. Check output APK
$apkSource = "android\app\build\outputs\apk\debug\app-debug.apk"
$apkTarget = "SoftCreation-SPGS-v1.1.30-debug.apk"

if (Test-Path $apkSource) {
    Copy-Item -Path $apkSource -Destination $apkTarget -Force
    Write-Host ""
    Write-Host "=====================================================================" -ForegroundColor Green
    Write-Host "   SUCCESS: Android APK Created Successfully!" -ForegroundColor Green
    Write-Host "=====================================================================" -ForegroundColor Green
    Write-Host ""
    Write-Host "   Output APK File: $PWD\$apkTarget" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "   How to install on your Android phone or tablet:" -ForegroundColor White
    Write-Host "   1. Copy '$apkTarget' to your phone via USB, Google Drive or WhatsApp." -ForegroundColor White
    Write-Host "   2. On your phone, tap the file and select 'Install'." -ForegroundColor White
    Write-Host "   3. If prompted, allow 'Install from Unknown Sources'." -ForegroundColor White
    Write-Host "   4. Open 'SoftCreation SPGS' from your home screen." -ForegroundColor White
    Write-Host "=====================================================================" -ForegroundColor Green
} else {
    Write-Host ""
    Write-Host "[NOTE] Gradle build finished. If APK was not placed at default path," -ForegroundColor Yellow
    Write-Host "check android\app\build\outputs\apk\debug\" -ForegroundColor Yellow
    Write-Host "Or open the project in Android Studio with: npx cap open android" -ForegroundColor Yellow
}

Write-Host ""
