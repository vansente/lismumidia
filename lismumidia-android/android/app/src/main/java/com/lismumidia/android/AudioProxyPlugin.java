package com.lismumidia.android;

import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 本地回环音频代理（仅监听 127.0.0.1）。
 * Android WebView 的 <audio> 无法自定义 Referer 请求头，而 B站音频 CDN 强制校验 Referer；
 * 本插件把上游直链注册为 http://127.0.0.1:<port>/stream/<id>，在原生层注入
 * Referer / User-Agent / Cookie 并透传客户端 Range，流式转发字节。
 * 日志只打印流 ID 与状态码，不打印 Cookie 值。
 */
@CapacitorPlugin(name = "AudioProxyPlugin")
public class AudioProxyPlugin extends Plugin {

    private static final String TAG = "AudioProxyPlugin";
    private static final String LOOPBACK_HOST = "127.0.0.1";
    private static final long ENTRY_TTL_MS = 2 * 60 * 60 * 1000L;
    private static final int BUFFER_SIZE = 8192;

    private static final String CORS_ORIGIN = "Access-Control-Allow-Origin: *\r\n";
    private static final String CORS_METHODS = "Access-Control-Allow-Methods: GET, OPTIONS\r\n";
    private static final String CORS_HEADERS = "Access-Control-Allow-Headers: Range\r\n";
    private static final String CORS_EXPOSE = "Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n";

    private static class StreamEntry {
        final String url;
        final Map<String, String> headers;
        final String cacheKey;
        final String cacheExt;
        final String cacheMime;
        final String cacheTitle;
        final String cacheArtist;
        final long expiresAt;

        StreamEntry(String url, Map<String, String> headers) {
            this(url, headers, null, null, null, null, null);
        }

        StreamEntry(String url, Map<String, String> headers, String cacheKey, String cacheExt,
                    String cacheMime, String cacheTitle, String cacheArtist) {
            this.url = url;
            this.headers = headers;
            this.cacheKey = cacheKey;
            this.cacheExt = cacheExt;
            this.cacheMime = cacheMime;
            this.cacheTitle = cacheTitle;
            this.cacheArtist = cacheArtist;
            this.expiresAt = System.currentTimeMillis() + ENTRY_TTL_MS;
        }

        boolean isExpired() {
            return System.currentTimeMillis() > expiresAt;
        }

        boolean isCacheable() {
            return cacheKey != null && !cacheKey.isEmpty();
        }
    }

    private final Object serverLock = new Object();
    private final ConcurrentHashMap<String, StreamEntry> registry = new ConcurrentHashMap<>();
    private final AtomicInteger nextId = new AtomicInteger(1);
    private ServerSocket serverSocket;
    private int port = 0;
    private ExecutorService workerPool;
    private ScheduledExecutorService cleanupScheduler;

    @Override
    public void load() {
        super.load();
        cleanupScheduler = Executors.newSingleThreadScheduledExecutor(runnable -> {
            Thread thread = new Thread(runnable, "audio-proxy-cleanup");
            thread.setDaemon(true);
            return thread;
        });
        cleanupScheduler.scheduleAtFixedRate(this::cleanupExpired, 10, 10, TimeUnit.MINUTES);
    }

    @Override
    protected void handleOnDestroy() {
        stopServer();
        if (cleanupScheduler != null) {
            cleanupScheduler.shutdownNow();
            cleanupScheduler = null;
        }
        super.handleOnDestroy();
    }

    /** 启动（或复用）127.0.0.1 随机端口的本地 HTTP 服务 */
    @PluginMethod
    public void start(PluginCall call) {
        try {
            int activePort = ensureServer();
            JSObject result = new JSObject();
            result.put("port", activePort);
            call.resolve(result);
        } catch (Exception error) {
            Log.w(TAG, "本地音频代理启动失败: " + error.getMessage());
            call.reject("本地音频代理启动失败");
        }
    }

