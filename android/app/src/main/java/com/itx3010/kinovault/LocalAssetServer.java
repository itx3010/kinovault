package com.itx3010.kinovault;

import android.content.res.AssetManager;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class LocalAssetServer {
    private static final int PREFERRED_PORT = 18421;
    private static final String ASSET_ROOT = "public";

    private final AssetManager assets;
    private ServerSocket serverSocket;
    private ExecutorService executor;
    private volatile boolean running;

    public LocalAssetServer(AssetManager assets) {
        this.assets = assets;
    }

    public String start() throws IOException {
        if (running && serverSocket != null) {
            return getBaseUrl();
        }
        InetAddress loopback = InetAddress.getByName("127.0.0.1");
        try {
            serverSocket = new ServerSocket(PREFERRED_PORT, 32, loopback);
        } catch (IOException ignored) {
            serverSocket = new ServerSocket(0, 32, loopback);
        }
        running = true;
        executor = Executors.newCachedThreadPool();
        executor.execute(this::acceptLoop);
        return getBaseUrl();
    }

    public String getBaseUrl() {
        return "http://127.0.0.1:" + serverSocket.getLocalPort() + "/";
    }

    public void stop() {
        running = false;
        if (serverSocket != null) {
            try {
                serverSocket.close();
            } catch (IOException ignored) {
            }
            serverSocket = null;
        }
        if (executor != null) {
            executor.shutdownNow();
            executor = null;
        }
    }

    private void acceptLoop() {
        while (running && serverSocket != null) {
            try {
                Socket client = serverSocket.accept();
                if (executor != null && !executor.isShutdown()) {
                    executor.execute(() -> handleClient(client));
                } else {
                    client.close();
                }
            } catch (IOException ignored) {
                if (!running) break;
            }
        }
    }

    private void handleClient(Socket client) {
        try (Socket socket = client;
             BufferedReader reader = new BufferedReader(
                 new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8)
             );
             OutputStream out = socket.getOutputStream()) {

            socket.setSoTimeout(5000);
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) return;

            String line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
            }

            String[] parts = requestLine.split(" ");
            if (parts.length < 2) {
                writeResponse(out, "400 Bad Request", "text/plain", new byte[0], false);
                return;
            }

            String method = parts[0].toUpperCase(Locale.ROOT);
            boolean headOnly = "HEAD".equals(method);
            if (!"GET".equals(method) && !headOnly) {
                writeResponse(out, "405 Method Not Allowed", "text/plain", new byte[0], headOnly);
                return;
            }

            String rawTarget = parts[1];
            int queryIdx = rawTarget.indexOf('?');
            if (queryIdx >= 0) {
                rawTarget = rawTarget.substring(0, queryIdx);
            }
            String decodedPath = URLDecoder.decode(rawTarget, "UTF-8");
            if (decodedPath.contains("..")) {
                writeResponse(out, "403 Forbidden", "text/plain", new byte[0], headOnly);
                return;
            }

            String relPath = decodedPath.startsWith("/") ? decodedPath.substring(1) : decodedPath;
            if (relPath.isEmpty()) {
                relPath = "index.html";
            }

            byte[] body = readAsset(ASSET_ROOT + "/" + relPath);
            String contentType = mimeTypeFor(relPath);

            if (body == null) {
                if (!relPath.contains(".")) {
                    body = readAsset(ASSET_ROOT + "/index.html");
                    contentType = "text/html; charset=utf-8";
                }
            }

            if (body == null) {
                writeResponse(out, "404 Not Found", "text/plain; charset=utf-8", "Not found".getBytes(StandardCharsets.UTF_8), headOnly);
                return;
            }

            writeResponse(out, "200 OK", contentType, body, headOnly);
        } catch (IOException ignored) {
        }
    }

    private byte[] readAsset(String assetPath) {
        try (InputStream in = assets.open(assetPath);
             ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[8192];
            int read;
            while ((read = in.read(chunk)) != -1) {
                buffer.write(chunk, 0, read);
            }
            return buffer.toByteArray();
        } catch (IOException e) {
            return null;
        }
    }

    private static void writeResponse(
        OutputStream out,
        String status,
        String contentType,
        byte[] body,
        boolean headOnly
    ) throws IOException {
        String headers = "HTTP/1.1 " + status + "\r\n"
            + "Content-Type: " + contentType + "\r\n"
            + "Content-Length: " + body.length + "\r\n"
            + "Cache-Control: no-cache\r\n"
            + "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        if (!headOnly && body.length > 0) {
            out.write(body);
        }
        out.flush();
    }

    private static String mimeTypeFor(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html; charset=utf-8";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript; charset=utf-8";
        if (lower.endsWith(".css")) return "text/css; charset=utf-8";
        if (lower.endsWith(".json")) return "application/json; charset=utf-8";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".vtt")) return "text/vtt; charset=utf-8";
        if (lower.endsWith(".srt")) return "text/plain; charset=utf-8";
        if (lower.endsWith(".m3u") || lower.endsWith(".m3u8")) return "application/vnd.apple.mpegurl; charset=utf-8";
        return "application/octet-stream";
    }
}
