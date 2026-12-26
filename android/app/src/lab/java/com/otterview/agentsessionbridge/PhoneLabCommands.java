package com.otterview.agentsessionbridge;

import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** Lab-only chat command routing for local phone actions and Rednote note drafts. */
final class PhoneLabCommands {
  private final PhoneController controller;

  PhoneLabCommands(PhoneController controller) {
    this.controller = controller;
  }

  public String beginNoteCommand(String payload) {
    boolean acquired = false;
    try {
      JSONObject input = new JSONObject(payload);
      String value = input.optString("content");
      if (!NoteCommand.accepts(value)) {
        return PhoneController.extensionSuccess(new JSONObject().put("handled", false));
      }
      if (controller.activity == null) {
        throw new IllegalStateException("请在手机小镇中使用 / Open Office Town on your phone");
      }
      // Validate intent/time before starting a model request or changing local drafts.
      JSONObject preferences = NotePreferences.read(controller.activity);
      if (!NoteCommand.listRequest(value)) {
        NoteCommand.dueAt(value, preferences, System.currentTimeMillis());
      }
      JSONObject model = (NoteCommand.existing(value) || NoteCommand.listRequest(value))
          ? new JSONObject() : controller.extensionReadyStudioModel();
      if (!controller.store.beginStudioTurn()) {
        throw new IllegalStateException(UiText.text("上一条管家消息仍在处理，请等待回复"));
      }
      acquired = true;
      int id = controller.store.nextId();
      int scope = input.optInt("taskId");
      JSONObject operation = controller.extensionRegisterOperation(
          id, "model", UiText.english() ? "Writing your note…" : "正在生成笔记文案…");
      controller.extensionStartWorker("note-command-" + id, () -> {
        try {
          String answer;
          try {
            answer = executeNoteCommand(value, preferences, model, id);
          } catch (Exception error) {
            answer = (UiText.english() ? "Note request did not complete: " : "笔记请求未全部完成：")
                + error.getMessage()
                + (UiText.english()
                    ? "\nCheck the draft list before retrying to avoid duplicates. Nothing was published."
                    : "\n请先查看笔记列表再重试，避免重复生成。没有发布任何内容。");
          }
          JSONArray messages = PhoneCommand.appendTurn(
              controller.store.studioMessages(), value, answer, PhoneController.now(), "studio-" + id, scope);
          controller.store.saveStudioMessages(messages);
          controller.operations.completeStudio(
              id,
              UiText.english() ? "Note result saved" : "笔记结果已保存",
              controller.extensionLocalStudioSnapshot()
                  .put("messages", messages)
                  .put("reply", messages.getJSONObject(messages.length() - 1)));
        } catch (Exception error) {
          try {
            controller.extensionUpdateOperation(
                id, "failed", UiText.text("笔记结果无法保存，请先查看笔记列表，避免重复生成"), "");
          } catch (Exception ignored) {
          }
        } finally {
          controller.store.endStudioTurn();
        }
      });
      return PhoneController.extensionSuccess(new JSONObject().put("handled", true).put("operation", operation));
    } catch (Exception error) {
      if (acquired) controller.store.endStudioTurn();
      return PhoneController.extensionFailure(error);
    }
  }

