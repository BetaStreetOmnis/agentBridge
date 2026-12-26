package com.otterview.agentsessionbridge;

import android.os.Handler;
import android.os.Looper;
import java.io.File;

/** Stub used when the build omits the Sherpa-ONNX offline speech runtime (-PofflineVoice=false). */
final class OfflineSpeechRecognizer {
  private final StreamingASR.Listener listener;
  private final Handler ui = new Handler(Looper.getMainLooper());

  static boolean supported() {
    return false;
  }

  OfflineSpeechRecognizer(File modelDirectory, boolean conversation, StreamingASR.Listener listener) {
    this.listener = listener;
  }

  boolean isRunning() {
    return false;
  }

  void stop() {}

  void cancel() {}

  static final class Worker {
    void start(OfflineSpeechRecognizer session) {
      if (session != null && session.listener != null) {
        session.ui.post(() -> session.listener.onError(UiText.text("此设备不支持小镇离线识别")));
      }
    }

    void close() {}
  }
}