    /** 注册上游直链及请求头，返回本地代理 URL */
    @PluginMethod
    public void register(PluginCall call) {
        String url = call.getString("url", "");
        JSObject headersObject = call.getObject("headers");
        if (!url.startsWith("https://") && !url.startsWith("http://")) {
            call.reject("无效的音频直链");
            return;
        }
        try {
            int activePort = ensureServer();
            cleanupExpired();
            Map<String, String> headers = new HashMap<>();
            if (headersObject != null) {
                Iterator<String> keys = headersObject.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    String value = headersObject.optString(key, null);
                    if (key != null && value != null) {
                        headers.put(key, value);
                    }
                }
            }
            String id = "s" + nextId.getAndIncrement();
            String cacheKey = call.getString("cacheKey", "");
            String cacheExt = call.getString("cacheExt", "");
            String cacheMime = call.getString("cacheMime", "");
            String cacheTitle = call.getString("cacheTitle", "");
            String cacheArtist = call.getString("cacheArtist", "");
            registry.put(id, new StreamEntry(url, Collections.unmodifiableMap(headers),
                    cacheKey, cacheExt, cacheMime, cacheTitle, cacheArtist));
            JSObject result = new JSObject();
            result.put("url", "http://" + LOOPBACK_HOST + ":" + activePort + "/stream/" + id);
            call.resolve(result);
        } catch (Exception error) {
            Log.w(TAG, "注册音频流失败: " + error.getMessage());
            call.reject("注册音频流失败");
        }
    }

    private int ensureServer() throws IOException {
        synchronized (serverLock) {
            if (serverSocket != null && !serverSocket.isClosed() && port > 0) {
                return port;
            }
            workerPool = Executors.newCachedThreadPool(runnable -> {
                Thread thread = new Thread(runnable, "audio-proxy-worker");
                thread.setDaemon(true);
                return thread;
            });
            serverSocket = new ServerSocket();
            // 仅绑定回环地址，绝不暴露到局域网
            serverSocket.bind(new InetSocketAddress(LOOPBACK_HOST, 0), 64);
            port = serverSocket.getLocalPort();
            Log.i(TAG, "本地音频代理已启动: " + LOOPBACK_HOST + ":" + port);
            final ExecutorService pool = workerPool;
            pool.execute(() -> {
                while (!serverSocket.isClosed()) {
                    try {
                        Socket client = serverSocket.accept();
                        pool.execute(() -> handleClient(client));
                    } catch (IOException error) {
                        if (!serverSocket.isClosed()) {
                            Log.w(TAG, "接受连接失败: " + error.getMessage());
                        }
                        break;
                    }
                }
            });
            return port;
        }
    }

    private void stopServer() {
        synchronized (serverLock) {
            if (serverSocket != null) {
                try {
                    serverSocket.close();
                } catch (IOException ignored) {
                    // 关闭时忽略
                }
                serverSocket = null;
            }
            port = 0;
            if (workerPool != null) {
                workerPool.shutdownNow();
                workerPool = null;
            }
        }
    }

    private void cleanupExpired() {
        for (Map.Entry<String, StreamEntry> entry : registry.entrySet()) {
            if (entry.getValue().isExpired()) {
                registry.remove(entry.getKey());
            }
        }
    }

    private void handleClient(Socket client) {
        try (Socket socket = client) {
            socket.setSoTimeout(30000);
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(socket.getInputStream(), StandardCharsets.US_ASCII));
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.trim().isEmpty()) {
                return;
            }
            String[] parts = requestLine.trim().split(" ");
            String method = parts.length > 0 ? parts[0].toUpperCase(Locale.ROOT) : "";
            String target = parts.length > 1 ? parts[1] : "";
            Map<String, String> requestHeaders = new HashMap<>();
            String line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
                int colon = line.indexOf(':');
                if (colon > 0) {
                    requestHeaders.put(line.substring(0, colon).trim().toLowerCase(Locale.ROOT),
                            line.substring(colon + 1).trim());
                }
            }

            if ("OPTIONS".equals(method)) {
                writeResponseHead(socket.getOutputStream(), 204, "No Content", null, null, 0);
                return;
            }
            if (!"GET".equals(method)) {
                writeResponseHead(socket.getOutputStream(), 405, "Method Not Allowed", null, null, 0);
                return;
            }
            if (!target.startsWith("/stream/")) {
                writeResponseHead(socket.getOutputStream(), 404, "Not Found", null, null, 0);
                return;
            }
            String id = target.substring("/stream/".length()).split("[/?#]", 2)[0];
            StreamEntry entry = registry.get(id);
            if (entry == null || entry.isExpired()) {
                registry.remove(id);
                writeResponseHead(socket.getOutputStream(), 404, "Not Found", null, null, 0);
                return;
            }
            proxyStream(socket, entry, requestHeaders.get("range"), id);
        } catch (Exception error) {
            Log.w(TAG, "处理音频代理请求异常: " + error.getMessage());
            try {
                writeResponseHead(client.getOutputStream(), 502, "Bad Gateway", null, null, 0);
            } catch (Exception ignored) {
                // 客户端已断开，忽略
            }
        }
    }

    private void proxyStream(Socket socket, StreamEntry entry, String range, String id) throws IOException {
        HttpURLConnection upstream = (HttpURLConnection) new URL(entry.url).openConnection();
        try {
            upstream.setRequestMethod("GET");
            upstream.setInstanceFollowRedirects(true);
            upstream.setConnectTimeout(12000);
            upstream.setReadTimeout(30000);
            upstream.setRequestProperty("Accept", "*/*");
            for (Map.Entry<String, String> header : entry.headers.entrySet()) {
                String key = sanitize(header.getKey());
                String value = sanitize(header.getValue());
                if (!key.isEmpty() && !value.isEmpty()) {
                    upstream.setRequestProperty(key, value);
                }
            }
            if (range != null && !range.isEmpty()) {
                upstream.setRequestProperty("Range", sanitize(range));
            }
            int status = upstream.getResponseCode();
            if (status != HttpURLConnection.HTTP_OK && status != HttpURLConnection.HTTP_PARTIAL) {
                Log.w(TAG, "上游音频返回异常状态: id=" + id + " status=" + status);
                writeResponseHead(socket.getOutputStream(), status, upstream.getResponseMessage(),
                        null, null, 0);
                return;
            }
            String contentType = upstream.getHeaderField("Content-Type");
            String contentRange = upstream.getHeaderField("Content-Range");
            long contentLength = upstream.getContentLengthLong();
            writeResponseHead(socket.getOutputStream(), status, upstream.getResponseMessage(),
                    contentType, contentRange, contentLength);

            // mushc 旁路缓存：仅缓存完整（200、无 Range）的流；分片请求（拖动进度）不写缓存
            boolean cacheable = entry.isCacheable()
                    && status == HttpURLConnection.HTTP_OK
                    && (range == null || range.isEmpty());
            OutputStream tempOutput = null;
            java.io.File tempFile = null;
            if (cacheable) {
                tempFile = java.io.File.createTempFile("mushc-", ".part",
                        getContext().getCacheDir());
                tempOutput = new FileOutputStream(tempFile);
            }
            try (InputStream input = upstream.getInputStream();
                 OutputStream output = socket.getOutputStream()) {
                byte[] buffer = new byte[BUFFER_SIZE];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    output.write(buffer, 0, read);
                    if (tempOutput != null) {
                        tempOutput.write(buffer, 0, read);
                    }
                }
                output.flush();
                if (tempOutput != null) {
                    tempOutput.flush();
                    tempOutput.close();
                    tempOutput = null;
                    cacheWrite(tempFile, entry, id);
                    tempFile = null;
                }
            } catch (IOException error) {
                if (tempOutput != null) {
                    try {
                        tempOutput.close();
                    } catch (IOException ignored) {
                        // 忽略
                    }
                }
                if (tempFile != null) {
                    tempFile.delete();
                }
                throw error;
            }
        } finally {
            upstream.disconnect();
        }
    }

    /** 代理完整流写毕后把临时文件提交进 mushc 容器；失败只记日志，不影响播放 */
    private void cacheWrite(java.io.File tempFile, StreamEntry entry, String id) {
        try {
            com.lismumidia.android.MushcCachePlugin.commit(getContext(), entry.cacheKey,
                    tempFile.getAbsolutePath(), entry.cacheExt, entry.cacheMime,
                    entry.cacheTitle, entry.cacheArtist);
            Log.i(TAG, "mushc 缓存写入完成: id=" + id);
        } catch (Exception error) {
            Log.w(TAG, "mushc 缓存写入失败: id=" + id + " 原因=" + error.getMessage());
            if (tempFile != null) {
                tempFile.delete();
            }
        }
    }

    private void writeResponseHead(OutputStream output, int status, String reason,
                                   String contentType, String contentRange,
                                   long contentLength) throws IOException {
        String safeReason = sanitize(reason == null ? "" : reason);
        StringBuilder head = new StringBuilder();
        head.append("HTTP/1.1 ").append(status).append(' ').append(safeReason).append("\r\n");
        head.append(contentType == null || contentType.isEmpty()
                ? "Content-Type: application/octet-stream\r\n"
                : "Content-Type: " + sanitize(contentType) + "\r\n");
        if (contentRange != null && !contentRange.isEmpty()) {
            head.append("Content-Range: ").append(sanitize(contentRange)).append("\r\n");
        }
        // 代理始终透传 Range，固定声明支持字节范围请求以便 WebView 拖动进度
        head.append("Accept-Ranges: bytes\r\n");
        if (status != 204 && status != 304 && contentLength >= 0) {
            head.append("Content-Length: ").append(contentLength).append("\r\n");
        }
        head.append("Cache-Control: no-store\r\n");
        head.append(CORS_ORIGIN).append(CORS_METHODS).append(CORS_HEADERS).append(CORS_EXPOSE);
        head.append("Connection: close\r\n\r\n");
        output.write(head.toString().getBytes(StandardCharsets.US_ASCII));
        output.flush();
    }

    private static String sanitize(String value) {
        if (value == null) {
            return "";
        }
        return value.replace('\r', ' ').replace('\n', ' ').trim();
    }
}
