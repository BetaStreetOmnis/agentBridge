# Keep WebView JavaScript bridge methods exposed via @JavascriptInterface.
-keepattributes *Annotation*
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.otterview.agentsessionbridge.PhoneBridge { *; }
-keep class com.otterview.agentsessionbridge.LabPhoneBridge { *; }
-keep class com.otterview.agentsessionbridge.ConnectorBridge { *; }
-keep class com.otterview.agentsessionbridge.PhoneActions { *; }

# JSch instantiates crypto, key-exchange and auth classes by name via Class.forName.
-keep class com.jcraft.jsch.** { *; }
-dontwarn com.jcraft.jsch.**

# BouncyCastle portable crypto fallback used by JSch on Android (e.g., Ed25519).
-keep class org.bouncycastle.jcajce.provider.** { *; }
-keep class org.bouncycastle.jce.provider.** { *; }
-keep class org.bouncycastle.crypto.** { *; }
-keep class org.bouncycastle.math.** { *; }
-dontwarn org.bouncycastle.**

# WebRTC native library looks up org.webrtc classes and @CalledByNative methods via JNI.
-keep class org.webrtc.** { *; }
-dontwarn org.webrtc.**

# Sherpa-ONNX JNI bindings (present when -PofflineVoice=true).
-keep class com.k2fsa.sherpa.onnx.** { *; }
-dontwarn com.k2fsa.sherpa.onnx.**

# ZXing barcode scanner activity/views.
-keep class com.journeyapps.barcodescanner.** { *; }
-keep class com.google.zxing.** { *; }

# OkHttp optional platform integrations not shipped on Android.
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
-dontwarn javax.annotation.**
