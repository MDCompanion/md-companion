package app.mdcompanion;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.ActivityOptions;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.display.DisplayManager;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.Display;
import android.webkit.JavascriptInterface;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * The companion panels on a second screen.
 *
 * With the setting on Auto and the game's Activity in front, it watches the displays
 * (DisplayManager and its listener) and puts the panel page, `/?panel=1&size=WxH&mm=N`, on the one
 * DisplayRule picks: first as a Presentation whose window never takes focus,
 * and if Android refuses that, as a second Activity on that display, also not focusable.
 * Menu > Advanced > Second screen way can ask for the Activity alone, to test it. When the display
 * goes or is switched off, the panels stop quietly; they come back when it returns. With one
 * display, or the setting Off, nothing is created at all.
 *
 * Everything here runs on the main thread; the page's bridge posts to it.
 */
final class SecondScreen implements DisplayManager.DisplayListener {
    private static final String TAG = "SecondScreen";
    static final String MODE_AUTO = "auto";
    static final String MODE_OFF = "off";
    static final String WAY_PRESENTATION = "presentation";
    static final String WAY_ACTIVITY = "activity";
    private static final String PREFS = "secondScreen";

    private static WeakReference<SecondScreen> current = new WeakReference<>(null);

    private final Activity activity;
    private final DisplayManager displays;
    private final SharedPreferences prefs;
    private final Handler main = new Handler(Looper.getMainLooper());

    /** True between the game Activity's onStart and onStop. */
    private boolean started;
    private boolean listening;
    private PanelPresentation presentation;
    /** True from asking for the panel Activity until it is gone. */
    private boolean activityAsked;
    /**
     * Which ask that was: an older panel Activity finishing late never clears a newer one, and one
     * created after closeAll (which sets 0, no ask current) finishes at once (PanelActivity.onCreate).
     */
    private int activityToken;
    /** The last token given, across every SecondScreen of this run, so none is ever given twice. */
    private static int lastToken;
    /** The game's display at the last update: the game Activity can move (screen swap, launcher drag). Volatile: the page asks from its own thread. */
    private volatile int lastGameDisplay;
    /** What is up now: display, size and scale; null when nothing is. Volatile: the page asks from its own thread. */
    private volatile String shownKey;
    /** Displays where Android refused a way once in this run: not tried again until the app restarts. */
    private final Set<Integer> presentationRefused = new HashSet<>();
    private final Set<Integer> activityRefused = new HashSet<>();
    private volatile String status = "Off.";

