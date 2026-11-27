# KSG Tag Generator — Android App Source

This directory contains a complete Android Studio (Kotlin) project that runs the **KSG Tag Generator System** natively on Android devices with full feature parity to the website:

- Login, Signup, Password Reset, and Role-based Access (via live Supabase backend)
- Dashboard analytics, tag generation, live font/layout drag styling, and photo uploads
- Manage Tags filtering, Print Selected Tags, and multi-tag PDF exports
- Bulk CSV/Excel import (Attachees & Interns)
- Native file saving (`Downloads/KSG Tags/`) for all PDF, PNG, and CSV exports
- Native Android Print Manager integration (`window.print()`)
- Hardware back-button navigation and automatic offline error recovery

## How to Build & Install the APK

1. Open **Android Studio** and choose **Open** → select the `android-app` folder inside this repository.
2. Wait for Gradle Sync to download dependencies (`androidx.core`, `androidx.appcompat`, `androidx.webkit`).
3. To point the app to a different domain/environment, update `APP_URL` in `app/src/main/java/ke/go/ksg/taggenerator/MainActivity.kt`.
4. Connect an Android device (USB debugging enabled) or start an Emulator and click **Run** (▶), or build an APK via **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

> **Instant Alternative (No Android Studio Required):** You can also install the website directly as a standalone app from Chrome on Android or Safari on iOS using the **Install App** button on the login screen or top toolbar.
