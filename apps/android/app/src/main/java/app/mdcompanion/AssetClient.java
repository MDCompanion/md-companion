package app.mdcompanion;

import android.content.Context;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Answers every request of a WebView from assets/www under https://appassets.androidplatform.net/.
 * Nothing is fetched from the network. Every WebView of the app (the game's and the panels' on a
 * second screen) uses this one client, so they are one origin in one process: they share the
 * page's storage (IndexedDB, localStorage) and the panel channel (BroadcastChannel).
 */
final class AssetClient extends WebViewClient {
    static final String ORIGIN = AssetPolicy.ORIGIN;
    static final String HOME = ORIGIN + "/";

    /** The saves folder's list and files (packages/standalone/savesfolder.ts, LIST_PATH and FILE_PATH). */
    static final String SAVES_LIST_PATH = "/__saves/list";
    static final String SAVES_FILE_PATH = "/__saves/file";
    /** The ROM folder's list and files (packages/standalone/androidroms.ts, ROMS_LIST_PATH and ROMS_FILE_PATH). */
    static final String ROMS_LIST_PATH = "/__roms/list";
    static final String ROMS_FILE_PATH = "/__roms/file";

    private final AssetManager assets;
    private final SavesFolder saves;
    private final RomFolder roms;
    private final Map<String, String> mime = new HashMap<>();

    AssetClient(Context context) {
        assets = context.getApplicationContext().getAssets();
        saves = SavesFolder.get(context);
        roms = RomFolder.get(context);
        mime.put("html", "text/html");
        mime.put("js", "text/javascript");
        mime.put("mjs", "text/javascript");
        mime.put("json", "application/json");
        mime.put("css", "text/css");
        mime.put("png", "image/png");
        mime.put("svg", "image/svg+xml");
    }

    /** A WebView set up the way every page of the app needs: scripts and storage on, files off, black. */
    static WebView makeView(Context context) {
        WebView web = new WebView(context);
        web.setBackgroundColor(Color.BLACK);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setBlockNetworkLoads(true);
        web.setWebViewClient(new AssetClient(context));
        return web;
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return !request.isForMainFrame() || !AssetPolicy.accepts(request.getUrl().toString(), true);
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (!"GET".equals(request.getMethod()) || !AssetPolicy.accepts(uri.toString(), request.isForMainFrame())) {
            return notFound();
        }
        String path = uri.getPath();
        if (LaunchRom.META_PATH.equals(path)) {
            long id = LaunchRom.parseId(uri.getQueryParameter("id"));
            byte[] json = LaunchRom.metaJson(LaunchRom.get(id)).getBytes(StandardCharsets.UTF_8);
            return launchResponse("application/json", "UTF-8", json);
        }
        if (LaunchRom.ROM_PATH.equals(path)) {
            long id = LaunchRom.parseId(uri.getQueryParameter("id"));
            LaunchRom.Entry entry = LaunchRom.get(id);
            if (entry == null || entry.bytes == null) {
                return notFound();
            }
            return launchResponse("application/octet-stream", null, entry.bytes);
        }
        if (SAVES_LIST_PATH.equals(path)) {
            String json = saves.listJson();
            return json == null ? notFound() : launchResponse("application/json", "UTF-8", json.getBytes(StandardCharsets.UTF_8));
        }
        if (SAVES_FILE_PATH.equals(path)) {
            byte[] bytes = saves.read(uri.getQueryParameter("key"));
            return bytes == null ? notFound() : launchResponse("application/octet-stream", null, bytes);
        }
        if (ROMS_LIST_PATH.equals(path)) {
            String json = roms.listJson();
            return json == null ? notFound() : launchResponse("application/json", "UTF-8", json.getBytes(StandardCharsets.UTF_8));
        }
        if (ROMS_FILE_PATH.equals(path)) {
            byte[] bytes = roms.read(uri.getQueryParameter("path"));
            return bytes == null ? notFound() : launchResponse("application/octet-stream", null, bytes);
        }
        String name = "/".equals(path) ? "index.html" : path.substring(1);
        InputStream in;
        try {
            in = assets.open("www/" + name);
        } catch (IOException e) {
            return notFound();
        }
        String ext = "";
        int dot = name.lastIndexOf('.');
        if (dot >= 0) {
            ext = name.substring(dot + 1).toLowerCase(Locale.ROOT);
        }
        String type = mime.containsKey(ext) ? mime.get(ext) : "application/octet-stream";
        boolean text = type.startsWith("text/") || type.equals("application/json");
        WebResourceResponse r = new WebResourceResponse(type, text ? "UTF-8" : null, in);
        r.setStatusCodeAndReasonPhrase(200, "OK");
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-cache");
        headers.put("Content-Security-Policy", AssetPolicy.CSP);
        headers.put("X-Content-Type-Options", "nosniff");
        r.setResponseHeaders(headers);
        return r;
    }

    private static WebResourceResponse launchResponse(String type, String encoding, byte[] body) {
        WebResourceResponse r = new WebResourceResponse(type, encoding, new ByteArrayInputStream(body));
        r.setStatusCodeAndReasonPhrase(200, "OK");
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Cross-Origin-Resource-Policy", "same-origin");
        r.setResponseHeaders(headers);
        return r;
    }

    private static WebResourceResponse notFound() {
        WebResourceResponse r = new WebResourceResponse("text/plain", "UTF-8",
            new ByteArrayInputStream(new byte[0]));
        r.setStatusCodeAndReasonPhrase(404, "Not Found");
        return r;
    }
}
