package app.mdcompanion;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.ActivityOptions;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.hardware.display.DisplayManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.view.Display;
import android.hardware.input.InputManager;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.Toast;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

/**
 * One full-screen WebView showing the player's page, served from assets/www under
 * https://appassets.androidplatform.net/ (AssetClient). Nothing is fetched from the network.
 * On a device with two screens, and with Menu > Display > Second screen on Auto, the companion
 * panels go on the other screen (SecondScreen).
 */
public class MainActivity extends Activity {
    private static final String HOME = AssetClient.HOME;
    private static final int REQUEST_FILES = 1;
    /** The system's save dialog for the test report (packages/player/report.ts). */
    private static final int REQUEST_REPORT = 2;
    /** Android's folder picker for the saves folder (SavesFolder). */
    private static final int REQUEST_SAVES_FOLDER = 3;
    /** Android's folder picker for the ROM folder (RomFolder). */
    private static final int REQUEST_ROM_FOLDER = 4;
    /** The name the page finds the app's bridge under (packages/standalone/android.ts, BRIDGE). */
    static final String BRIDGE = "megadriveApp";
    /** Set on the one start again on the larger screen, so it never happens twice. */
    private static final String EXTRA_MOVED = "app.mdcompanion.MOVED_TO_LARGER_SCREEN";
    /** Token of a ROM already staged in LaunchRom before moveToLargerScreen() restarted this Activity. */
    private static final String EXTRA_LAUNCH_ID = "app.mdcompanion.LAUNCH_ID";

    private static final String ESCAPE_SCRIPT =
        "(function(){var o={key:'Escape',code:'Escape',keyCode:27,which:27,bubbles:true,cancelable:true};"
        + "window.dispatchEvent(new KeyboardEvent('keydown',o));"
        + "window.dispatchEvent(new KeyboardEvent('keyup',o));})();";

    private WebView webView;
    private final InputManager.InputDeviceListener controllers = new InputManager.InputDeviceListener() {
        public void onInputDeviceAdded(int id) { refreshControllers(); }
        public void onInputDeviceChanged(int id) { refreshControllers(); }
        public void onInputDeviceRemoved(int id) { refreshControllers(); }
    };

    private void refreshControllers() {
        if (webView != null) {
            webView.evaluateJavascript("window.dispatchEvent(new Event('controllerchange'))", null);
        }
    }

