package app.mdcompanion;

import android.content.Context;
import android.content.SharedPreferences;
import android.view.Display;
import android.view.Window;
import android.view.WindowManager;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;

/**
 * The screen refresh the app asks for on each of its windows (the game's and the panels'): "60"
 * (the default), a display mode of the same resolution whose rate is nearest 60 Hz, or "device",
 * no preference, the device's usual rate. Only a preference for this app's windows: Android may
 * refuse it, and nothing in the system settings changes. A screen with no such mode is left alone.
 * The page's Display row sets it; the app keeps a copy so a cold start applies it at once.
 */
final class RefreshRate {
    static final String SIXTY = "60";
    static final String DEVICE = "device";
    private static final String PREFS = "display";
    private static final String KEY = "refresh";

    private static String choice = null;
    private static final List<WeakReference<Window>> windows = new ArrayList<>();

    private RefreshRate() {}

    private static String choice(Context context) {
        if (choice == null) {
            SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            choice = DEVICE.equals(prefs.getString(KEY, SIXTY)) ? DEVICE : SIXTY;
        }
        return choice;
    }

    /** Applies the choice to a new window and keeps it for later changes. Call on the UI thread. */
    static synchronized void track(Context context, Window window) {
        windows.removeIf(w -> w.get() == null || w.get() == window);
        windows.add(new WeakReference<>(window));
        apply(context, window);
    }

    /** The page's choice: kept and applied to every window still open. Call on the UI thread. */
    static synchronized void set(Context context, String value) {
        String next = DEVICE.equals(value) ? DEVICE : SIXTY;
        context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, next).apply();
        choice = next;
        windows.removeIf(w -> w.get() == null);
        for (WeakReference<Window> w : windows) {
            Window window = w.get();
            if (window != null) apply(window.getContext(), window);
        }
    }

    private static void apply(Context context, Window window) {
        Display display = displayOf(context, window);
        int id = SIXTY.equals(choice(context)) && display != null ? nearSixty(display) : 0;
        WindowManager.LayoutParams lp = window.getAttributes();
        if (lp.preferredDisplayModeId == id) return;
        lp.preferredDisplayModeId = id;
        window.setAttributes(lp);
    }

    @SuppressWarnings("deprecation")
    private static Display displayOf(Context context, Window window) {
        try {
            Display d = context.getDisplay();
            if (d != null) return d;
        } catch (UnsupportedOperationException e) {
            // a context with no display of its own
        }
        try {
            return window.getWindowManager().getDefaultDisplay();
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** The mode of the current resolution nearest 60 Hz (within 2 Hz), or 0 for none. */
    private static int nearSixty(Display display) {
        Display.Mode now = display.getMode();
        int best = 0;
        float bestGap = 2.01f;
        for (Display.Mode m : display.getSupportedModes()) {
            if (m.getPhysicalWidth() != now.getPhysicalWidth() || m.getPhysicalHeight() != now.getPhysicalHeight()) continue;
            float gap = Math.abs(m.getRefreshRate() - 60f);
            if (gap < bestGap) {
                bestGap = gap;
                best = m.getModeId();
            }
        }
        return best;
    }

    /** For the test report: what was asked for on each window, and the rate each screen runs now. */
    static synchronized String status(Context context) {
        StringBuilder out = new StringBuilder(choice(context));
        for (WeakReference<Window> w : windows) {
            Window window = w.get();
            if (window == null) continue;
            Display d = displayOf(window.getContext(), window);
            out.append("; display ").append(d == null ? "?" : String.valueOf(d.getDisplayId()))
                .append(" asked mode ").append(window.getAttributes().preferredDisplayModeId)
                .append(", running ").append(d == null ? "?" : String.format(java.util.Locale.ROOT, "%.1f Hz", d.getRefreshRate()));
        }
        return out.toString();
    }
}
