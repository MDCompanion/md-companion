package app.mdcompanion;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Off-device checks for SavesTree (run by apps/android/test/savestree.test.ts). */
public final class SavesTreeTest {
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

    /** A folder tree in memory that names clashes the way Android's file provider does ("name (1)"). */
    static final class Node {
        String name;
        final boolean folder;
        byte[] bytes = new byte[0];
        long modified;
        Node parent;
        final List<Node> kids = new ArrayList<>();

        Node(String name, boolean folder) {
            this.name = name;
            this.folder = folder;
        }
    }

    static final class MemoryDocs implements SavesTree.Docs<Node> {
        long clock = 1000;
        final List<String> done = new ArrayList<>();
        final java.util.Map<String,String> markers = new java.util.HashMap<>();
        boolean interruptRename;

        public java.util.Map<String,String> pending() { return new java.util.HashMap<>(markers); }
        public void pending(String key, String value) {
            if (value == null) markers.remove(key);
            else markers.put(key, value);
        }

        private static boolean taken(Node parent, String name) {
            for (Node k : parent.kids) {
                if (k.name.equals(name)) {
                    return true;
                }
            }
            return false;
        }

        private static String unique(Node parent, String name) {
            if (!taken(parent, name)) {
                return name;
            }
            int dot = name.lastIndexOf('.');
            String base = dot > 0 ? name.substring(0, dot) : name;
            String ext = dot > 0 ? name.substring(dot) : "";
            for (int n = 1; ; n++) {
                String next = base + " (" + n + ")" + ext;
                if (!taken(parent, next)) {
                    return next;
                }
            }
        }

        private Node add(Node parent, String name, boolean folder) {
            Node n = new Node(unique(parent, name), folder);
            n.parent = parent;
            n.modified = clock++;
            parent.kids.add(n);
            return n;
        }

        @Override
        public List<SavesTree.Item<Node>> children(Node folder) {
            List<SavesTree.Item<Node>> out = new ArrayList<>();
            for (Node k : folder.kids) {
                out.add(new SavesTree.Item<>(k, k.name, k.folder, k.modified));
            }
            return out;
        }

        @Override
        public Node makeFolder(Node parent, String name) {
            done.add("mkdir " + name);
            return add(parent, name, true);
        }

        @Override
        public Node makeFile(Node parent, String name) {
            done.add("create " + name);
            return add(parent, name, false);
        }

        @Override
        public byte[] read(Node file, int max) throws IOException {
            if (file.bytes.length > max) {
                throw new IOException("too big");
            }
            return file.bytes.clone();
        }

        @Override
        public void write(Node file, byte[] bytes) {
            done.add("write " + file.name);
            file.bytes = bytes.clone();
            file.modified = clock++;
        }

        @Override
        public void remove(Node file) {
            done.add("remove " + file.name);
            file.parent.kids.remove(file);
        }

        @Override
        public Node rename(Node file, String name) throws IOException {
            if (interruptRename && name.equals("state0.bin")) throw new IOException("interrupted");
            done.add("rename " + file.name + " -> " + name);
            file.parent.kids.remove(file);
            file.name = unique(file.parent, name);
            file.parent.kids.add(file);
            return file;
        }

        @Override
        public String nameOf(Node doc) {
            return doc.name;
        }
    }

    private static byte[] b(String s) {
        return s.getBytes(StandardCharsets.UTF_8);
    }

    private static String s(byte[] bytes) {
        return bytes == null ? null : new String(bytes, StandardCharsets.UTF_8);
    }

