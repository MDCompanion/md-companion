package app.mdcompanion;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** Off-device checks for RomTree (run by apps/android/test/romtree.test.ts). */
public final class RomTreeTest {
    private static int checks;
    private static int reads;
    private static int lists;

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

    static final class Node {
        final String name;
        final boolean folder;
        final byte[] bytes;
        final long size;
        final List<Node> kids = new ArrayList<>();
        boolean unreadable;

        Node(String name, boolean folder, byte[] bytes, long size) {
            this.name = name;
            this.folder = folder;
            this.bytes = bytes;
            this.size = size;
        }

        Node add(Node kid) {
            kids.add(kid);
            return kid;
        }
    }

    static Node dir(String name) {
        return new Node(name, true, null, -1);
    }

    static Node file(String name, String text) {
        byte[] b = text.getBytes(StandardCharsets.UTF_8);
        return new Node(name, false, b, b.length);
    }

    static final class Memory implements RomTree.Docs<Node> {
        @Override
        public List<RomTree.Item<Node>> children(Node folder) throws IOException {
            lists++;
            if (folder.unreadable) {
                throw new IOException("unreadable");
            }
            List<RomTree.Item<Node>> out = new ArrayList<>();
            for (Node k : folder.kids) {
                out.add(new RomTree.Item<>(k, k.name, k.folder, k.size));
            }
            return out;
        }

        @Override
        public byte[] read(Node file, int max) throws IOException {
            reads++;
            if (file.bytes.length > max) {
                throw new IOException("too big");
            }
            return file.bytes;
        }
    }

    public static void main(String[] args) throws Exception {
        Memory docs = new Memory();
        Node root = dir("Megadrive");
        root.add(file("Sonic.7z", "seven"));
        root.add(file("Alpha.gen", "alpha"));
        root.add(file("readme.txt", "words"));
        root.add(file("Empty.bin", ""));
        root.add(new Node("Huge.zip", false, new byte[0], RomTree.BYTES_MAX + 1L));
        root.add(new Node("Unsized.md", false, "un".getBytes(StandardCharsets.UTF_8), -1));
        Node japan = root.add(dir("Japan"));
        japan.add(file("Beta \"J\".ZIP", "beta"));
        root.add(dir("Locked")).unreadable = true;
        Node deep = root;
        for (int i = 0; i < RomTree.DEPTH_MAX + 1; i++) {
            deep = deep.add(dir("d" + i));
        }
        deep.add(file("TooDeep.gen", "deep"));

        List<RomTree.Found<Node>> found = RomTree.list(docs, root);
        List<String> paths = new ArrayList<>();
        for (RomTree.Found<Node> f : found) {
            paths.add(f.path);
        }
        eq(paths.toString(), "[Alpha.gen, Japan/Beta \"J\".ZIP, Sonic.7z, Unsized.md]",
            "game files only, sorted, sub-folders walked, empty, too large, too deep and unreadable left out");
        eq(reads, 0, "listing opens no file");
        eq(RomTree.listJson(found),
            "[{\"name\":\"Alpha.gen\",\"size\":5},{\"name\":\"Japan/Beta \\\"J\\\".ZIP\",\"size\":4},"
                + "{\"name\":\"Sonic.7z\",\"size\":5},{\"name\":\"Unsized.md\",\"size\":0}]",
            "the listing as JSON");

        eq(new String(RomTree.read(docs, root, "Japan/Beta \"J\".ZIP"), StandardCharsets.UTF_8), "beta", "a file in a folder is read by its path");
        eq(reads, 1, "one read for one file");
        ok(RomTree.read(docs, root, "readme.txt") == null, "a file that is not a game file is never read");
        ok(RomTree.read(docs, root, "Japan") == null, "a folder is not a file");
        ok(RomTree.read(docs, root, "Missing.gen") == null, "a missing file is null");
        String[] refused = { "../Alpha.gen", "Japan/../Alpha.gen", "/Alpha.gen", "Japan//Beta.zip", "C:/x.gen", "a\\b.gen", "", "x/" };
        for (String path : refused) {
            ok(RomTree.safePath(path) == null, "refused path " + path);
            ok(RomTree.read(docs, root, path) == null, "nothing read for " + path);
        }
        eq(reads, 1, "no refused path was read");

        Node broken = dir("Gone");
        broken.unreadable = true;
        try {
            RomTree.list(docs, broken);
            throw new AssertionError("an unreadable ROM folder must fail the listing");
        } catch (IOException expected) {
            checks++;
        }
        // The path length limit is the same for listing and reading: 600 characters listed and read, 601 neither.
        Node longRoot = dir("Long");
        String name170 = "n".repeat(170);
        Node at = longRoot;
        for (int i = 0; i < 3; i++) {
            at = at.add(dir(name170.substring(0, 169) + i));
        }
        // three folders of 170 characters with their slashes: 513; a file of 87 characters makes 600.
        at.add(file("f".repeat(83) + ".gen", "fits"));
        at.add(file("f".repeat(84) + ".gen", "over"));
        List<RomTree.Found<Node>> longFound = RomTree.list(docs, longRoot);
        eq(longFound.size(), 1, "only the path of 600 characters is listed");
        eq(longFound.get(0).path.length(), 600, "the listed path is 600 characters");
        eq(new String(RomTree.read(docs, longRoot, longFound.get(0).path), StandardCharsets.UTF_8), "fits", "and it is read back");
        ok(RomTree.read(docs, longRoot, longFound.get(0).path.replace(".gen", "f.gen")) == null, "601 characters are not read");
        ok(lists > 0, "listing asks the provider");
        System.out.println("ok " + checks + " checks");
    }
}
