package app.mdcompanion;

import android.app.Presentation;
import android.content.Context;
import android.os.Bundle;
import android.view.Display;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.WebView;

/**
 * The panel page on the second screen as a Presentation (the first way). As in
 * Azahar's SecondaryDisplay.kt, its window is not focusable and not touch-modal: the controller
 * and the keys stay with the game on the main screen, while touches on this screen still reach
 * the panels. Its WebView is the app's own origin (AssetClient), so the panel channel and the
 * saves are shared with the game's page.
 */
final class PanelPresentation extends Presentation {
    private final String url;
    private final boolean edgeCheck;
    private WebView web;

    PanelPresentation(Context outer, Display display, String url, boolean edgeCheck) {
        super(outer, display);
        if (!AssetPolicy.accepts(url, true)) throw new IllegalArgumentException("Invalid panel address");
        this.url = url;
        this.edgeCheck = edgeCheck;
        int f = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
            | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
        getWindow().setFlags(f, f);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // The Presentation's own context carries the second display's density.
        web = AssetClient.makeView(getContext());
        PanelWindow around = new PanelWindow(getContext(), getWindow(), web, edgeCheck);
        web.addJavascriptInterface(new SecondScreen.PanelBridge().in(around), MainActivity.BRIDGE);
        setContentView(around.view(), new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        try {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } catch (RuntimeException ignored) {
            // no bars to hide on this display
        }
        web.loadUrl(url);
    }

    @Override
    protected void onStop() {
        destroyWeb();
        super.onStop();
    }

    /**
     * After show() threw (InvalidDisplayException once onCreate had made the WebView): nothing
     * calls onStop then, so the WebView is let go here.
     */
    void release() {
        try {
            dismiss();
        } catch (RuntimeException ignored) {
            // never shown
        }
        destroyWeb();
    }

    private void destroyWeb() {
        WebView w = web;
        web = null;
        if (w != null) {
            if (w.getParent() instanceof ViewGroup) {
                ((ViewGroup) w.getParent()).removeView(w);
            }
            w.destroy();
        }
    }
}