  private String executeNoteCommand(String value, JSONObject preferences, JSONObject model, int id) throws Exception {
    if (NoteCommand.listRequest(value)) {
      NoteTasks.markDue(controller.activity, System.currentTimeMillis());
      JSONArray notes = NoteTasks.list(controller.activity);
      if (notes.length() == 0) {
        return UiText.english() ? "No local note drafts or reminders yet." : "还没有本机笔记草稿或提醒。";
      }
      StringBuilder summary = new StringBuilder(
          UiText.english() ? "Local drafts and reminders (not published):" : "本机笔记与提醒（均未确认发布）：");
      for (int i = notes.length() - 1; i >= Math.max(0, notes.length() - 20); i--) {
        JSONObject n = notes.getJSONObject(i);
        long due = n.optLong("dueAt");
        summary.append("\n\n• ").append(n.optString("title")).append("\n").append(n.optString("id"));
        if (due > 0) {
          summary.append("\n").append(
              java.time.Instant.ofEpochMilli(due).atZone(java.time.ZoneId.of(preferences.optString("zone"))));
        }
        summary.append(" · ").append(
            n.optString("state").equals("due")
                ? (UiText.english() ? "Due" : "待发布")
                : due > 0
                    ? (UiText.english() ? "Reminder scheduled" : "已安排提醒")
                    : (UiText.english() ? "Draft" : "草稿"));
      }
      return summary.toString();
    }
    boolean existing = NoteCommand.existing(value);
    JSONObject previous = null;
    if (existing) {
      JSONArray notes = NoteTasks.list(controller.activity);
      if (notes.length() == 0) {
        throw new IllegalArgumentException("还没有笔记草稿 / No draft exists yet");
      }
      previous = notes.getJSONObject(notes.length() - 1);
    }
    long due = NoteCommand.scheduleRequested(value) || !existing
        ? NoteCommand.dueAt(value, preferences, System.currentTimeMillis())
        : previous.optLong("dueAt");
    String mode = NoteCommand.imageMode(value, preferences);
    String image = "";
    if (existing && !value.matches("(?s).*(配图|选图|图片|纯文字|无图).*")) {
      mode = "keep";
      image = previous.optString("image");
    }
    if (mode.equals("last")) {
      JSONArray notes = NoteTasks.list(controller.activity);
      for (int i = notes.length() - 1; i >= 0; i--) {
        String candidate = notes.getJSONObject(i).optString("image");
        if (!candidate.isEmpty()) {
          image = candidate;
          break;
        }
      }
      if (image.isEmpty()) {
        throw new IllegalArgumentException("没有可复用的图片，请说“配图”来选择图片 / No previous image; request an image picker");
      }
      try (java.io.InputStream check = controller.activity.getContentResolver().openInputStream(android.net.Uri.parse(image))) {
        if (check == null) {
          throw new IllegalArgumentException("上一张图片已不可用 / Previous image unavailable");
        }
      }
    }
    JSONObject copy;
    if (existing) {
      copy = new JSONObject()
          .put("title", previous.optString("title"))
          .put("body", previous.optString("body"))
          .put("id", previous.optString("id"));
    } else {
      JSONArray request = NoteCommand.messages(value, preferences);
      String raw;
      if (model.optString("runtime").equals("pi")) {
        JSONObject empty = new JSONObject()
            .put("generatedAt", PhoneController.now())
            .put("tasks", new JSONArray())
            .put("machines", new JSONArray())
            .put("memories", new JSONArray());
        raw = controller.extensionPiButlerReply(
            model, request.getJSONObject(0).optString("content") + "\n用户要求：" + value,
            empty, 0, id, text -> {}, progress -> {}, true);
      } else {
        JSONObject response = new JSONObject(controller.extensionChatCompletion(model, request, null));
        JSONArray choices = response.optJSONArray("choices");
        if (choices == null || choices.length() == 0 || choices.getJSONObject(0).optJSONObject("message") == null) {
          throw new IllegalStateException("模型没有返回文案 / Model returned no note");
        }
        raw = controller.extensionModelMessageText(choices.getJSONObject(0).getJSONObject("message"));
      }
      copy = NoteCommand.copy(raw);
    }
    if (due > 0 && due <= System.currentTimeMillis() && existing && !NoteCommand.scheduleRequested(value)) {
      due = 0;
    }
    copy.put("dueAt", due).put("image", image);
    JSONObject note = NoteTasks.validate(copy, System.currentTimeMillis());
    note.put("imageStatus", mode.equals("ask") ? "pending" : image.isEmpty() ? "none" : "selected");
    NoteTasks.save(controller.activity, note);
    String noteId = note.optString("id");
    boolean scheduled = NoteTasks.schedule(controller.activity);
    if (mode.equals("ask")) {
      controller.extensionUpdateOperation(
          id, "phone",
          UiText.english()
              ? "Choose an image in the system picker…"
              : "请在系统选择器选一张图片；取消也会保留文字草稿",
          "");
      controller.activity.runOnUiThread(() -> {
        try {
          if (controller.activity.isFinishing()
              || !controller.activity.hasWindowFocus()
              || controller.activity.getSystemService(android.app.KeyguardManager.class).isKeyguardLocked()) {
            throw new IllegalStateException("Phone unavailable");
          }
          controller.activity.startActivity(
              new android.content.Intent(controller.activity, NoteImageActivity.class).putExtra("noteId", noteId));
        } catch (Exception error) {
          try {
            NoteTasks.completeImage(controller.activity, noteId, "", "failed");
          } catch (Exception ignored) {
          }
        }
      });
      long until = android.os.SystemClock.elapsedRealtime() + 90000;
      while (android.os.SystemClock.elapsedRealtime() < until) {
        note = NoteTasks.find(controller.activity, noteId);
        if (!note.optString("imageStatus").equals("pending")) break;
        Thread.sleep(300);
      }
    }
    String status = note.optString("imageStatus");
    String picture = status.equals("selected")
        ? (UiText.english() ? "1 image selected" : "已选 1 张图片")
        : status.equals("pending")
            ? (UiText.english() ? "Image picker pending; draft saved" : "图片仍待选择，文字草稿已保存")
            : status.equals("cancelled")
                ? (UiText.english() ? "Image selection cancelled; text draft kept" : "已取消选图，保留文字草稿")
                : status.equals("failed")
                    ? (UiText.english() ? "Image selection failed; choose again in the draft" : "选图未完成，请在草稿中重选")
                    : (UiText.english() ? "Text only" : "纯文字");
    boolean notifications = controller.activity
        .getSystemService(android.app.NotificationManager.class)
        .areNotificationsEnabled();
    String timing = due == 0
        ? (UiText.english() ? "No reminder" : "未设置提醒")
        : (UiText.english() ? "Reminder: " : "提醒时间：")
            + java.time.Instant.ofEpochMilli(due).atZone(java.time.ZoneId.of(preferences.optString("zone")))
            + (scheduled
                ? ""
                : (UiText.english()
                    ? " (system rejected scheduling; save again)"
                    : "（系统未接受调度，请重新保存）"));
    return (UiText.english() ? "Draft saved locally" : "已保存本机草稿") + " · " + noteId
        + "\n\n" + note.optString("title")
        + "\n\n" + note.optString("body")
        + "\n\n" + picture
        + "\n" + timing
        + (due > 0 && !notifications
            ? (UiText.english()
                ? "\nNotifications are disabled. Enable notifications in Android settings for reminders."
                : "\n通知已关闭，请到系统设置允许小镇通知，才能收到提醒。")
            : "")
        + "\n"
        + (UiText.english()
            ? "Not published. Open Phone actions → Rednote drafts to review and hand off. Reminder delivery depends on Android and notification permission."
            : "尚未发布。可在“手机操作 → 小红书笔记”查看、修改并交给小红书；提醒受系统调度及通知权限影响。");
  }

