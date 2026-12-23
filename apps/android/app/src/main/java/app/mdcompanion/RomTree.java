package app.mdcompanion;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * The ROM folder's listing and reads, with no Android in it (run off the device by
 * apps/android/test/romtree.test.ts). The same rules as the PC program's ROM folder
 * (apps/desktop/files.ts, listRomFiles and readRomFile): game files are listed by name and size
 * only, folders inside are walked to a fixed depth, and one file is read only when the page asks for
 * it by its path below the folder. Nothing is ever written, copied or unpacked here.
 */
final class RomTree {
    /** The largest file read (apps/desktop/files.ts, ROM_BYTES_MAX). */
    static final int BYTES_MAX = 32 * 1024 * 1024;
    /** How deep below the ROM folder files are listed, and how many at most (ROM_FOLDER_DEPTH, ROM_FOLDER_FILES_MAX). */
    static final int DEPTH_MAX = 8;
    static final int FILES_MAX = 50000;
    /** The longest path below the folder that is listed or read (ROM_PATH_MAX). */
    static final int PATH_MAX = 600;
    private static final String[] GAME_ENDINGS = { ".md", ".gen", ".bin", ".smd", ".sgd", ".68k", ".zip", ".7z" };

    private RomTree() {}

    /** One entry of a folder, as the storage framework lists it. `size` is -1 when the provider does not say. */
    static final class Item<D> {
        final D doc;
        final String name;
        final boolean folder;
        final long size;

        Item(D doc, String name, boolean folder, long size) {
            this.doc = doc;
            this.name = name;
            this.folder = folder;
            this.size = size;
        }
    }

    /** What the folder's provider can do; the Android one is DocumentsContract, the tests' one is memory. */
    interface Docs<D> {
        List<Item<D>> children(D folder) throws IOException;
        byte[] read(D file, int max) throws IOException;
    }

    /** One game file found: its path below the folder (forward slashes), its size and its document. */
    static final class Found<D> {
        final String path;
        final long size;
        final D doc;

        Found(String path, long size, D doc) {
            this.path = path;
            this.size = size;
            this.doc = doc;
        }
    }

    /** One file or folder name with no folder, drive or climb (apps/desktop/files.ts, safeFileName). */
    static boolean safeName(String name) {
        if (name == null || name.isEmpty() || name.length() > 180) {
            return false;
        }
        if (name.contains("..") || name.contains("/") || name.contains("\\") || name.indexOf('\0') >= 0) {
            return false;
        }
        return !(name.length() >= 2 && name.charAt(1) == ':' && Character.isLetter(name.charAt(0)));
    }

    /** The parts of a path below the folder ("Japan/Game.7z"), or null when one is not safe (safeRomPath). */
    static String[] safePath(String path) {
        if (path == null || path.isEmpty() || path.length() > PATH_MAX) {
            return null;
        }
        String[] parts = path.split("/", -1);
        if (parts.length > DEPTH_MAX + 1) {
            return null;
        }
        for (String part : parts) {
            if (!safeName(part)) {
                return null;
            }
        }
        return parts;
    }

    static boolean gameFile(String name) {
        String lower = name.toLowerCase(Locale.ROOT);
        for (String ending : GAME_ENDINGS) {
            if (lower.endsWith(ending)) {
                return true;
            }
        }
        return false;
    }

    /** The game files in the folder and the folders inside it, sorted by path. A folder that cannot be listed is left out. */
    static <D> List<Found<D>> list(Docs<D> docs, D root) throws IOException {
        List<Found<D>> out = new ArrayList<>();
        walk(docs, root, "", 0, out);
        Collections.sort(out, (a, b) -> a.path.compareTo(b.path));
        return out;
    }

    private static <D> void walk(Docs<D> docs, D folder, String prefix, int depth, List<Found<D>> out) throws IOException {
        List<Item<D>> kids;
        try {
            kids = docs.children(folder);
        } catch (IOException e) {
            if (depth == 0) {
                throw e;
            }
            return;
        }
        for (Item<D> kid : kids) {
            // A path too long to be read back (safePath) is not listed either.
            if (out.size() >= FILES_MAX || !safeName(kid.name) || prefix.length() + kid.name.length() > PATH_MAX) {
                continue;
            }
            if (kid.folder) {
                if (depth < DEPTH_MAX) {
                    walk(docs, kid.doc, prefix + kid.name + "/", depth + 1, out);
                }
            } else if (gameFile(kid.name) && kid.size != 0 && kid.size <= BYTES_MAX) {
                out.add(new Found<>(prefix + kid.name, Math.max(0, kid.size), kid.doc));
            }
        }
    }

    /** The listing as the page reads it: [{"name":"Japan/Game.7z","size":123}, ...]. */
    static <D> String listJson(List<Found<D>> found) {
        StringBuilder s = new StringBuilder("[");
        for (int i = 0; i < found.size(); i++) {
            Found<D> f = found.get(i);
            if (i > 0) {
                s.append(',');
            }
            s.append("{\"name\":\"").append(jsonText(f.path)).append("\",\"size\":").append(f.size).append('}');
        }
        return s.append(']').toString();
    }

    /** The document at `path` below the folder, found one name at a time; null when it is not there or not a game file. */
    static <D> D find(Docs<D> docs, D root, String path) throws IOException {
        String[] parts = safePath(path);
        if (parts == null || !gameFile(parts[parts.length - 1])) {
            return null;
        }
        D at = root;
        for (int i = 0; i < parts.length; i++) {
            boolean last = i == parts.length - 1;
            D next = null;
            for (Item<D> kid : docs.children(at)) {
                if (kid.name.equals(parts[i]) && kid.folder != last) {
                    next = kid.doc;
                    break;
                }
            }
            if (next == null) {
                return null;
            }
            at = next;
        }
        return at;
    }

    /** One file's bytes, by its path below the folder; null when the path is refused or the file is not there. */
    static <D> byte[] read(Docs<D> docs, D root, String path) throws IOException {
        D doc = find(docs, root, path);
        return doc == null ? null : docs.read(doc, BYTES_MAX);
    }

    private static String jsonText(String text) {
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '"' || c == '\\') {
                s.append('\\').append(c);
            } else if (c < 0x20) {
                s.append(String.format("\\u%04x", (int) c));
            } else {
                s.append(c);
            }
        }
        return s.toString();
    }
}
