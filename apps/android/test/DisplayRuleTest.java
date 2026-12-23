package app.mdcompanion;

import java.util.Arrays;
import java.util.List;

/**
 * Off-device checks of DisplayRule. Plain Java with no test
 * library: `displayrule.test.ts` compiles this with
 * DisplayRule.java and runs it; any failed check exits with status 1 and names itself.
 */
public final class DisplayRuleTest {
    private static int checks;

    private static void check(String name, boolean ok) {
        checks++;
        if (!ok) {
            System.out.println("FAIL " + name);
            System.exit(1);
        }
    }

    private static DisplayRule.Screen screen(int id, int w, int h, float dpi) {
        return new DisplayRule.Screen(id, w, h, dpi, dpi, Math.round(dpi), true, true, false);
    }

    private static DisplayRule.Screen screen(int id, int w, int h, float dpi, boolean valid, boolean on, boolean isPrivate) {
        return new DisplayRule.Screen(id, w, h, dpi, dpi, Math.round(dpi), valid, on, isPrivate);
    }

    private static int panel(List<DisplayRule.Screen> list, int game) {
        DisplayRule.Pick p = DisplayRule.choose(list, game);
        return p.panel == null ? -1 : p.panel.id;
    }

    public static void main(String[] args) {
        // Retroid Pocket Duo (press figures): top 1920x1080 at 401 ppi, bottom 1280x960 at 356 ppi.
        // The ids are not 0 and 1 on purpose: the rule never looks at them.
        DisplayRule.Screen duoTop = screen(0, 1920, 1080, 401f);
        DisplayRule.Screen duoBottom = screen(3, 1280, 960, 356f);
        List<DisplayRule.Screen> duo = Arrays.asList(duoTop, duoBottom);
        DisplayRule.Pick p = DisplayRule.choose(duo, 0);
        check("Duo: panels on the bottom screen", p.panel == duoBottom);
        check("Duo: game not on the smaller", !p.gameOnSmaller);
        check("Duo: address", DisplayRule.address(p.panel).equals("/?panel=1&size=1280x960&mm=14.02"));
        check("Duo: bottom about 91 x 68 mm", DisplayRule.sizeText(p.panel).equals("1280 x 960, about 91 x 68 mm"));

        // AYN Thor: the bottom screen is display 4 (reported by the author of the Cannoli launcher).
        List<DisplayRule.Screen> thor = Arrays.asList(screen(0, 1920, 1080, 400f), screen(4, 1240, 1080, 420f));
        check("Thor: display 4", panel(thor, 0) == 4);

        // Never by number: the same screens with the ids swapped give the same physical choice.
        List<DisplayRule.Screen> swapped = Arrays.asList(screen(7, 1920, 1080, 401f), screen(0, 1280, 960, 356f));
        check("ids swapped: still the small one", panel(swapped, 7) == 0);

        DisplayRule.Pick one = DisplayRule.choose(Arrays.asList(duoTop), 0);
        check("one screen: none", one.panel == null && !one.asleep);

        // The second screen switched off: none, and it comes back when it is on.
        DisplayRule.Pick off = DisplayRule.choose(Arrays.asList(duoTop, screen(3, 1280, 960, 356f, true, false, false)), 0);
        check("bottom off: none, asleep", off.panel == null && off.asleep);
        check("bottom off: why", off.why.contains("3: no, not on"));

        // A second display for the first-open defaults: on or asleep, never a refused one.
        check("second: the Duo", DisplayRule.hasSecond(duo, 0));
        check("second: the bottom asleep", DisplayRule.hasSecond(Arrays.asList(duoTop, screen(3, 1280, 960, 356f, true, false, false)), 0));
        check("second: one screen, no", !DisplayRule.hasSecond(Arrays.asList(duoTop), 0));

        // Private, not valid, and a pretend 1x1 display are never used; not valid is not "asleep".
        List<DisplayRule.Screen> odd = Arrays.asList(duoTop,
            screen(2, 1280, 720, 320f, true, true, true),
            screen(5, 1, 1, 160f),
            screen(6, 800, 600, 160f, false, false, false));
        DisplayRule.Pick none = DisplayRule.choose(odd, 0);
        check("private, tiny, invalid: none", none.panel == null && !none.asleep);
        check("second: private, tiny, invalid, no", !DisplayRule.hasSecond(odd, 0));
        check("odd: why names each", none.why.contains("2: no, private") && none.why.contains("5: no, too small") && none.why.contains("6: no, not valid"));
        check("odd plus the bottom: the bottom", panel(Arrays.asList(odd.get(0), odd.get(1), odd.get(2), odd.get(3), duoBottom), 0) == 3);

        // Started on the small screen: the panels still go on the other one.
        DisplayRule.Pick flipped = DisplayRule.choose(duo, 3);
        check("game on the bottom: panels on the top", flipped.panel == duoTop && flipped.gameOnSmaller);

        // By physical area, not pixels: a dense small screen with more pixels is still the smaller.
        DisplayRule.Screen dense = screen(8, 2560, 1600, 600f);   // about 108 x 68 mm
        DisplayRule.Screen big = screen(9, 1280, 960, 160f);      // about 203 x 152 mm
        check("by millimetres", panel(Arrays.asList(screen(0, 3840, 2160, 160f), big, dense), 0) == 8);

        DisplayRule.Screen noDpiA = screen(10, 1280, 960, 0f);
        DisplayRule.Screen noDpiB = screen(11, 800, 600, 0f);
        check("no density: by pixels", panel(Arrays.asList(duoTop, noDpiA, noDpiB), 0) == 11);
        check("no density: pixels per mm from 160 dpi", Math.abs(DisplayRule.pxPerMm(noDpiA) - 160 / 25.4) < 1e-9);

        check("tie: list order", panel(Arrays.asList(duoTop, screen(12, 1280, 960, 356f), screen(1, 1280, 960, 356f)), 0) == 12);

        // A game display Android did not list (it should not happen): still a choice.
        check("game display unlisted", panel(Arrays.asList(duoBottom), 0) == 3);

        // Started on the smaller screen with a larger one on: the game moves; else it stays.
        check("move: started on the smaller", DisplayRule.largerForGame(duo, 3) == duoTop);
        check("move: started on the larger", DisplayRule.largerForGame(duo, 0) == null);
        check("move: one screen", DisplayRule.largerForGame(Arrays.asList(duoBottom), 3) == null);
        check("move: larger one off", DisplayRule.largerForGame(
            Arrays.asList(screen(0, 1920, 1080, 401f, true, false, false), duoBottom), 3) == null);
        check("move: larger one private", DisplayRule.largerForGame(
            Arrays.asList(screen(0, 1920, 1080, 401f, true, true, true), duoBottom), 3) == null);

        System.out.println("ok " + checks + " checks");
    }
}
