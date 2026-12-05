@echo off
setlocal EnableExtensions

echo =====================================================================
echo    SoftCreation SPGS - Android APK Build Automation Tool
echo    Application ID: lk.softcreation.spgs
echo    Version: 1.1.30
echo =====================================================================
echo.

REM 1. Check Node.js
where node >nul 2>&1
if errorlevel 1 goto NoNode
goto NodeOk

:NoNode
echo [ERROR] Node.js is not found in your PATH.
echo Please install Node.js v18 or higher from https://nodejs.org
pause
exit /b 1

:NodeOk
REM 2. Check Java / JDK
where java >nul 2>&1
if errorlevel 1 (
    echo [WARNING] Java is not detected in your PATH.
    echo Android builds require JDK 17 or Android Studio bundled JDK.
    echo If gradle fails, please install JDK 17 and set JAVA_HOME.
    echo.
)

REM 3. Install Capacitor Dependencies if missing
if not exist "node_modules\@capacitor\core" (
    echo [1/5] Installing Capacitor dependencies...
    call npm install
    if errorlevel 1 (
        echo [ERROR] npm install failed. Please check your internet connection.
        pause
        exit /b 1
    )
) else (
    echo [1/5] Dependencies already installed.
)

REM 4. Prepare web assets in www distribution directory
echo [2/5] Preparing web assets in www/ directory...
call node sync-www.js
if errorlevel 1 (
    echo [ERROR] Failed to prepare web assets.
    pause
    exit /b 1
)

REM 5. Add Android Platform if not present
if not exist "android" (
    echo [3/5] Initializing Android native project...
    call npx cap add android
    if errorlevel 1 (
        echo [ERROR] Failed to add Android platform.
        pause
        exit /b 1
    )
) else (
    echo [3/5] Android native project exists.
)

REM 6. Synchronize web assets with Android project
echo [4/5] Syncing web assets and plugins to Android project...
call npx cap sync android
if errorlevel 1 (
    echo [ERROR] Capacitor sync failed.
    pause
    exit /b 1
)

REM 7. Build Debug APK with Gradle
echo [5/5] Compiling Android APK with Gradle...
if not exist "android\gradlew.bat" (
    echo [ERROR] gradlew.bat not found in android directory.
    pause
    exit /b 1
)

cd android
call gradlew.bat assembleDebug
cd ..

REM 8. Check output APK
set "APK_SOURCE=android\app\build\outputs\apk\debug\app-debug.apk"
set "APK_TARGET=SoftCreation-SPGS-v1.1.30-debug.apk"

if exist "%APK_SOURCE%" (
    copy /Y "%APK_SOURCE%" "%APK_TARGET%" >nul
    echo.
    echo =====================================================================
    echo    SUCCESS: Android APK Created Successfully!
    echo =====================================================================
    echo.
    echo    Output APK File: %CD%\%APK_TARGET%
    echo.
    echo    How to install on Android phone or tablet:
    echo    - Copy "%APK_TARGET%" to your phone via USB, Google Drive or WhatsApp.
    echo    - On your phone, tap the file and select "Install".
    echo    - If prompted, allow "Install from Unknown Sources".
    echo    - Open "SoftCreation SPGS" from your home screen.
    echo =====================================================================
) else (
    echo.
    echo [NOTE] Gradle build finished. If APK was not placed at default path,
    echo check android\app\build\outputs\apk\debug\
    echo Or open the project in Android Studio with: npx cap open android
)

echo.
pause
