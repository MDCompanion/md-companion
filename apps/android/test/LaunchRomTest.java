package app.mdcompanion;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Arrays;

/** Off-device checks for LaunchRom (run by apps/android/test/launchrom.test.ts). */
public final class LaunchRomTest {
    private static int checks;

    private static void eq(Object got, Object want, String label) {
        checks++;
        if (got == null ? want != null : !got.equals(want)) {
            throw new AssertionError(label + ": got " + got + ", want " + want);
        }
    }

    private static void ok(boolean cond, String label) {
        checks++;
        if (!cond) {
            throw new AssertionError(label);
        }
    }

    public static void main(String[] args) throws IOException {
        LaunchRom.clear();

        byte[] sample = new byte[] { 1, 2, 3, 4, 5 };
        LaunchRom.Entry first = LaunchRom.stage("Sonic.md", new ByteArrayInputStream(sample), 1024);
        ok(first.id > 0, "positive id");
        eq(first.name, "Sonic.md", "name");
        eq(first.error, null, "no error");
        ok(Arrays.equals(first.bytes, sample), "bytes match");
        eq(LaunchRom.get(first.id), first, "get by current id");
        eq(LaunchRom.get(first.id + 1), null, "unknown id returns null");
        eq(LaunchRom.metaJson(first), "{\"ok\":true,\"name\":\"Sonic.md\"}", "meta ok json");

        LaunchRom.Entry big = LaunchRom.stage("cd.iso", new ByteArrayInputStream(new byte[20]), 16);
        ok(big.id > first.id, "id increments");
        eq(LaunchRom.get(first.id), null, "previous launch superseded");
        eq(big.bytes, null, "oversized has no bytes");
        ok(big.error != null && big.error.contains("too large"), "oversized message");
        ok(LaunchRom.metaJson(big).contains("\"ok\":false"), "meta error json");

        LaunchRom.Entry empty = LaunchRom.stage("empty.bin", new ByteArrayInputStream(new byte[0]), 16);
        eq(empty.bytes, null, "empty has no bytes");
        ok(empty.error != null && empty.error.contains("empty"), "empty message");

        ok(LaunchRom.metaJson(null).contains("\"ok\":false"), "missing entry meta");
        LaunchRom.Entry escaped = LaunchRom.stageError("Game \"A\"\\B\n", "Bad \"file\"");
        eq(LaunchRom.metaJson(escaped), "{\"ok\":false,\"name\":\"Game \\\"A\\\"\\\\B\",\"error\":\"Bad \\\"file\\\"\"}", "json escaped");

        eq(LaunchRom.fallbackName("primary:ROMs/megadrive/Phantasy Star IV.gen"), "Phantasy Star IV.gen", "SAF path");
        eq(LaunchRom.fallbackName("primary:Sonic.zip"), "Sonic.zip", "SAF colon");
        eq(LaunchRom.fallbackName("/storage/emulated/0/roms/game.md"), "game.md", "plain path");
        eq(LaunchRom.parseId("42"), 42L, "parse valid id");
        eq(LaunchRom.parseId("0"), -1L, "reject zero id");
        eq(LaunchRom.parseId("abc"), -1L, "reject non-numeric id");
        eq(LaunchRom.launchUrl("https://appassets.androidplatform.net/", 7), "https://appassets.androidplatform.net/?launch=7", "launch url");

        LaunchRom.clear();
        System.out.println("ok " + checks + " checks");
    }
}
