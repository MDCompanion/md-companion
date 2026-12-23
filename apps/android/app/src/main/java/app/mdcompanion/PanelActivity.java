package app.mdcompanion;

import android.app.Activity;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.WebView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import java.util.ArrayList;
import java.util.List;

/**
 * The panel page on the second screen as an Activity of its own (the fallback way, used when
 * Android refuses the Presentation, or chosen in Menu > Advanced > Second screen way). Started by
 * SecondScreen with ActivityOptions.setLaunchDisplayId in a task of its own. Its window is not
 * focusable, so the controller stays with the game (as the Cannoli launcher does).
 * If Android puts it anywhere but the display it was asked for (it would cover the game), it
 * closes at once.
 */
public class PanelActivity extends Activity {
    static final String EXTRA_URL = "url";
    static final String EXTRA_DISPLAY = "display";
    static final String EXTRA_TOKEN = "token";
    static final String EXTRA_EDGE_CHECK = "edgeCheck";

    private static final List<PanelActivity> live = new ArrayList<>();

    private WebView web;
    private int wanted;
    private int token;
    private OnBackInvokedCallback backCallback;

    static void finishAll() {
        for (PanelActivity a : new ArrayList<>(live)) {
            a.finish();
        }
    }

    private boolean misplaced() {
        Display d = getDisplay();
        return d == null || d.getDisplayId() != wanted;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        wanted = getIntent().getIntExtra(EXTRA_DISPLAY, -1);
        token = getIntent().getIntExtra(EXTRA_TOKEN, 0);
        // Started before a closeAll (or a newer ask) but created after it: finishAll could not see it.
        if (!SecondScreen.isCurrentAsk(token)) {
            finish();
            return;
        }
        live.add(this);
        int f = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
            | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
        getWindow().setFlags(f, f);
        String url = getIntent().getStringExtra(EXTRA_URL);
        if (misplaced() || !AssetPolicy.accepts(url, true)) {
            SecondScreen.activityMisplaced(wanted, token);
            finish();
            return;
        }
        if (Build.VERSION.SDK_INT >= 33) {
            backCallback = () -> SecondScreen.returnToGame();
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
        }
        web = AssetClient.makeView(this);
        PanelWindow around = new PanelWindow(this, getWindow(), web, getIntent().getBooleanExtra(EXTRA_EDGE_CHECK, false));
        web.addJavascriptInterface(new SecondScreen.PanelBridge().in(around), MainActivity.BRIDGE);
        setContentView(around.view(), new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(url);
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // Moved to another display (its own went away): never stay over the game.
        if (misplaced()) {
            SecondScreen.activityMisplaced(wanted, token);
            finish();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        try {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } catch (RuntimeException ignored) {
            // no bars to hide on this display
        }
        if (web != null) {
            web.onResume();
        }
    }

    @Override
    protected void onPause() {
        if (web != null) {
            web.onPause();
        }
        super.onPause();
    }

    /** Back on this screen returns MainActivity to the game if it is stuck on a panel-only page, else does nothing. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        SecondScreen.returnToGame();
    }

    @Override
    protected void onDestroy() {
        live.remove(this);
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
        }
        if (web != null) {
            if (web.getParent() instanceof ViewGroup) {
                ((ViewGroup) web.getParent()).removeView(web);
            }
            web.destroy();
            web = null;
        }
        SecondScreen.activityGone(token);
        super.onDestroy();
    }
}
