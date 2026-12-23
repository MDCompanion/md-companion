package app.mdcompanion;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Which display the companion panels go on. Plain
 * values in, a choice out, with no Android class in it, so it is tested off the device
 * (apps/android/test/DisplayRuleTest.java, run by apps/android/test/displayrule.test.ts).
 *
 * Keep the displays that are valid, on, not private and not the game's own (Azahar's rule); the
 * panels go on the smallest of those by physical area, the game stays where it is. Never by display
 * number: the AYN Thor's bottom screen is display 4, not 1.
 */
final class DisplayRule {
    private DisplayRule() {
    }

    /** A display narrower or lower than this is not a screen for panels (some handhelds report a pretend one). */
    static final int MIN_SIDE_PX = 200;

    /** One display as Android reports it (DisplayManager, Display.getRealMetrics). */
    static final class Screen {
        final int id;
        final int widthPx;
        final int heightPx;
        final float xdpi;
        final float ydpi;
        final int densityDpi;
        final boolean valid;
        final boolean on;
        final boolean isPrivate;

        Screen(int id, int widthPx, int heightPx, float xdpi, float ydpi, int densityDpi,
               boolean valid, boolean on, boolean isPrivate) {
            this.id = id;
            this.widthPx = widthPx;
            this.heightPx = heightPx;
            this.xdpi = xdpi;
            this.ydpi = ydpi;
            this.densityDpi = densityDpi;
            this.valid = valid;
            this.on = on;
            this.isPrivate = isPrivate;
        }
    }

    /** The choice: the panels' display (null: none) and why, for the menu's line and the log. */
    static final class Pick {
        final Screen panel;
        /** No display qualifies now, but one would if it were switched on: the panels come back when it is. */
        final boolean asleep;
        /** The app was started on the smaller screen (the panels still go on the other one). */
        final boolean gameOnSmaller;
        final String why;

        Pick(Screen panel, boolean asleep, boolean gameOnSmaller, String why) {
            this.panel = panel;
            this.asleep = asleep;
            this.gameOnSmaller = gameOnSmaller;
            this.why = why;
        }
    }

    /** True when a reported dots-per-inch is believable (some devices report 0 or a default). */
    static boolean dpiSane(float dpi) {
        return dpi > 60 && dpi < 1200;
    }

    static boolean dpiSane(Screen s) {
        return dpiSane(s.xdpi) && dpiSane(s.ydpi);
    }

    /** Device pixels per millimetre: from xdpi and ydpi when believable, else the density bucket. */
    static double pxPerMm(Screen s) {
        if (dpiSane(s)) {
            return (s.xdpi + s.ydpi) / 2.0 / 25.4;
        }
        return (s.densityDpi > 0 ? s.densityDpi : 160) / 25.4;
    }

    /** Area in square millimetres when `mm`, else in pixels. */
    static double area(Screen s, boolean mm) {
        if (mm) {
            return (s.widthPx / s.xdpi * 25.4) * (s.heightPx / s.ydpi * 25.4);
        }
        return (double) s.widthPx * s.heightPx;
    }

    /** Why a display other than the game's cannot hold the panels, or null when it can. */
    static String refusal(Screen s) {
        if (!s.valid) return "not valid";
        if (!s.on) return "not on";
        if (s.isPrivate) return "private";
        if (s.widthPx < MIN_SIDE_PX || s.heightPx < MIN_SIDE_PX) return "too small";
        return null;
    }

    static Pick choose(List<Screen> screens, int gameDisplayId) {
        Screen game = null;
        List<Screen> candidates = new ArrayList<>();
        List<String> notes = new ArrayList<>();
        boolean asleep = false;
        for (Screen s : screens) {
            if (s.id == gameDisplayId) {
                game = s;
                notes.add(s.id + ": the game's");
                continue;
            }
            String no = refusal(s);
            if (no != null) {
                if (no.equals("not on") && !s.isPrivate && s.widthPx >= MIN_SIDE_PX && s.heightPx >= MIN_SIDE_PX) {
                    asleep = true;
                }
                notes.add(s.id + ": no, " + no);
                continue;
            }
            candidates.add(s);
            notes.add(s.id + ": yes, " + s.widthPx + "x" + s.heightPx);
        }
        String why = String.join("; ", notes);
        if (candidates.isEmpty()) {
            return new Pick(null, asleep, false, why);
        }
        // Millimetres only when every display compared reports a believable density; else pixels for all.
        boolean mm = game == null || dpiSane(game);
        for (Screen s : candidates) {
            mm &= dpiSane(s);
        }
        Screen best = null;
        for (Screen s : candidates) {
            if (best == null || area(s, mm) < area(best, mm)) {
                best = s; // the first of equal ones (list order, never the number)
            }
        }
        boolean gameOnSmaller = game != null && area(game, mm) < area(best, mm);
        return new Pick(best, false, gameOnSmaller, why);
    }

    /**
     * Whether the device has a display besides the game's that could hold the panels, switched on
     * or only asleep: the page's first-open defaults (the squares Off, the second screen Auto) follow it.
     */
    static boolean hasSecond(List<Screen> screens, int gameDisplayId) {
        Pick p = choose(screens, gameDisplayId);
        return p.panel != null || p.asleep;
    }

    /**
     * Where the game should start again: the largest other display that could hold the panels, when
     * it is larger than the game's own (the larger screen is always the game's). Null: stay.
     */
    static Screen largerForGame(List<Screen> screens, int gameDisplayId) {
        Screen game = null;
        List<Screen> others = new ArrayList<>();
        for (Screen s : screens) {
            if (s.id == gameDisplayId) {
                game = s;
            } else if (refusal(s) == null) {
                others.add(s);
            }
        }
        if (game == null) {
            return null;
        }
        boolean mm = dpiSane(game);
        for (Screen s : others) {
            mm &= dpiSane(s);
        }
        Screen best = null;
        for (Screen s : others) {
            if (area(s, mm) > area(best == null ? game : best, mm)) {
                best = s;
            }
        }
        return best;
    }

    /** The panel page's address for a display: its size in device pixels and its pixels per millimetre. */
    static String address(Screen s) {
        return String.format(Locale.ROOT, "/?panel=1&size=%dx%d&mm=%.2f", s.widthPx, s.heightPx, pxPerMm(s));
    }

    /** Millimetres across and down, for the menu's line. */
    static String sizeText(Screen s) {
        double per = pxPerMm(s);
        return String.format(Locale.ROOT, "%d x %d, about %.0f x %.0f mm", s.widthPx, s.heightPx, s.widthPx / per, s.heightPx / per);
    }
}
