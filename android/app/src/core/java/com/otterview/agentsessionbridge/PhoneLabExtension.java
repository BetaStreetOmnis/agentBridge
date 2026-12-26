package com.otterview.agentsessionbridge;

import android.webkit.WebView;

/** Core edition omits on-device accessibility actions and local Rednote draft workflows. */
final class PhoneLabExtension {
  private PhoneLabExtension() {}

  static PhoneBridge createBridge(MainActivity activity) {
    return new PhoneBridge(activity);
  }

  static void attach(MainActivity activity, WebView webView) {
    // Intentionally empty in the core edition.
  }
}
