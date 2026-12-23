package app.mdcompanion;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * The saves folder's layout and its writes, with no Android in it (run off the device by
 * apps/android/test/savestree.test.ts). The layout is the PC program's Saves folder: `save/<game>/...`,
 * `companion/<game>/...` and `records.json`. Nothing outside those is ever read or written, and
 * nothing is ever deleted but the older copy of a file being replaced.
 *
 * Android's storage framework cannot rename one document over another: a rename onto a name in use
 * gets a new name ("state0.bin (1)"), as FileSystemProvider.renameDocument builds it with
 * FileUtils.buildUniqueFile (Android source, frameworks/base). So a file is replaced by writing
 * `<name>.partial` in full, then removing the old `<name>`, then renaming the temporary one, and the
 * name is checked afterwards. A sync app never sees half a file under the real name.
 */
final class SavesTree {
    static final String RECORDS = "records.json";
    static final String PARTIAL = ".partial";
    /** The page's own cap on one stored file (apps/desktop/files.ts, STORE_BYTES_MAX). */
    static final int BYTES_MAX = 8 * 1024 * 1024;
    private static final int DEPTH_MAX = 6;

    private SavesTree() {}

    static final class Item<D> {
        final D doc;
        final String name;
        final boolean folder;
        /** ms since 1970, 0 when the provider does not say. */
        final long modified;

        Item(D doc, String name, boolean folder, long modified) {
            this.doc = doc;
            this.name = name;
            this.folder = folder;
            this.modified = modified;
        }
    }

    /** What the folder's provider can do; the Android one is DocumentsContract, the tests' one is memory. */
    interface Docs<D> {
        List<Item<D>> children(D folder) throws IOException;
        D makeFolder(D parent, String name) throws IOException;
        D makeFile(D parent, String name) throws IOException;
        byte[] read(D file, int max) throws IOException;
        void write(D file, byte[] bytes) throws IOException;
        void remove(D file) throws IOException;
        /** Renames and returns the renamed document (its id may change). */
        D rename(D file, String name) throws IOException;
        String nameOf(D doc) throws IOException;
        Map<String, String> pending();
        void pending(String key, String marker) throws IOException;
    }

    static final class Found {
        final String key;
        final long modified;

        Found(String key, long modified) {
            this.key = key;
            this.modified = modified;
        }
    }

    /**
     * A key the folder may hold: `records.json`, or a key under `save/` or `companion/` with no
     * climb, drive, backslash or empty part (the page's keptKey and the PC's safeKey).
     */
    static boolean safeKey(String key) {
        if (key == null) {
            return false;
        }
        if (RECORDS.equals(key)) {
            return true;
        }
        if (key.isEmpty() || key.length() > 240) {
            return false;
        }
        if (!key.startsWith("save/") && !key.startsWith("companion/")) {
            return false;
        }
        if (key.contains("\\") || key.contains("..") || key.contains(":") || key.indexOf('\0') >= 0) {
            return false;
        }
        for (String part : key.split("/", -1)) {
            if (part.isEmpty() || part.equals(".") || part.endsWith(PARTIAL)) {
                return false;
            }
        }
        return true;
    }

    private static <D> Item<D> child(Docs<D> docs, D parent, String name) throws IOException {
        for (Item<D> item : docs.children(parent)) {
            if (item.name.equals(name)) {
                return item;
            }
        }
        return null;
    }

    /** The file of `key` under `root`, or null when it is not there (or the key is refused). */
    static <D> D find(Docs<D> docs, D root, String key) throws IOException {
        if (!safeKey(key)) {
            return null;
        }
        String[] parts = key.split("/");
        D at = root;
        for (int i = 0; i < parts.length; i++) {
            Item<D> item = child(docs, at, parts[i]);
            boolean last = i == parts.length - 1;
            if (item == null || item.folder == last) {
                return null;
            }
            at = item.doc;
        }
        return at;
    }

    /** The bytes of `key`, or null. */
    static <D> byte[] read(Docs<D> docs, D root, String key) throws IOException {
        D file = find(docs, root, key);
        return file == null ? null : docs.read(file, BYTES_MAX);
    }

