package app.mdcompanion;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * In-memory staging for a ROM file launched from an Android frontend via a content:// VIEW intent.
 * Pure Java (no Android imports), so its size cap, name fallback and JSON formatting are checked
 * off the device by apps/android/test/LaunchRomTest.java.
 *
 * MainActivity reads the URI through ContentResolver before moveToLargerScreen() finishes the
 * initial Activity (temporary read grants end on finish), and AssetClient serves the staged bytes
 * back to the WebView on the app's own origin without turning on file or content access.
 */
final class LaunchRom {
    /** Raw Mega Drive cartridges are at most 8 MiB; 32 MiB, the ROM folder's own cap (ROM_BYTES_MAX), also covers an archive of every version of a game while refusing huge disc images. */
    static final int MAX_BYTES = 32 << 20;
    static final String ROM_PATH = "/__launch/rom";
    static final String META_PATH = "/__launch/meta";

    static final class Entry {
        final long id;
        final String name;
        final byte[] bytes;
        final String error;

        Entry(long id, String name, byte[] bytes, String error) {
            this.id = id;
            this.name = name;
            this.bytes = bytes;
            this.error = error;
        }
    }

    private static volatile Entry current;
    private static long nextId;

    private LaunchRom() {
    }

    /** Reads up to MAX_BYTES from `in` and stages either the bytes or a short refusal message. */
    static synchronized Entry stage(String name, InputStream in) throws IOException {
        return stage(name, in, MAX_BYTES);
    }

    /** Same as stage(), with an explicit byte limit for off-device tests. */
    static synchronized Entry stage(String name, InputStream in, int maxBytes) throws IOException {
        String label = cleanName(name);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int total = 0;
        int n;
        while ((n = in.read(buf)) != -1) {
            if (n == 0) {
                continue;
            }
            total += n;
            if (total > maxBytes) {
                return put(label, null, "This file is too large to be a Mega Drive ROM.");
            }
            out.write(buf, 0, n);
        }
        if (total == 0) {
            return put(label, null, "This file is empty.");
        }
        return put(label, out.toByteArray(), null);
    }

    /** Stages a launch failure so the page shows a short message instead of the game list. */
    static synchronized Entry stageError(String name, String error) {
        String msg = (error == null || error.trim().isEmpty()) ? "Could not read that game file." : error.trim();
        return put(cleanName(name), null, msg);
    }

    private static Entry put(String name, byte[] bytes, String error) {
        Entry entry = new Entry(++nextId, name, bytes, error);
        current = entry;
        return entry;
    }

    /** Returns the staged entry for `id`, or null if missing or superseded by a newer launch. */
    static Entry get(long id) {
        Entry e = current;
        return (e != null && id > 0 && e.id == id) ? e : null;
    }

    /** Clears staged data (used by tests). */
    static synchronized void clear() {
        current = null;
    }

    static long parseId(String raw) {
        if (raw == null || raw.isEmpty()) {
            return -1;
        }
        try {
            long id = Long.parseLong(raw);
            return id > 0 ? id : -1;
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    static String launchUrl(String home, long id) {
        return home + "?launch=" + id;
    }

    /** Extracts a displayable file name from a URI path or SAF document segment (e.g. "primary:ROMs/Game.md"). */
    static String fallbackName(String path) {
        if (path == null || path.isEmpty()) {
            return "";
        }
        String s = path;
        int slash = s.lastIndexOf('/');
        if (slash >= 0) {
            s = s.substring(slash + 1);
        }
        int colon = s.lastIndexOf(':');
        if (colon >= 0) {
            s = s.substring(colon + 1);
        }
        return s.trim();
    }

    private static String cleanName(String name) {
        if (name == null) {
            return "";
        }
        String trimmed = name.trim();
        return trimmed.length() > 256 ? trimmed.substring(0, 256) : trimmed;
    }

    /** Formats metadata for AssetClient's META_PATH response. */
    static String metaJson(Entry entry) {
        if (entry == null) {
            return "{\"ok\":false,\"name\":\"\",\"error\":\"That game file is no longer available. Start it again from your frontend.\"}";
        }
        if (entry.error != null) {
            return "{\"ok\":false,\"name\":" + jsonString(entry.name) + ",\"error\":" + jsonString(entry.error) + "}";
        }
        return "{\"ok\":true,\"name\":" + jsonString(entry.name) + "}";
    }

    static String jsonString(String s) {
        if (s == null) {
            return "\"\"";
        }
        StringBuilder sb = new StringBuilder(s.length() + 2);
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\b': sb.append("\\b"); break;
                case '\f': sb.append("\\f"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 0x20) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
            }
        }
        sb.append('"');
        return sb.toString();
    }
}