  /** Only called for a fresh user send in the local phone conversation. */
  public String beginPhoneCommand(String payload) {
    boolean acquired = false;
    try {
      JSONObject input = new JSONObject(payload);
      String value = input.optString("content");
      PhoneCommand command = PhoneCommand.parse(value);
      if (command == null) {
        return PhoneController.extensionSuccess(new JSONObject().put("handled", false));
      }
      if (controller.activity == null) {
        throw new IllegalStateException("手机操作需要小镇前台页面 / Open Office Town to run phone actions");
      }
      if (!controller.store.beginStudioTurn()) {
        throw new IllegalStateException(UiText.text("上一条管家消息仍在处理，请等待回复"));
      }
      acquired = true;
      int id = controller.store.nextId();
      int scope = input.optInt("taskId");
      JSONObject operation = controller.extensionRegisterOperation(
          id, "phone", UiText.english() ? "Matching an installed app…" : "正在匹配手机 App…");
      controller.extensionStartWorker("phone-command-" + id, () -> {
        try {
          String answer = executePhoneCommand(command, id);
          JSONArray messages = PhoneCommand.appendTurn(
              controller.store.studioMessages(), value, answer, PhoneController.now(), "studio-" + id, scope);
          controller.store.saveStudioMessages(messages);
          JSONObject reply = messages.getJSONObject(messages.length() - 1);
          controller.operations.completeStudio(
              id,
              UiText.english() ? "Phone action result received" : "手机操作结果已返回",
              controller.extensionLocalStudioSnapshot().put("messages", messages).put("reply", reply));
        } catch (Exception error) {
          try {
            controller.extensionUpdateOperation(
                id, "failed", UiText.text("手机操作结果暂时无法保存，请先查看手机操作面板，避免重复执行"), "");
          } catch (Exception ignored) {
          }
        } finally {
          controller.store.endStudioTurn();
        }
      });
      return PhoneController.extensionSuccess(new JSONObject().put("handled", true).put("operation", operation));
    } catch (Exception error) {
      if (acquired) controller.store.endStudioTurn();
      return PhoneController.extensionFailure(error);
    }
  }