    private static String fingerprint(String key, byte[] bytes) {
        try {
            byte[] hash = java.security.MessageDigest.getInstance("SHA-256").digest(bytes);
            return java.util.Base64.getEncoder().encodeToString(hash) + ":" + key;
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    // Only a fully flushed file with our private completion marker can survive the remove/rename gap.
    private static <D> void recover(Docs<D> docs, D root, String key, String marker) throws IOException {
        if (marker == null) return;
        if (safeKey(key)) {
            int slash = key.lastIndexOf('/');
            D parent = root;
            for (String part : key.substring(0, slash + 1).split("/")) {
                if (part.isEmpty()) continue;
                Item<D> child = child(docs, parent, part);
                if (child == null || !child.folder) {
                    docs.pending(key, null);
                    return;
                }
                parent = child.doc;
            }
            String name = key.substring(slash + 1);
            Item<D> temp = child(docs, parent, name + PARTIAL);
            if (temp != null && !temp.folder && child(docs, parent, name) == null
                    && marker.equals(fingerprint(key, docs.read(temp.doc, BYTES_MAX)))) {
                D done = docs.rename(temp.doc, name);
                if (!name.equals(docs.nameOf(done))) throw new IOException("could not recover the save name");
            }
        }
        docs.pending(key, null);
    }

    /** Writes `key` by a temporary name and a rename, making its folders as needed. */
    static <D> void write(Docs<D> docs, D root, String key, byte[] bytes) throws IOException {
        if (!safeKey(key) || bytes == null || bytes.length > BYTES_MAX) {
            throw new IOException("refused");
        }
        recover(docs, root, key, docs.pending().get(key));
        String[] parts = key.split("/");
        D at = root;
        for (int i = 0; i < parts.length - 1; i++) {
            Item<D> item = child(docs, at, parts[i]);
            if (item != null && !item.folder) {
                throw new IOException("a file stands where a folder goes");
            }
            at = item != null ? item.doc : docs.makeFolder(at, parts[i]);
        }
        String name = parts[parts.length - 1];
        String tempName = name + PARTIAL;
        // A temporary file left by a write that never ended is used again, not made a second time.
        Item<D> left = child(docs, at, tempName);
        D temp = left != null && !left.folder ? left.doc : docs.makeFile(at, tempName);
        if (!tempName.equals(docs.nameOf(temp))) {
            throw new IOException("the folder named the file " + docs.nameOf(temp));
        }
        docs.write(temp, bytes);
        docs.pending(key, fingerprint(key, bytes));
        Item<D> old = child(docs, at, name);
        if (old != null) {
            if (old.folder) {
                throw new IOException("a folder stands where the file goes");
            }
            docs.remove(old.doc);
        }
        D done = docs.rename(temp, name);
        if (!name.equals(docs.nameOf(done))) {
            throw new IOException("the folder named the file " + docs.nameOf(done));
        }
        docs.pending(key, null);
    }

    /** Every file under `save/` and `companion/`, and `records.json`; temporary files and unsafe names left out. */
    static <D> List<Found> list(Docs<D> docs, D root) throws IOException {
        for (Map.Entry<String, String> entry : docs.pending().entrySet()) {
            try {
                recover(docs, root, entry.getKey(), entry.getValue());
            } catch (IOException | RuntimeException e) {
                // Keep the marker for the next attempt. Other games can still sync.
            }
        }
        List<Found> out = new ArrayList<>();
        for (Item<D> item : docs.children(root)) {
            if (item.folder && (item.name.equals("save") || item.name.equals("companion"))) {
                walk(docs, item.doc, item.name, 0, out);
            } else if (!item.folder && item.name.equals(RECORDS)) {
                out.add(new Found(RECORDS, item.modified));
            }
        }
        return out;
    }

    private static <D> void walk(Docs<D> docs, D folder, String prefix, int depth, List<Found> out) throws IOException {
        if (depth > DEPTH_MAX) {
            return;
        }
        for (Item<D> item : docs.children(folder)) {
            String key = prefix + "/" + item.name;
            if (item.folder) {
                walk(docs, item.doc, key, depth + 1, out);
            } else if (safeKey(key)) {
                out.add(new Found(key, item.modified));
            }
        }
    }

    /** The list as the page reads it: `[{"key":"save/g/state0.bin","savedAt":123}]`. */
    static String listJson(List<Found> found) {
        StringBuilder s = new StringBuilder("[");
        for (int i = 0; i < found.size(); i++) {
            Found f = found.get(i);
            if (i > 0) {
                s.append(',');
            }
            s.append("{\"key\":\"").append(jsonText(f.key)).append("\",\"savedAt\":").append(Math.max(0, f.modified)).append('}');
        }
        return s.append(']').toString();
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
