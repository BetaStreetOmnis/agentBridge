package com.otterview.agentsessionbridge;

import android.webkit.JavascriptInterface;

/** Lab-edition WebView bridge adding local phone-action and note-draft commands. */
final class LabPhoneBridge extends PhoneBridge {
  private final PhoneLabCommands labCommands;

  LabPhoneBridge(MainActivity activity) {
    super(activity);
    this.labCommands = new PhoneLabCommands(controller);
  }

  LabPhoneBridge(PhoneController controller) {
    super(controller);
    this.labCommands = new PhoneLabCommands(controller);
  }

  @JavascriptInterface
  public String beginNoteCommand(String payload) {
    return labCommands.beginNoteCommand(payload);
  }

  @JavascriptInterface
  public String beginPhoneCommand(String payload) {
    return labCommands.beginPhoneCommand(payload);
  }
}
