package app.mdcompanion;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The player's ROM folder (packages/standalone/androidroms.ts): one folder picked with Android's own
 * folder picker (ACTION_OPEN_DOCUMENT_TREE), read-only, so no storage permission is asked. Its access
 * is kept across restarts with takePersistableUriPermission, as for the saves folder (SavesFolder).
 * The page lists its game files by name and reads one file when a game is added or played; nothing
 * is copied, unpacked or kept by the app (RomTree).
 */
final class RomFolder {
    private static final String PREFS = "rom-folder";
    private static final String TREE = "tree";
    private static final int ACCESS = Intent.FLAG_GRANT_READ_URI_PERMISSION;
    private static RomFolder only;

    private final ContentResolver resolver;
    private final SharedPreferences prefs;
    private final Context app;
    /** The documents of the last listing, by path, so a read needs no walk; checked again on a miss. */
    private Map<String, Uri> listed = new HashMap<>();
    private Uri listedTree;

    private RomFolder(Context context) {
        app = context.getApplicationContext();
        resolver = app.getContentResolver();
        prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized RomFolder get(Context context) {
        if (only == null) {
            only = new RomFolder(context);
        }
        return only;
    }

    /** The picked folder, or null when none is picked or its access was taken back (in Android's settings). */
    Uri tree() {
        String kept = prefs.getString(TREE, null);
        if (kept == null) {
            return null;
        }
        Uri tree = Uri.parse(kept);
        for (UriPermission p : resolver.getPersistedUriPermissions()) {
            if (p.getUri().equals(tree) && p.isReadPermission()) {
                return tree;
            }
        }
        return null;
    }

    /** Keeps the picked folder's access and uses it from now on. False when Android refuses. */
    synchronized boolean use(Uri tree) {
        try {
            resolver.takePersistableUriPermission(tree, ACCESS);
        } catch (RuntimeException e) {
            return false;
        }
        Uri before = tree();
        prefs.edit().putString(TREE, tree.toString()).apply();
        listed = new HashMap<>();
        listedTree = null;
        // The saves folder may be the same folder: its access is then left as it is.
        if (before != null && !before.equals(tree) && !before.equals(SavesFolder.get(app).tree())) {
            try {
                resolver.releasePersistableUriPermission(before, ACCESS);
            } catch (RuntimeException e) {
                // already gone
            }
        }
        return true;
    }

    /** The folder's name for the page, or "" when there is none. */
    String name() {
        Uri tree = tree();
        if (tree == null) {
            return "";
        }
        try (Cursor c = resolver.query(root(tree), new String[] { Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
            String name = c != null && c.moveToFirst() ? c.getString(0) : null;
            return name == null || name.isEmpty() ? "ROM folder" : name;
        } catch (RuntimeException e) {
            return "ROM folder";
        }
    }

    private static Uri root(Uri tree) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
    }

    /** The folder's game files as the page reads them (RomTree.listJson), or null when there is no folder. */
    synchronized String listJson() {
        Uri tree = tree();
        if (tree == null) {
            return null;
        }
        try {
            List<RomTree.Found<Uri>> found = RomTree.list(new Docs(tree), root(tree));
            Map<String, Uri> byPath = new HashMap<>();
            for (RomTree.Found<Uri> f : found) {
                byPath.put(f.path, f.doc);
            }
            listed = byPath;
            listedTree = tree;
            return RomTree.listJson(found);
        } catch (IOException | RuntimeException e) {
            return null;
        }
    }

    /** One game file's bytes, by its path below the folder, or null. */
    synchronized byte[] read(String path) {
        Uri tree = tree();
        if (tree == null || RomTree.safePath(path) == null || !RomTree.gameFile(path)) {
            return null;
        }
        Docs docs = new Docs(tree);
        Uri known = tree.equals(listedTree) ? listed.get(path) : null;
        if (known != null) {
            try {
                return docs.read(known, RomTree.BYTES_MAX);
            } catch (IOException | RuntimeException e) {
                // moved or renamed since the listing: looked up again below
            }
        }
        try {
            return RomTree.read(docs, root(tree), path);
        } catch (IOException | RuntimeException e) {
            return null;
        }
    }

    private final class Docs implements RomTree.Docs<Uri> {
        private final Uri tree;

        Docs(Uri tree) {
            this.tree = tree;
        }

        @Override
        public List<RomTree.Item<Uri>> children(Uri folder) throws IOException {
            Uri list = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(folder));
            String[] columns = {
                Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE,
            };
            List<RomTree.Item<Uri>> out = new ArrayList<>();
            try (Cursor c = resolver.query(list, columns, null, null, null)) {
                if (c == null) {
                    throw new IOException("the folder could not be listed");
                }
                while (c.moveToNext()) {
                    String id = c.getString(0);
                    String name = c.getString(1);
                    if (id == null || name == null) {
                        continue;
                    }
                    long size = c.isNull(3) ? -1 : c.getLong(3);
                    out.add(new RomTree.Item<>(DocumentsContract.buildDocumentUriUsingTree(tree, id), name,
                        Document.MIME_TYPE_DIR.equals(c.getString(2)), size));
                }
            }
            return out;
        }

        @Override
        public byte[] read(Uri file, int max) throws IOException {
            try (InputStream in = resolver.openInputStream(file)) {
                if (in == null) {
                    throw new IOException("unreadable");
                }
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    if (out.size() > max) {
                        throw new IOException("too big");
                    }
                }
                return out.toByteArray();
            }
        }
    }
}