    private ValueCallback<Uri[]> pendingChooser;
    private OnBackInvokedCallback backCallback;
    private SecondScreen secondScreen;
    // The picker can outlive the Activity. Keep only a digest in the small instance-state Bundle.
    private byte[] pendingDigest;
    private boolean restoredPicker;
    private File stagedExport() {
        return new File(getCacheDir(), "pending-export");
    }
    /** The page's function told how that dialog ended (megadriveReportSaved or megadriveBackupSaved). */
    private String pendingCallback = "megadriveReportSaved";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null) {
            pendingDigest = savedInstanceState.getByteArray("exportDigest");
            restoredPicker = pendingDigest != null;
        }
        // Read any frontend VIEW intent before moveToLargerScreen() calls finishAndRemoveTask(),
        // because temporary content:// read grants expire when this Activity finishes.
        long launchId = savedInstanceState == null ? stageLaunchIntent(getIntent()) : -1;
        if (savedInstanceState == null && moveToLargerScreen(launchId)) {
            return;
        }
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WindowManager.LayoutParams lp = window.getAttributes();
        lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        window.setAttributes(lp);
        window.setBackgroundDrawable(new ColorDrawable(Color.BLACK));
        RefreshRate.track(this, window);

        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (debuggable) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        webView = AssetClient.makeView(this);
        webView.setWebChromeClient(new FileChromeClient());
        secondScreen = new SecondScreen(this);
        webView.addJavascriptInterface(new Bridge(this, secondScreen), BRIDGE);
        setContentView(webView);

        if (Build.VERSION.SDK_INT >= 33) {
            backCallback = new OnBackInvokedCallback() {
                @Override
                public void onBackInvoked() {
                    handleBack();
                }
            };
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
        }

        if (launchId > 0) {
            webView.loadUrl(LaunchRom.launchUrl(HOME, launchId));
        } else if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(HOME);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        long launchId = stageLaunchIntent(intent);
        if (launchId > 0 && webView != null) {
            webView.loadUrl(LaunchRom.launchUrl(HOME, launchId));
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
        if (pendingDigest != null) outState.putByteArray("exportDigest", pendingDigest);
    }

    /** True when the main WebView is showing a panel-only URL (`/?panel=1` or `/?panels=1`). */
    static boolean isPanelUrl(String url) {
        if (url == null) {
            return false;
        }
        int q = url.indexOf('?');
        if (q < 0) {
            return false;
        }
        String query = url.substring(q + 1);
        int hash = query.indexOf('#');
        if (hash >= 0) {
            query = query.substring(0, hash);
        }
        for (String part : query.split("&")) {
            if ("panel=1".equals(part) || "panels=1".equals(part)) {
                return true;
            }
        }
        return false;
    }

    /** Returns the main WebView from a panel-only page back to the game (or home if there is no history). */
    void returnToGame() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView == null || !isPanelUrl(webView.getUrl())) {
                    return;
                }
                if (webView.canGoBack()) {
                    webView.goBack();
                } else {
                    webView.loadUrl(HOME);
                }
            }
        });
    }

    private void handleBack() {
        if (webView != null && isPanelUrl(webView.getUrl())) {
            returnToGame();
        } else {
            sendEscape();
        }
    }

    private void sendEscape() {
        webView.evaluateJavascript(ESCAPE_SCRIPT, null);
    }

    /** Back (a swipe, or a Back key that is not a controller's) returns from a panel-only view, else opens the menu; it never closes the app. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBack();
    }

    /**
     * A controller's B button is the console's C. When nothing takes it, Android turns it into
     * Back (a "fallback" key), and some handhelds send Back from the controller themselves: either
     * would open the menu on every C. So a Back that comes from a controller, or is a fallback, is
     * dropped here; the page reads the controller through the Gamepad API, and its menu is always
     * on Select with Start.
     */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            boolean fromPad = (event.getSource() & (InputDevice.SOURCE_GAMEPAD | InputDevice.SOURCE_JOYSTICK)) != 0;
            boolean fallback = (event.getFlags() & KeyEvent.FLAG_FALLBACK) != 0;
            if (fromPad || fallback) {
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private void hideSystemBars() {
        WindowInsetsController c = getWindow().getInsetsController();
        if (c != null) {
            c.hide(WindowInsets.Type.systemBars());
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        }
    }

    @Override
    protected void onStart() {
        super.onStart();
        secondScreen.start();
    }

    @Override
    protected void onStop() {
        secondScreen.stop();
        super.onStop();
    }

    @Override
    protected void onResume() {
        super.onResume();
        hideSystemBars();
        webView.onResume();
        getSystemService(InputManager.class).registerInputDeviceListener(controllers, null);
        refreshControllers();
    }

    @Override
    protected void onPause() {
        getSystemService(InputManager.class).unregisterInputDeviceListener(controllers);
        webView.onPause();
        super.onPause();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemBars();
        }
        // A move to another screen keeps this window: its 60 Hz mode is that screen's own (RefreshRate).
        RefreshRate.track(this, getWindow());
        secondScreen.gameMayHaveMoved();
    }

    /** A move to another display (screen swap, launcher drag) arrives here (configChanges): the panels choose again. */
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        RefreshRate.track(this, getWindow());
        secondScreen.gameMayHaveMoved();
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
        }
        if (pendingChooser != null) {
            pendingChooser.onReceiveValue(null);
            pendingChooser = null;
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    /**
     * Reads a frontend VIEW intent's content:// URI into LaunchRom and returns its token (> 0),
     * or returns -1 when the intent is a normal app launch (not VIEW and no staged token).
     */
    private long stageLaunchIntent(Intent intent) {
        if (intent == null) {
            return -1;
        }
        long existing = intent.getLongExtra(EXTRA_LAUNCH_ID, -1);
        if (existing > 0) {
            return existing;
        }
        if (!Intent.ACTION_VIEW.equals(intent.getAction())) {
            return -1;
        }
        Uri uri = intent.getData();
        if (uri == null && intent.getClipData() != null && intent.getClipData().getItemCount() > 0) {
            uri = intent.getClipData().getItemAt(0).getUri();
        }
        if (uri == null) {
            return LaunchRom.stageError("", "No game file was given.").id;
        }
        String name = queryDisplayName(uri);
        if (!"content".equalsIgnoreCase(uri.getScheme())) {
            return LaunchRom.stageError(name, "Only content:// game files can be opened directly.").id;
        }
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) {
                return LaunchRom.stageError(name, "Could not read that game file.").id;
            }
            return LaunchRom.stage(name, in).id;
        } catch (SecurityException e) {
            return LaunchRom.stageError(name, "Permission to read that game file was denied.").id;
        } catch (Exception e) {
            return LaunchRom.stageError(name, "Could not read that game file.").id;
        }
    }

    private String queryDisplayName(Uri uri) {
        try (Cursor c = getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int col = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (col >= 0) {
                    String s = c.getString(col);
                    if (s != null && !s.trim().isEmpty()) {
                        return s.trim();
                    }
                }
            }
        } catch (Exception ignored) {
        }
        String seg = uri.getLastPathSegment();
        return LaunchRom.fallbackName(seg != null ? seg : uri.getPath());
    }

    /**
     * Opened on the smaller of two screens: start again on the larger one and finish, before the game
     * or the panels start. True when it did.
     */
    private boolean moveToLargerScreen(long launchId) {
        Display here = getDisplay();
        if (here == null || getIntent().getBooleanExtra(EXTRA_MOVED, false)) {
            return false;
        }
        DisplayRule.Screen to = DisplayRule.largerForGame(
            SecondScreen.screens(getSystemService(DisplayManager.class)), here.getDisplayId());
        if (to == null) {
            return false;
        }
        Intent again = launchId > 0
            ? new Intent(this, MainActivity.class)
                .putExtra(EXTRA_MOVED, true)
                .putExtra(EXTRA_LAUNCH_ID, launchId)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            : new Intent(getIntent()).putExtra(EXTRA_MOVED, true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (!getSystemService(ActivityManager.class).isActivityStartAllowedOnDisplay(this, to.id, again)) {
            return false;
        }
        // Close this task first: the activity is singleTask, so starting it while its task lives would
        // only bring that task back on this screen. Removing the task makes the start below a new one.
        finishAndRemoveTask();
        startActivity(again, ActivityOptions.makeBasic().setLaunchDisplayId(to.id).toBundle());
        return true;
    }

    /**
     * Opens the system's save dialog for a test report or a saves file (no storage permission: the
     * player picks the place, Downloads or a folder, and Android remembers the last). Main thread only.
     */
    void saveReport(String name, String type, String text, String callback) {
        if (pendingDigest != null) {
            Toast.makeText(this, "Finish the open save dialog first.", Toast.LENGTH_LONG).show();
            return;
        }
        pendingCallback = callback;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(type);
        intent.putExtra(Intent.EXTRA_TITLE, name);
        try {
            byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
            Files.write(stagedExport().toPath(), bytes);
            pendingDigest = MessageDigest.getInstance("SHA-256").digest(bytes);
            startActivityForResult(intent, REQUEST_REPORT);
        } catch (Exception e) {
            reportSaved("fail");
        }
    }

    /** Tells the page how saving ended: "ok", "cancel" or "fail" (player.ts megadriveReportSaved, boot.ts megadriveBackupSaved). */
    private void reportSaved(String result) {
        pendingDigest = null;
        if (restoredPicker) {
            restoredPicker = false;
            String message = "ok".equals(result) ? "File saved." : "cancel".equals(result) ? "Save cancelled." : "Export failed. Please try again.";
            Toast.makeText(this, message, Toast.LENGTH_LONG).show();
            return;
        }
        String fn = "window." + pendingCallback;
        webView.evaluateJavascript(fn + "&&" + fn + "('" + result + "')", null);
    }

    private void writeReport(Uri uri) {
        try {
            byte[] bytes = Files.readAllBytes(stagedExport().toPath());
            if (pendingDigest == null || !MessageDigest.isEqual(pendingDigest, MessageDigest.getInstance("SHA-256").digest(bytes)))
                throw new IOException("Incomplete export");
            try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new IOException("Could not open destination");
                out.write(bytes);
            }
        } catch (Exception e) {
            reportSaved("fail");
            return;
        }
        reportSaved("ok");
    }

    /** Opens Android's folder picker for the saves folder (no storage permission). Main thread only. */
    void pickSavesFolder() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        try {
            startActivityForResult(intent, REQUEST_SAVES_FOLDER);
        } catch (RuntimeException e) {
            savesFolderPicked("fail");
        }
    }

    /** Tells the page how picking the saves folder ended: "ok", "cancel" or "fail" (infopages.ts megadriveSavesFolder). */
    private void savesFolderPicked(String result) {
        webView.evaluateJavascript("window.megadriveSavesFolder&&window.megadriveSavesFolder('" + result + "')", null);
    }

    /** Opens Android's folder picker for the ROM folder (read only, no storage permission). Main thread only. */
    void pickRomFolder() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        try {
            startActivityForResult(intent, REQUEST_ROM_FOLDER);
        } catch (RuntimeException e) {
            romFolderPicked("fail");
        }
    }

    /** Tells the page how picking the ROM folder ended: "ok", "cancel" or "fail" (androidroms.ts megadriveRomFolder). */
    private void romFolderPicked(String result) {
        webView.evaluateJavascript("window.megadriveRomFolder&&window.megadriveRomFolder('" + result + "')", null);
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQUEST_ROM_FOLDER) {
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                romFolderPicked("cancel");
            } else {
                romFolderPicked(RomFolder.get(this).use(data.getData()) ? "ok" : "fail");
            }
            return;
        }
        if (requestCode == REQUEST_SAVES_FOLDER) {
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                savesFolderPicked("cancel");
            } else {
                savesFolderPicked(SavesFolder.get(this).use(data.getData()) ? "ok" : "fail");
            }
            return;
        }
        if (requestCode == REQUEST_REPORT) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                writeReport(data.getData());
            } else {
                reportSaved("cancel");
            }
            return;
        }
        if (requestCode != REQUEST_FILES) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        ValueCallback<Uri[]> callback = pendingChooser;
        pendingChooser = null;
        if (callback == null) {
            return;
        }
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null && clip.getItemCount() > 0) {
                result = new Uri[clip.getItemCount()];
                for (int i = 0; i < result.length; i++) {
                    result[i] = clip.getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                result = new Uri[] { data.getData() };
            }
        }
        callback.onReceiveValue(result);
    }

    private final class FileChromeClient extends WebChromeClient {
        @Override
        @SuppressWarnings("deprecation")
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (pendingChooser != null) {
                pendingChooser.onReceiveValue(null);
            }
            pendingChooser = callback;
            Intent intent;
            try {
                intent = params.createIntent();
            } catch (RuntimeException e) {
                intent = null;
            }
            if (intent == null) {
                intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
            }
            // Every type of file is offered: ROMs have no MIME type of their own (Android calls a
            // .gen or .bin application/octet-stream and a .md text/markdown), and a ROM packed in a
            // .zip (application/zip, application/x-zip-compressed) or a .7z
            // (application/x-7z-compressed) is opened by the page itself (packages/archive). A
            // narrower list would hide some of them, so none is given.
            intent.setType("*/*");
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            }
            try {
                startActivityForResult(intent, REQUEST_FILES);
            } catch (RuntimeException e) {
                pendingChooser = null;
                callback.onReceiveValue(null);
                return false;
            }
            return true;
        }
    }

    /**
     * What the page may ask of the app (packages/standalone/android.ts): the second screen's two
     * settings and a line saying what it is doing; and, for the test report (packages/player/report.ts),
     * the app's version and a save dialog. Called on a background thread of the WebView;
     * SecondScreen moves the work to the main thread.
     */
    static final class Bridge {
        private final MainActivity activity;
        private final SecondScreen second;

        Bridge(MainActivity activity, SecondScreen second) {
            this.activity = activity;
            this.second = second;
        }

        /** The test report (packages/player/report.ts): the save dialog opens on the main thread. */
        @JavascriptInterface
        public void saveTextFile(final String name, final String text) {
            activity.runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    activity.saveReport(name, "text/plain", text, "megadriveReportSaved");
                }
            });
        }

        /** Every game's saves as one file (packages/standalone/backup.ts): the same save dialog. */
        @JavascriptInterface
        public void saveBackup(final String name, final String text) {
            activity.runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    activity.saveReport(name, "application/json", text, "megadriveBackupSaved");
                }
            });
        }

        /** The saves folder's name, or "" when none is picked (packages/standalone/savesfolder.ts). */
        @JavascriptInterface
        public String savesFolderName() {
            return SavesFolder.get(activity).name();
        }

        @JavascriptInterface
        public void pickSavesFolder() {
            activity.runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    activity.pickSavesFolder();
                }
            });
        }

        /** The ROM folder's name, or "" when none is picked (packages/standalone/androidroms.ts). */
        @JavascriptInterface
        public String romFolderName() {
            return RomFolder.get(activity).name();
        }

        @JavascriptInterface
        public void pickRomFolder() {
            activity.runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    activity.pickRomFolder();
                }
            });
        }

        /** Stops using the saves folder; its files stay where they are. */
        @JavascriptInterface
        public void forgetSavesFolder() {
            SavesFolder.get(activity).forget();
        }

        /** Queues one save for the folder (base64 bytes); false when there is no folder or it is refused. */
        @JavascriptInterface
        public boolean savesWrite(String key, String base64) {
            byte[] bytes;
            try {
                bytes = java.util.Base64.getDecoder().decode(base64);
            } catch (IllegalArgumentException | NullPointerException e) {
                return false;
            }
            return SavesFolder.get(activity).queueWrite(key, bytes);
        }

        /** The app's version name (build.gradle), for the test report's header. */
        @JavascriptInterface
        public String appVersion() {
            try {
                return activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "unknown";
            }
        }

        @JavascriptInterface
        public void secondScreen(String mode) {
            second.setMode(mode);
        }

        @JavascriptInterface
        public void secondScreenWay(String way) {
            second.setWay(way);
        }

        @JavascriptInterface
        public void secondScreenEdgeCheck(String value) {
            second.setEdgeCheck(value);
        }

        @JavascriptInterface
        public String secondScreenStatus() {
            return second.status();
        }

        @JavascriptInterface
        public boolean panelsShown() {
            return second.panelsShown();
        }

        @JavascriptInterface
        public boolean builtInController() {
            return Handheld.builtInController(Build.MODEL);
        }

        @JavascriptInterface
        public boolean controllerPresent() {
            // WebView may withhold a connected controller until its first button press.
            for (int id : InputDevice.getDeviceIds()) {
                InputDevice device = InputDevice.getDevice(id);
                if (device != null && !device.isVirtual() && (device.supportsSource(InputDevice.SOURCE_GAMEPAD)
                        || device.supportsSource(InputDevice.SOURCE_JOYSTICK))) return true;
            }
            return false;
        }

        /** The Display row "Screen refresh": "60" or "device" (RefreshRate). */
        @JavascriptInterface
        public void refreshRate(final String value) {
            activity.runOnUiThread(() -> RefreshRate.set(activity, value));
        }

        @JavascriptInterface
        public String refreshRateStatus() {
            return RefreshRate.status(activity);
        }

        @JavascriptInterface
        public boolean secondDisplay() {
            return second.secondDisplay();
        }

        @JavascriptInterface
        public void backToGame() {
            activity.returnToGame();
        }

        /** Closes the app (including any second-screen activity or presentation). */
        @JavascriptInterface
        public void quitApp() {
            activity.runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    activity.finishAffinity();
                }
            });
        }
    }
}