  private String executePhoneCommand(PhoneCommand command, int id) throws Exception {
    PhoneActions phone = new PhoneActions(controller.activity);
    JSONObject inventory = new JSONObject(phone.apps());
    if (!inventory.optBoolean("ok")) {
      return phoneCommandLanguage("无法读取手机 App 列表，请在“更多 → 手机操作”刷新。 / Cannot read apps; refresh Phone actions.");
    }
    List<JSONObject> candidates = PhoneCommand.matches(
        command.app, inventory.getJSONObject("data").getJSONArray("apps"));
    if (candidates.isEmpty()) {
      return phoneCommandLanguage("没有找到“" + command.app + "”。请检查是否已安装，或使用完整 App 名称。 / App not found; check installation or use its full name.");
    }
    if (candidates.size() != 1) {
      StringBuilder names = new StringBuilder();
      for (int i = 0; i < Math.min(candidates.size(), 6); i++) {
        JSONObject app = candidates.get(i);
        names.append("\n- ").append(app.optString("name"))
            .append("（").append(app.optString("packageName")).append("）");
      }
      return phoneCommandLanguage("找到多个匹配的 App，尚未执行。请用完整名称或包名重新发送指令： / Multiple apps match; use a full name or package:")
          + "\n" + names;
    }
    JSONObject app = candidates.get(0);
    JSONObject before = new JSONObject(phone.status()).getJSONObject("data");
    if (before.optBoolean("busy")) {
      return phoneCommandLanguage("有手机操作正在进行，请在“更多 → 手机操作”查看或停止后再发送。 / A phone action is already running; check or stop it first.");
    }
    if (!command.action.equals("open") && !before.optBoolean("enabled")) {
      return phoneCommandLanguage("已找到“" + app.optString("name") + "”，但尚未开启手机操作权限。请到“更多 → 手机操作 → 开启权限”，完成后重新发送这句指令，无需手选 App。输入会替换目标框文字。 / Enable on-device access in More → Phone actions, then resend this command; no app selection is needed. Existing field text will be replaced.");
    }
    String token = "chat-" + id + "-" + java.util.UUID.randomUUID();
    JSONObject accepted = new JSONObject(phone.run(command.request(app.optString("packageName"), token).toString()));
    if (!accepted.optBoolean("ok")) {
      return phoneCommandLanguage("未启动手机操作：" + accepted.optString("error") + " / Phone action could not start.");
    }
    String progress = "手机操作：" + app.optString("name")
        + "。正在自动定位搜索入口或输入框，最多等待 20 秒；原文字会被替换。 / Phone action: "
        + app.optString("name") + ". Locating Search or a field, up to 20s; existing text is replaced.";
    controller.extensionUpdateOperation(id, "phone", phoneCommandLanguage(progress), "");
    long deadline = android.os.SystemClock.elapsedRealtime() + 24000;
    while (android.os.SystemClock.elapsedRealtime() < deadline) {
      JSONObject current = new JSONObject(phone.status()).getJSONObject("data");
      if (!token.equals(current.optString("requestId"))) {
        return phoneCommandLanguage("手机操作状态已变化，无法确认本次结果，请查看手机操作面板；不会自动重试。 / Action status changed; check Phone actions. No automatic retry.");
      }
      if (!current.optBoolean("busy")) {
        return (UiText.english() ? "Phone action · " : "手机操作 · ")
            + app.optString("name") + "\n" + phoneCommandLanguage(current.optString("detail"));
      }
      Thread.sleep(250);
    }
    return phoneCommandLanguage("暂时无法确认手机操作结果。请在“更多 → 手机操作”查看或停止，不会自动重试。 / Result not confirmed; check or stop Phone actions. No automatic retry.");
  }

  private static String phoneCommandLanguage(String value) {
    int separator = value.indexOf(" / ");
    return separator < 0 ? value : UiText.english() ? value.substring(separator + 3) : value.substring(0, separator);
  }
}