    public static void main(String[] args) throws IOException {
        // 1. Keys: the PC program's layout only, no climb.
        ok(SavesTree.safeKey("save/phantasy-star-4/state0.bin"), "a save");
        ok(SavesTree.safeKey("companion/starflight/automap.json"), "a companion record");
        ok(SavesTree.safeKey("records.json"), "records");
        for (String bad : new String[] { null, "", "log/g/run.jsonl", "meta/x", "rom/x.md", "save/../x", "save/a/../b",
                "save/a\\b", "save/c:/x", "save//x", "save/g/", "/save/g/x", "save/g/state0.bin.partial", "settings.json" }) {
            ok(!SavesTree.safeKey(bad), "refused: " + bad);
        }

        // 2. A first write makes the folders and the file by a temporary name and a rename.
        Node root = new Node("Saves", true);
        MemoryDocs docs = new MemoryDocs();
        SavesTree.write(docs, root, "save/g/state0.bin", b("one"));
        eq(docs.done.toString(), "[mkdir save, mkdir g, create state0.bin.partial, write state0.bin.partial, "
            + "rename state0.bin.partial -> state0.bin]", "first write");
        eq(s(SavesTree.read(docs, root, "save/g/state0.bin")), "one", "read back");

        // 3. Writing again replaces it: no "state0 (1).bin", no temporary file left.
        docs.done.clear();
        SavesTree.write(docs, root, "save/g/state0.bin", b("two"));
        eq(docs.done.toString(), "[create state0.bin.partial, write state0.bin.partial, remove state0.bin, "
            + "rename state0.bin.partial -> state0.bin]", "replace");
        Node g = root.kids.get(0).kids.get(0);
        eq(g.kids.size(), 1, "one file in the game's folder");
        eq(g.kids.get(0).name, "state0.bin", "its name");
        eq(s(SavesTree.read(docs, root, "save/g/state0.bin")), "two", "the new bytes");

        // 4. A temporary file left by a write that never ended is used again; listing never shows it.
        Node stale = docs.makeFile(g, "battery.bin.partial");
        stale.bytes = b("half");
        docs.done.clear();
        List<SavesTree.Found> found = SavesTree.list(docs, root);
        eq(found.size(), 1, "the half-written file is not listed");
        SavesTree.write(docs, root, "save/g/battery.bin", b("whole"));
        eq(docs.done.toString(), "[write battery.bin.partial, rename battery.bin.partial -> battery.bin]", "stale temp reused");
        eq(g.kids.size(), 2, "no second temporary file");

        // 5. Refused keys are neither written nor read; outside files are never listed.
        boolean refused = false;
        try {
            SavesTree.write(docs, root, "log/g/run.jsonl", b("x"));
        } catch (IOException e) {
            refused = true;
        }
        ok(refused, "a log is refused");
        refused = false;
        try {
            SavesTree.write(docs, root, "save/g/huge.bin", new byte[SavesTree.BYTES_MAX + 1]);
        } catch (IOException e) {
            refused = true;
        }
        ok(refused, "an oversized file is refused");
        Node other = docs.makeFolder(root, "Music");
        docs.makeFile(other, "song.mp3");
        docs.makeFile(root, "settings.json");
        Node st = docs.makeFolder(root, ".stfolder");
        docs.makeFile(st, "x");
        SavesTree.write(docs, root, "records.json", b("{}"));
        SavesTree.write(docs, root, "companion/g/map.json", b("{\"a\":1}"));
        eq(SavesTree.read(docs, root, "settings.json"), null, "settings.json is not read");
        found = SavesTree.list(docs, root);
        List<String> keys = new ArrayList<>();
        for (SavesTree.Found f : found) {
            keys.add(f.key);
            ok(f.modified > 0, "a time for " + f.key);
        }
        java.util.Collections.sort(keys);
        eq(keys, Arrays.asList("companion/g/map.json", "records.json", "save/g/battery.bin", "save/g/state0.bin"), "listed keys");
        eq(SavesTree.read(docs, root, "save/g/missing.bin"), null, "a missing file");
        eq(SavesTree.read(docs, root, "save/g"), null, "a folder is not a file");

        List<SavesTree.Found> odd = new ArrayList<>();
        odd.add(new SavesTree.Found("save/g/a\"b.bin", 5));
        odd.add(new SavesTree.Found("save/g/c.bin", -1));
        eq(SavesTree.listJson(odd), "[{\"key\":\"save/g/a\\\"b.bin\",\"savedAt\":5},{\"key\":\"save/g/c.bin\",\"savedAt\":0}]", "json");

        String slot = "save/g/state0.bin";
        docs.interruptRename = true;
        try {
            SavesTree.write(docs, root, slot, b("latest"));
            throw new AssertionError("rename must be interrupted");
        } catch (IOException expected) {
            ok(docs.pending().containsKey(slot), "completion recorded");
        }
        SavesTree.write(docs, root, "save/h/state1.bin", b("other"));
        SavesTree.list(docs, root);
        eq(s(SavesTree.read(docs, root, "save/h/state1.bin")), "other", "one blocked rename cannot block another game");
        ok(docs.pending().containsKey(slot), "a failed recovery keeps its marker");
        docs.interruptRename = false;
        SavesTree.list(docs, root);
        eq(s(SavesTree.read(docs, root, slot)), "latest", "a complete temporary save recovers on next sync");
        ok(docs.pending().isEmpty(), "repair consumed the marker");
        docs.interruptRename = true;
        try {
            SavesTree.write(docs, root, slot, b("next"));
            throw new AssertionError("rename must be interrupted");
        } catch (IOException expected) {
            for (Node item : g.kids) if (item.name.equals("state0.bin.partial")) item.bytes = b("torn");
        }
        docs.interruptRename = false;
        SavesTree.list(docs, root);
        eq(SavesTree.read(docs, root, slot), null, "never promote a changed partial");
        System.out.println("ok " + checks + " checks");
    }
}
