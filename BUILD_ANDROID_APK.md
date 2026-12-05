# SoftCreation SPGS — Android APK Build Guide & Mobile Setup

This document provides step-by-step instructions to create and install the **Android APK** for the **SoftCreation Business Operations System (SPGS)**, as well as details on the system's responsive support across Android phones, tablets, and Windows screens.

---

## 🚀 Option 1: Turnkey 1-Click APK Build (Recommended)

Pre-configured build scripts are provided for both PowerShell and CMD:

### Running in PowerShell:
```powershell
.\build-apk.ps1
```

### Running in Command Prompt / Double-Click:
```cmd
.\build-apk.bat
```

The script will automatically:
1. Verify Node.js and Java JDK
2. Install `@capacitor/core`, `@capacitor/cli`, and `@capacitor/android`
3. Initialize and synchronize the Android native project (`npx cap sync android`)
4. Compile the Android APK via Gradle (`gradlew assembleDebug`)
5. Output the file **`SoftCreation-SPGS-v1.1.30-debug.apk`** directly in the project root!

---

## 🛠️ Option 2: Manual Command Line Steps

If you prefer to run the commands manually in your terminal, run the following:

### Step 1: Install Dependencies
```bash
npm install
```

### Step 2: Add Android Platform (First Time Only)
```bash
npx cap add android
```

### Step 3: Sync Web Assets to Android
Whenever you modify HTML, CSS, or JS files, synchronize them into the Android shell:
```bash
npx cap sync android
```

### Step 4: Build Debug APK
```bash
cd android
.\gradlew.bat assembleDebug
cd ..
```
The generated APK will be located at:
```
android\app\build\outputs\apk\debug\app-debug.apk
```

---

## 📱 Option 3: Open in Android Studio

If you want to test on an Android emulator or generate a signed Release APK for the Google Play Store:
```bash
npx cap open android
```
- In Android Studio, click **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
- Or select your connected Android device/emulator and click the green **Run (▶)** button.

---

## ⚡ Option 4: Instant PWA Install (No Compilation Needed)

The system now includes a full **Progressive Web App (PWA)** configuration (`manifest.json` and mobile responsive headers).
You can install it directly onto any Android phone or tablet without compiling an APK:
1. Open Google Chrome on your Android device and navigate to your SPGS URL (or localhost over local Wi-Fi).
2. Tap the three dots (⋮) in the top-right corner of Chrome.
3. Tap **"Add to Home Screen"** or **"Install App"**.
4. An icon named **SoftCreation SPGS** will appear on your phone's home screen, running in full-screen standalone mode with no browser URL bar!

---

## 📋 Prerequisites for Compiling the APK

To compile native Android APKs on Windows, make sure you have:
1. **Node.js**: v18.x, v20.x, or v22.x ([nodejs.org](https://nodejs.org))
2. **Java JDK**: JDK 17 (recommended for Gradle 8+ and modern Android SDKs)
   - You can download OpenJDK 17 from [adoptium.net](https://adoptium.net) or use the JDK bundled inside Android Studio.
   - Set environment variable `JAVA_HOME` pointing to your JDK folder (e.g. `C:\Program Files\Eclipse Adoptium\jdk-17.0.x`).
3. **Android SDK / Android Studio** ([developer.android.com/studio](https://developer.android.com/studio)):
   - Android SDK Platform 34 (Android 14) or 33 (Android 13).

---

## 📱 Universal Screen Size & Responsive Support

The user interface has been enhanced with `css/mobile-android.css` to dynamically adapt to any device:

| Device / Screen Size | Viewport Width | Behavior |
| :--- | :--- | :--- |
| **Android Mobile Phones** | 320px – 480px | - Modals adapt to 95vw with smooth internal scrolling<br>- Multi-column forms collapse to single column<br>- Hamburger menu for navigation<br>- Large touch targets (min 38–44px)<br>- Safe area padding for notches and gesture bars |
| **Android / Windows Tablets** | 600px – 1024px | - 2-column adaptive forms<br>- Horizontally scrollable sub-navigation and data tables<br>- Floating preview optimizes to modal view |
| **Desktop / Laptop** | 1200px+ | - Full multi-column view with live real-time print invoice preview |

---

## 📁 Key Files Created for Android

- **`capacitor.config.json`**: Capacitor native application configuration (Package ID: `lk.softcreation.spgs`).
- **`package.json`**: NPM package configuration and build scripts.
- **`manifest.json`**: Web App Manifest with icons, theme colors, and standalone display.
- **`build-apk.bat`**: 1-click Windows build automation script.
- **`css/mobile-android.css`**: Mobile, tablet, and touch-screen responsive CSS.
- **`assets/icons/icon.svg`**, **`icon-192.png`**, **`icon-512.png`**: High-resolution application launcher icons.