    SecondScreen(Activity activity) {
        this.activity = activity;
        this.displays = activity.getSystemService(DisplayManager.class);
        this.prefs = activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE);
        current = new WeakReference<>(this);
        lastGameDisplay = gameDisplayId();
    }

    String mode() {
        return MODE_AUTO.equals(prefs.getString("mode", MODE_OFF)) ? MODE_AUTO : MODE_OFF;
    }

    String way() {
        return WAY_ACTIVITY.equals(prefs.getString("way", WAY_PRESENTATION)) ? WAY_ACTIVITY : WAY_PRESENTATION;
    }

    /** One line for the menu: what the second screen is doing now. */
    String status() {
        return status;
    }

    /** True while the panels are up on another screen (the page then hides what is only for one screen). */
    boolean panelsShown() {
        return shownKey != null;
    }

    /** True when the device has a second display for the panels, on or asleep, whatever the setting (the page's first-open defaults). */
    boolean secondDisplay() {
        return DisplayRule.hasSecond(screens(displays), lastGameDisplay);
    }

    /** The page's setting Menu > Display > Second screen (told at the start of each game and on each change). */
    void setMode(String mode) {
        String m = MODE_AUTO.equals(mode) ? MODE_AUTO : MODE_OFF;
        if (m.equals(mode())) {
            return;
        }
        prefs.edit().putString("mode", m).apply();
        status = MODE_AUTO.equals(m) ? "Looking for a second screen." : "Off.";
        main.post(this::update);
    }

    /** The page's setting Menu > Advanced > Second screen way. A change shows the panels again the new way. */
    void setWay(String way) {
        String w = WAY_ACTIVITY.equals(way) ? WAY_ACTIVITY : WAY_PRESENTATION;
        if (w.equals(way())) {
            return;
        }
        prefs.edit().putString("way", w).apply();
        main.post(() -> {
            closeAll();
            update();
        });
    }

    /** The page's setting Menu > Advanced > Second screen edge check. A change shows the panels again. */
    void setEdgeCheck(String value) {
        boolean on = "on".equals(value);
        if (on == edgeCheck()) {
            return;
        }
        prefs.edit().putBoolean("edgeCheck", on).apply();
        main.post(() -> {
            closeAll();
            update();
        });
    }

    private boolean edgeCheck() {
        return prefs.getBoolean("edgeCheck", false);
    }

    void start() {
        started = true;
        update();
    }

    void stop() {
        started = false;
        update();
    }

    /**
     * The game's Activity may have moved to another display (MainActivity's onConfigurationChanged
     * and focus changes): choose the panels' display again, so they never cover the game.
     */
    void gameMayHaveMoved() {
        if (started && gameDisplayId() != lastGameDisplay) {
            update();
        }
    }

    @Override
    public void onDisplayAdded(int displayId) {
        update();
    }

    @Override
    public void onDisplayRemoved(int displayId) {
        update();
    }

    @Override
    public void onDisplayChanged(int displayId) {
        update();
    }

    /** Brings what is shown in line with the setting and the displays as they are now. */
    private void update() {
        boolean wanted = started && MODE_AUTO.equals(mode());
        lastGameDisplay = gameDisplayId();
        if (wanted && !listening) {
            displays.registerDisplayListener(this, main);
            listening = true;
        } else if (!wanted && listening) {
            displays.unregisterDisplayListener(this);
            listening = false;
        }
        if (!wanted) {
            closeAll();
            if (MODE_OFF.equals(mode())) {
                status = "Off.";
            }
            return;
        }
        DisplayRule.Pick pick = DisplayRule.choose(screens(displays), lastGameDisplay);
        if (pick.panel == null) {
            if (shownKey != null) {
                Log.i(TAG, "panels stopped: " + pick.why);
            }
            closeAll();
            status = pick.asleep
                ? "The second screen is off: the panels come back when it is on."
                : "No second screen found on this device, so nothing is shown.";
            return;
        }
        String key = pick.panel.id + " " + DisplayRule.address(pick.panel);
        if (key.equals(shownKey) && (activityAsked || (presentation != null && presentation.isShowing()))) {
            return;
        }
        closeAll();
        open(pick, key);
    }

    private int gameDisplayId() {
        Display d = activity.getDisplay();
        return d == null ? Display.DEFAULT_DISPLAY : d.getDisplayId();
    }

    @SuppressWarnings("deprecation")
    static List<DisplayRule.Screen> screens(DisplayManager displays) {
        List<DisplayRule.Screen> out = new ArrayList<>();
        for (Display d : displays.getDisplays()) {
            DisplayMetrics m = new DisplayMetrics();
            d.getRealMetrics(m);
            out.add(new DisplayRule.Screen(d.getDisplayId(), m.widthPixels, m.heightPixels, m.xdpi, m.ydpi, m.densityDpi,
                d.isValid(), d.getState() == Display.STATE_ON, (d.getFlags() & Display.FLAG_PRIVATE) != 0));
        }
        return out;
    }

    private void open(DisplayRule.Pick pick, String key) {
        DisplayRule.Screen s = pick.panel;
        Display display = displays.getDisplay(s.id);
        if (display == null) {
            status = "The second screen went away.";
            return;
        }
        boolean edgeCheck = edgeCheck();
        // "fit": the page is never larger than its window, should Android keep part of the screen for a bar.
        String url = AssetClient.ORIGIN + DisplayRule.address(s) + "&fit=1" + (edgeCheck ? "&edges=1" : "");
        String where = "display " + s.id + " (" + DisplayRule.sizeText(s) + ")" + (pick.gameOnSmaller ? "; the game is on the smaller screen" : "");
        String refusedWhy = null;
        if (WAY_PRESENTATION.equals(way())) {
            if (!presentationRefused.contains(s.id)) {
                PanelPresentation p = null;
                try {
                    p = new PanelPresentation(activity, display, url, edgeCheck);
                    p.setOnDismissListener(d -> {
                        if (presentation == d) {
                            presentation = null;
                            shownKey = null;
                        }
                    });
                    p.show();
                    presentation = p;
                    shownKey = key;
                    status = "The panels are on " + where + ", as a Presentation.";
                    Log.i(TAG, status + " " + pick.why);
                    return;
                } catch (RuntimeException e) {
                    presentation = null;
                    if (p != null) {
                        // show() may throw after onCreate made the WebView: let it go.
                        p.release();
                    }
                    presentationRefused.add(s.id);
                    refusedWhy = e.getClass().getSimpleName() + (e.getMessage() == null ? "" : ": " + e.getMessage());
                    Log.w(TAG, "Presentation refused on display " + s.id + ": " + refusedWhy);
                }
            } else {
                refusedWhy = "refused earlier";
            }
        }
        String asActivity = startActivity(s, url, edgeCheck);
        if (asActivity != null) {
            status = "Android refused the panels on " + where + ": " + (refusedWhy != null ? "Presentation " + refusedWhy + "; " : "") + "Activity " + asActivity + ".";
            Log.w(TAG, status);
            return;
        }
        shownKey = key;
        status = "The panels are on " + where + ", as an Activity" + (refusedWhy != null ? " (Android refused the Presentation: " + refusedWhy + ")." : ".");
        Log.i(TAG, status + " " + pick.why);
    }

    /** Asks for the panel Activity on that display; null when asked, else why not. */
    private String startActivity(DisplayRule.Screen s, String url, boolean edgeCheck) {
        if (activityRefused.contains(s.id)) {
            return "refused earlier";
        }
        Intent intent = new Intent(activity, PanelActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_MULTIPLE_TASK)
            .putExtra(PanelActivity.EXTRA_URL, url)
            .putExtra(PanelActivity.EXTRA_DISPLAY, s.id)
            .putExtra(PanelActivity.EXTRA_EDGE_CHECK, edgeCheck)
            .putExtra(PanelActivity.EXTRA_TOKEN, ++lastToken);
        try {
            ActivityManager am = activity.getSystemService(ActivityManager.class);
            if (!am.isActivityStartAllowedOnDisplay(activity, s.id, intent)) {
                activityRefused.add(s.id);
                return "not allowed on that display";
            }
            activity.startActivity(intent, ActivityOptions.makeBasic().setLaunchDisplayId(s.id).toBundle());
            activityToken = lastToken;
            activityAsked = true;
            return null;
        } catch (RuntimeException e) {
            activityRefused.add(s.id);
            return e.getClass().getSimpleName() + (e.getMessage() == null ? "" : ": " + e.getMessage());
        }
    }

    private void closeAll() {
        PanelPresentation p = presentation;
        presentation = null;
        if (p != null) {
            try {
                p.dismiss();
            } catch (RuntimeException ignored) {
                // already gone with its display
            }
        }
        activityAsked = false;
        // A panel Activity asked for but not yet created is not in finishAll's list: with no ask
        // current it finishes in its onCreate (isCurrentAsk).
        activityToken = 0;
        PanelActivity.finishAll();
        shownKey = null;
    }

    /** True when a panel Activity with this token is the one asked for now (else it finishes at once). */
    static boolean isCurrentAsk(int token) {
        SecondScreen s = current.get();
        return s != null && s.activityAsked && token != 0 && token == s.activityToken;
    }

    /** PanelActivity opened somewhere other than where it was asked: never ask for that display again this run. */
    static void activityMisplaced(int displayId, int token) {
        SecondScreen s = current.get();
        if (s == null || token != s.activityToken) {
            return;
        }
        s.activityRefused.add(displayId);
        s.activityAsked = false;
        s.shownKey = null;
        s.status = "Android put the panel Activity on another screen than display " + displayId + ", so it was closed.";
        Log.w(TAG, s.status);
    }

    /** PanelActivity has finished, by us, by the system or by the player: shown again at the next change or start. */
    static void activityGone(int token) {
        SecondScreen s = current.get();
        if (s != null && s.activityAsked && token == s.activityToken) {
            s.activityAsked = false;
            s.shownKey = null;
        }
    }

    /** Returns MainActivity from a panel-only page back to the game, if it is showing one. */
    static void returnToGame() {
        SecondScreen s = current.get();
        if (s != null && s.activity instanceof MainActivity) {
            ((MainActivity) s.activity).returnToGame();
        }
    }

    /**
     * Minimal bridge on the second-screen panel WebViews: "Back to the game" returns MainActivity to
     * the game, and the edge check reads its window's sizes.
     */
    static final class PanelBridge {
        /** The window this bridge's page is in: set once, before the page loads; read from the page's own thread. */
        private volatile PanelWindow window;

        PanelBridge in(PanelWindow window) {
            this.window = window;
            return this;
        }

        @JavascriptInterface
        public String edgeReport() {
            PanelWindow w = window;
            return w == null ? "" : w.report();
        }

        @JavascriptInterface
        public void backToGame() {
            SecondScreen.returnToGame();
        }
    }
}
