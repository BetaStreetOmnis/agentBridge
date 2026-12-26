package com.otterview.agentsessionbridge;

import com.jcraft.jsch.Session;
import java.io.Closeable;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;

/**
 * Keeps a stable loopback endpoint on Android while forwarding traffic to a
 * remote mobile-connector or dsh web port over JSch SSH.
 */
final class LocalSshForwarder implements Closeable {
  private final int localPort;
  private Session activeSession;
  private int remotePort;

  private LocalSshForwarder(int localPort) {
    this.localPort = localPort;
  }

  static LocalSshForwarder bindEphemeral() throws IOException {
    try (ServerSocket probe = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
      return new LocalSshForwarder(probe.getLocalPort());
    }
  }

  int localPort() {
    return localPort;
  }

  int remotePort() {
    return remotePort;
  }

  String localAuthority() {
    return "127.0.0.1:" + localPort;
  }

  synchronized void attach(Session session, int targetRemotePort) throws Exception {
    detach();
    session.setPortForwardingL("127.0.0.1", localPort, "127.0.0.1", targetRemotePort);
    this.activeSession = session;
    this.remotePort = targetRemotePort;
  }

  synchronized void detach() {
    if (activeSession != null && localPort > 0) {
      try {
        activeSession.delPortForwardingL("127.0.0.1", localPort);
      } catch (Exception ignored) {
      }
    }
    activeSession = null;
    remotePort = 0;
  }

  @Override
  public void close() {
    detach();
  }
}
