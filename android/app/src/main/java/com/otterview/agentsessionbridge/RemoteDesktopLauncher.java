package com.otterview.agentsessionbridge;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Launches an external remote-desktop app (RustDesk, Moonlight, UU Remote, or VNC)
 * via Android Intent without bundling any video-streaming or accessibility code.
 */
final class RemoteDesktopLauncher {
  private static final String PKG_RUSTDESK = "com.carriez.flutter_hbb";
  private static final String PKG_MOONLIGHT = "com.limelight";
  private static final String PKG_UU = "com.netease.gameviewer";

  private RemoteDesktopLauncher() {}

  static JSONObject available(Context context) throws Exception {
    PackageManager pm = context.getPackageManager();
    JSONArray apps = new JSONArray();
    if (isInstalled(pm, PKG_RUSTDESK)) apps.put("rustdesk");
    if (isInstalled(pm, PKG_MOONLIGHT)) apps.put("moonlight");
    if (isInstalled(pm, PKG_UU)) apps.put("uu");
    return new JSONObject().put("apps", apps);
  }

  static JSONObject launch(Context context, JSONObject args) throws Exception {
    String preferred = args != null ? args.optString("app", "auto").trim().toLowerCase() : "auto";
    String host = args != null ? args.optString("host", "").trim() : "";
    String remoteId = args != null ? args.optString("remoteId", "").trim() : "";
    int vncPort = args != null ? args.optInt("vncPort", 5900) : 5900;

    String clipText = !remoteId.isEmpty() ? remoteId : host;
    boolean copied = false;
    if (!clipText.isEmpty()) {
      ClipboardManager cm = context.getSystemService(ClipboardManager.class);
      if (cm != null) {
        cm.setPrimaryClip(ClipData.newPlainText("agentBridge remote host", clipText));
        copied = true;
      }
    }

    if ("vnc".equals(preferred) && !host.isEmpty()) {
      Intent vnc = new Intent(Intent.ACTION_VIEW, Uri.parse("vnc://" + host + ":" + vncPort));
      vnc.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      if (vnc.resolveActivity(context.getPackageManager()) != null) {
        context.startActivity(vnc);
        return new JSONObject().put("ok", true).put("app", "vnc").put("copiedHost", copied);
      }
      return new JSONObject().put("ok", false).put("error", "未检测到支持 vnc:// 的客户端").put("copiedHost", copied);
    }

    PackageManager pm = context.getPackageManager();
    String targetPkg = resolvePackage(pm, preferred);
    if (targetPkg == null) {
      return new JSONObject()
          .put("ok", false)
          .put("error", "未安装 RustDesk、Moonlight 或 UU远程")
          .put("copiedHost", copied);
    }

    if (PKG_RUSTDESK.equals(targetPkg) && !remoteId.isEmpty()) {
      Intent deepLink = new Intent(Intent.ACTION_VIEW, Uri.parse("rustdesk://connection/new/" + Uri.encode(remoteId)));
      deepLink.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      if (deepLink.resolveActivity(pm) != null) {
        context.startActivity(deepLink);
        return new JSONObject().put("ok", true).put("app", "rustdesk").put("copiedHost", copied);
      }
    }

    Intent launch = pm.getLaunchIntentForPackage(targetPkg);
    if (launch == null) {
      return new JSONObject().put("ok", false).put("error", "无法启动目标远控应用").put("copiedHost", copied);
    }
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    context.startActivity(launch);
    return new JSONObject().put("ok", true).put("app", labelFor(targetPkg)).put("copiedHost", copied);
  }

  private static String resolvePackage(PackageManager pm, String preferred) {
    if ("rustdesk".equals(preferred) && isInstalled(pm, PKG_RUSTDESK)) return PKG_RUSTDESK;
    if ("moonlight".equals(preferred) && isInstalled(pm, PKG_MOONLIGHT)) return PKG_MOONLIGHT;
    if ("uu".equals(preferred) && isInstalled(pm, PKG_UU)) return PKG_UU;
    if (!"auto".equals(preferred)) return null;
    if (isInstalled(pm, PKG_RUSTDESK)) return PKG_RUSTDESK;
    if (isInstalled(pm, PKG_MOONLIGHT)) return PKG_MOONLIGHT;
    if (isInstalled(pm, PKG_UU)) return PKG_UU;
    return null;
  }

  private static String labelFor(String pkg) {
    if (PKG_RUSTDESK.equals(pkg)) return "rustdesk";
    if (PKG_MOONLIGHT.equals(pkg)) return "moonlight";
    if (PKG_UU.equals(pkg)) return "uu";
    return pkg;
  }

  private static boolean isInstalled(PackageManager pm, String pkg) {
    return pm.getLaunchIntentForPackage(pkg) != null;
  }
}
