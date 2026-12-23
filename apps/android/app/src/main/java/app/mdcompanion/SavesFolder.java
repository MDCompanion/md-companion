package app.mdcompanion;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;

import java.io.ByteArrayOutputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The player's saves folder (packages/standalone/savesfolder.ts): one folder picked with Android's
 * own folder picker (ACTION_OPEN_DOCUMENT_TREE), so no storage permission is asked. Its access is
 * kept across restarts with takePersistableUriPermission, as Android's guide "Access documents and
 * other files from shared storage" describes. Files are laid out as the PC program's Saves folder
 * (SavesTree), so a sync app keeps the two in step.
 *
 * Every read and write goes through one background thread, in the order asked: the page's writes
 * are queued and return at once (the game never waits on the folder), and a read waits for the
 * writes queued before it.
 */
final class SavesFolder {
    private static final String PREFS = "saves-folder";
    private static final String TREE = "tree";
    private static final int ACCESS = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private static SavesFolder only;

    private final ContentResolver resolver;
    private final SharedPreferences prefs;
    private final Context app;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    private SavesFolder(Context context) {
        app = context.getApplicationContext();
        resolver = app.getContentResolver();
        prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized SavesFolder get(Context context) {
        if (only == null) {
            only = new SavesFolder(context);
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
            if (p.getUri().equals(tree) && p.isReadPermission() && p.isWritePermission()) {
                return tree;
            }
        }
        return null;
    }

    /** Keeps the picked folder's access and uses it from now on. False when Android refuses. */
    boolean use(Uri tree) {
        try {
            resolver.takePersistableUriPermission(tree, ACCESS);
        } catch (RuntimeException e) {
            return false;
        }
        Uri before = tree();
        prefs.edit().putString(TREE, tree.toString()).apply();
        if (before != null && !before.equals(tree)) {
            release(before);
        }
        return true;
    }

    /** Stops using the folder; its files stay where they are. */
    void forget() {
        Uri tree = tree();
        prefs.edit().remove(TREE).apply();
        if (tree != null) {
            release(tree);
        }
    }

    private void release(Uri tree) {
        // The ROM folder may be the same folder: its read access is then kept.
        boolean roms = tree.equals(RomFolder.get(app).tree());
        try {
            resolver.releasePersistableUriPermission(tree, roms ? Intent.FLAG_GRANT_WRITE_URI_PERMISSION : ACCESS);
        } catch (RuntimeException e) {
            // already gone
        }
    }

    /** The folder's name for the Saves page, or "" when there is none. */
    String name() {
        Uri tree = tree();
        if (tree == null) {
            return "";
        }
        try {
            String name = new Docs(tree).nameOf(root(tree));
            return name == null || name.isEmpty() ? "Saves folder" : name;
        } catch (IOException | RuntimeException e) {
            return "Saves folder";
        }
    }

    private static Uri root(Uri tree) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
    }

    /** The folder's files as the page reads them (SavesTree.listJson), or null when there is no folder. */
    String listJson() {
        final Uri tree = tree();
        if (tree == null) {
            return null;
        }
        try {
            return worker.submit(() -> SavesTree.listJson(SavesTree.list(new Docs(tree), root(tree)))).get();
        } catch (Exception e) {
            return null;
        }
    }

    /** One file's bytes, or null. */
    byte[] read(final String key) {
        final Uri tree = tree();
        if (tree == null || !SavesTree.safeKey(key)) {
            return null;
        }
        try {
            return worker.submit(() -> SavesTree.read(new Docs(tree), root(tree), key)).get();
        } catch (Exception e) {
            return null;
        }
    }

    /** Queues a write; false when there is no folder or the key or size is refused. */
    boolean queueWrite(final String key, final byte[] bytes) {
        final Uri tree = tree();
        if (tree == null || !SavesTree.safeKey(key) || bytes == null || bytes.length > SavesTree.BYTES_MAX) {
            return false;
        }
        worker.execute(() -> {
            try {
                SavesTree.write(new Docs(tree), root(tree), key, bytes);
            } catch (IOException | RuntimeException e) {
                // the folder is gone or full: the save is in the app, and the page's next sync sends it again
            }
        });
        return true;
    }

    private final class Docs implements SavesTree.Docs<Uri> {
        private final Uri tree;

        Docs(Uri tree) {
            this.tree = tree;
        }

        @Override
        public java.util.Map<String, String> pending() {
            String prefix = "pending:" + tree + "|";
            java.util.Map<String, String> pending = new java.util.HashMap<>();
            for (java.util.Map.Entry<String, ?> entry : prefs.getAll().entrySet()) {
                if (entry.getKey().startsWith(prefix) && entry.getValue() instanceof String) {
                    pending.put(entry.getKey().substring(prefix.length()), (String) entry.getValue());
                }
            }
            return pending;
        }

        @Override
        public void pending(String key, String marker) throws IOException {
            if (!prefs.edit().putString("pending:" + tree + "|" + key, marker).commit()) {
                throw new IOException("could not record pending save");
            }
        }

        @Override
        public List<SavesTree.Item<Uri>> children(Uri folder) throws IOException {
            Uri list = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(folder));
            String[] columns = {
                Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_LAST_MODIFIED,
            };
            List<SavesTree.Item<Uri>> out = new ArrayList<>();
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
                    long modified = c.isNull(3) ? 0 : c.getLong(3);
                    out.add(new SavesTree.Item<>(DocumentsContract.buildDocumentUriUsingTree(tree, id), name,
                        Document.MIME_TYPE_DIR.equals(c.getString(2)), modified));
                }
            }
            return out;
        }

        @Override
        public Uri makeFolder(Uri parent, String name) throws IOException {
            return made(DocumentsContract.createDocument(resolver, parent, Document.MIME_TYPE_DIR, name));
        }

        @Override
        public Uri makeFile(Uri parent, String name) throws IOException {
            // The plain type keeps the name as given: a typed one may have its extension changed.
            return made(DocumentsContract.createDocument(resolver, parent, "application/octet-stream", name));
        }

        private Uri made(Uri doc) throws IOException {
            if (doc == null) {
                throw new IOException("the folder did not make it");
            }
            return doc;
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

        @Override
        public void write(Uri file, byte[] bytes) throws IOException {
            ParcelFileDescriptor fd = resolver.openFileDescriptor(file, "wt");
            if (fd == null) {
                throw new IOException("unwritable");
            }
            try (FileOutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(fd)) {
                out.write(bytes);
                // On the storage before the rename, so a power cut never leaves an empty save in place of the old one.
                out.getFD().sync();
            }
        }

        @Override
        public void remove(Uri file) throws IOException {
            if (!DocumentsContract.deleteDocument(resolver, file)) {
                throw new IOException("the old copy could not be replaced");
            }
        }

        @Override
        public Uri rename(Uri file, String name) throws IOException {
            Uri renamed = DocumentsContract.renameDocument(resolver, file, name);
            return renamed != null ? renamed : file;
        }

        @Override
        public String nameOf(Uri doc) throws IOException {
            try (Cursor c = resolver.query(doc, new String[] { Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
                if (c == null || !c.moveToFirst()) {
                    throw new IOException("not found");
                }
                return c.getString(0);
            }
        }
    }
}
