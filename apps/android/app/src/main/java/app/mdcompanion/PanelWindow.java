package app.mdcompanion;

import android.content.Context;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.ColorDrawable;
import android.util.DisplayMetrics;
import android.view.Display;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.webkit.WebView;

import java.util.Locale;

/**
 * The second screen's window around the panel page, the same for both ways of showing it. The
 * window covers the whole display and is black where the page does not reach, whatever background
 * the device's own theme would give it. The page fills the window; only while Android keeps a
 * system bar showing on that screen does the page stand clear of it, with black behind the bar.
 *
 * With the edge check on (Menu > Advanced > Second screen edge check) each layer has a colour
 * of its own, so the colour seen at an edge names the layer that stops short there: the window
 * red, the room left for a bar Android still shows yellow, the web view blue. The page adds its
 * own colours and a line of sizes, the app's part of which is report().
 */
final class PanelWindow {
    static final int CHECK_WINDOW = 0xFFFF0000;
    static final int CHECK_BAR_ROOM = 0xFFFFD000;
    static final int CHECK_WEB = 0xFF0060FF;

    private final Window window;
    private final WebView web;
    private final FrameLayout box;
    /** Read by the page from its own thread. */
    private volatile String report = "not laid out yet";

    @SuppressWarnings("deprecation")
    PanelWindow(Context context, Window window, WebView web, boolean check) {
        this.window = window;
        this.web = web;
        window.setBackgroundDrawable(new ColorDrawable(check ? CHECK_WINDOW : Color.BLACK));
        // The box below decides what stands clear of a bar, not the window's own fitting.
        window.setDecorFitsSystemWindows(false);
        window.setNavigationBarContrastEnforced(false);
        window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        RefreshRate.track(context, window);
        if (check) {
            web.setBackgroundColor(CHECK_WEB);
        }
        box = new FrameLayout(context);
        box.setBackgroundColor(check ? CHECK_BAR_ROOM : Color.BLACK);
        box.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        box.setOnApplyWindowInsetsListener((v, insets) -> {
            // Nothing for a hidden bar; the bar's own size for one Android still shows.
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            note(insets);
            return WindowInsets.CONSUMED;
        });
        box.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> note(v.getRootWindowInsets()));
    }

    View view() {
        return box;
    }

    /** The sizes this window has now, in device pixels, for the edge check's line on the page. */
    String report() {
        return report;
    }

    @SuppressWarnings("deprecation")
    private void note(WindowInsets insets) {
        View decor = window.getDecorView();
        Display display = decor.getDisplay();
        DisplayMetrics real = new DisplayMetrics();
        if (display != null) {
            display.getRealMetrics(real);
        }
        boolean status = insets != null && insets.isVisible(WindowInsets.Type.statusBars());
        boolean navigation = insets != null && insets.isVisible(WindowInsets.Type.navigationBars());
        Insets size = insets == null ? Insets.NONE : insets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars());
        report = String.format(Locale.ROOT,
            "screen %dx%d, window %dx%d, web view %dx%d from top %d; Android bars: top %s (%d), bottom %s (%d)",
            real.widthPixels, real.heightPixels, decor.getWidth(), decor.getHeight(), web.getWidth(), web.getHeight(),
            box.getPaddingTop(), status ? "showing" : "hidden", size.top, navigation ? "showing" : "hidden", size.bottom);
    }
}
