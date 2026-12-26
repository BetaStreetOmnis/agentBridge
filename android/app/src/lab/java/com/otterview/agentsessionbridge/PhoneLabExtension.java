package com.otterview.agentsessionbridge;

import android.webkit.WebView;

/** Lab edition enables local phone actions and Rednote draft/reminder workflows. */
final class PhoneLabExtension {
  private PhoneLabExtension() {}

  static PhoneBridge createBridge(MainActivity activity) {
    return new LabPhoneBridge(activity);
  }

  static void attach(MainActivity activity, WebView webView) {
    webView.addJavascriptInterface(new PhoneActions(activity), "PhoneActions");
  }
}
