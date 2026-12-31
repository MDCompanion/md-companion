// SPDX-License-Identifier: GPL-3.0-only
package app.mdcompanion.host;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;
import android.widget.Toast;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import javax.net.ssl.HttpsURLConnection;

/**
 * The system's part of an update: requests, the facts of a package, and Android's installer. The program decides what is
 * asked for and what is installed; it calls all but `stop` and `allow` on one background thread at a time.
 */
final class Updates {
    /** Milliseconds without an answer after which a connection counts as lost. */
    private static final int PATIENCE = 20_000;
    private static final int PART = 1 << 16;
    private static final int NONE = -1;

    private static Context context;
    private static volatile HttpsURLConnection connection;
    private static InputStream body;
    /** The session that Android asks the player about, or NONE. */
    private static volatile int waiting = NONE;
    private static final BlockingQueue<Integer> ANSWERS = new LinkedBlockingQueue<>();

    private Updates() {}

    static void use(Context activity) {
        context = activity.getApplicationContext();
    }

    /**
     * Id, version code, version name, and the certificates' SHA-256 with commas between them, each but the last followed by a
     * zero byte. An empty `file` stands for this app as it is installed.
     */
    static byte[] describe(byte[] file) throws Exception {
        PackageManager packages = context.getPackageManager();
        // Android 13 reads the certificates of a file only for the older of the two flags.
        int flags = PackageManager.GET_SIGNING_CERTIFICATES | PackageManager.GET_SIGNATURES;
        PackageInfo info = file.length == 0 ? packages.getPackageInfo(context.getPackageName(), flags)
            : packages.getPackageArchiveInfo(Files.text(file), flags);
        if (info == null || info.signingInfo == null) throw new IOException("not a signed app");
        Set<String> signers = new LinkedHashSet<>();
        for (Signature signer : info.signingInfo.getApkContentsSigners()) signers.add(sha256(signer.toByteArray()));
        if (!info.signingInfo.hasMultipleSigners()) {
            for (Signature signer : info.signingInfo.getSigningCertificateHistory()) signers.add(sha256(signer.toByteArray()));
        }
        return Files.bytes(info.packageName + "\0" + info.getLongVersionCode() + "\0" + info.versionName + "\0"
            + String.join(",", signers));
    }

    private static String sha256(byte[] bytes) throws GeneralSecurityException {
        return hex(MessageDigest.getInstance("SHA-256").digest(bytes));
    }

    private static String hex(byte[] bytes) {
        StringBuilder text = new StringBuilder();
        for (byte b : bytes) text.append(Character.forDigit(b >> 4 & 15, 16)).append(Character.forDigit(b & 15, 16));
        return text.toString();
    }

    /** The status of the answer and, after a zero byte, where it redirects to. */
    static byte[] get(byte[] address) throws IOException {
        disconnect();
        // The cast fails for any address that is not HTTPS.
        HttpsURLConnection asked = (HttpsURLConnection) new URL(Files.text(address)).openConnection();
        connection = asked;
        asked.setInstanceFollowRedirects(false);
        asked.setUseCaches(false);
        asked.setConnectTimeout(PATIENCE);
        asked.setReadTimeout(PATIENCE);
        // Android's own text names the version of the system and the model of the device.
        asked.setRequestProperty("User-Agent", "MDCompanion");
        asked.setRequestProperty("Accept", "*/*");
        asked.setRequestProperty("Accept-Encoding", "identity");
        int status = asked.getResponseCode();
        body = status == 200 ? asked.getInputStream() : null;
        String location = asked.getHeaderField("Location");
        return Files.bytes(status + "\0" + (location == null ? "" : location));
    }

    static byte[] more() throws IOException {
        if (body == null) throw new IOException("no answer to read");
        byte[] part = new byte[PART];
        int count = body.read(part);
        return Arrays.copyOf(part, Math.max(count, 0));
    }

    private static void disconnect() {
        HttpsURLConnection last = connection;
        connection = null;
        if (last != null) last.disconnect();
    }

    static byte[] digest(byte[] file) throws Exception {
        try (InputStream in = new FileInputStream(Files.text(file))) {
            return Files.bytes(copy(in, null));
        }
    }

    /** Copies everything, if `out` is not null, and returns the SHA-256 of what was read. */
    private static String copy(InputStream in, OutputStream out) throws IOException, GeneralSecurityException {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] part = new byte[PART];
        for (int count = in.read(part); count >= 0; count = in.read(part)) {
            digest.update(part, 0, count);
            if (out != null) out.write(part, 0, count);
        }
        return hex(digest.digest());
    }

    static boolean allowed() {
        return context.getPackageManager().canRequestPackageInstalls();
    }

    /** On Android's main thread. */
    static void allow() {
        Uri app = Uri.fromParts("package", context.getPackageName(), null);
        if (MainActivity.show(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, app))) return;
        Toast.makeText(context, "Couldn't open Android settings. Check app install permissions.", Toast.LENGTH_LONG).show();
    }

    /** Waits for the player's answer. Returns a status of PackageInstaller. */
    static int install(byte[] file, byte[] digest) throws Exception {
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        File from = new File(Files.text(file));
        PackageInstaller.SessionParams params =
            new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        params.setSize(from.length());
        params.setInstallReason(PackageManager.INSTALL_REASON_USER);
        // Android 11 has no choice here: it always asks.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
        }
        ANSWERS.clear();
        int id = installer.createSession(params);
        waiting = id;
        boolean handedOver = false;
        try (PackageInstaller.Session session = installer.openSession(id)) {
            String written;
            try (InputStream in = new FileInputStream(from); OutputStream out = session.openWrite("app", 0, from.length())) {
                written = copy(in, out);
                session.fsync(out);
            }
            // The bytes that Android has now, not those that were checked before.
            if (!written.equals(Files.text(digest))) throw new IOException("the file has changed");
            // Android adds the result to this intent, so it must be mutable. Before Android 12 every one is.
            int mutable = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0;
            PendingIntent answer = PendingIntent.getBroadcast(context, 0, new Intent(context, UpdateAnswer.class),
                PendingIntent.FLAG_UPDATE_CURRENT | mutable);
            session.commit(answer.getIntentSender());
            handedOver = true;
        } finally {
            if (!handedOver) {
                waiting = NONE;
                abandon(installer, id);
            }
        }
        int status = ANSWERS.take();
        waiting = NONE;
        return status;
    }

    /** On Android's main thread: a step of the installation, or its end. */
    static void answered(Intent answer) {
        int id = answer.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, NONE);
        // Otherwise the app was closed or updated meanwhile, and nothing waits any more.
        if (id == NONE || id != waiting) return;
        int status = answer.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent question = answer.getParcelableExtra(Intent.EXTRA_INTENT);
            if (question != null && MainActivity.show(question)) return;
            abandon(context.getPackageManager().getPackageInstaller(), id);
            status = PackageInstaller.STATUS_FAILURE;
        }
        ANSWERS.add(status);
    }

    /** Ends the request, and takes back every session, also one from before the app was closed. */
    static void stop() {
        disconnect();
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        for (PackageInstaller.SessionInfo session : installer.getMySessions()) abandon(installer, session.getSessionId());
        ANSWERS.add(PackageInstaller.STATUS_FAILURE_ABORTED);
    }

    private static void abandon(PackageInstaller installer, int id) {
        try {
            installer.abandonSession(id);
        } catch (RuntimeException e) {
            // It has ended by itself.
            Log.e("mdc", "the session was not taken back: " + e.getClass().getSimpleName());
        }
    }
}
