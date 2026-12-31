// SPDX-License-Identifier: GPL-3.0-only
package app.mdcompanion.host;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.os.SystemClock;
import java.io.ByteArrayOutputStream;
import java.util.List;

/** Android's own record of how the app ended last. Nothing else of it is read, and the app writes no file for it. */
final class Stopped {
    private static ActivityManager system;

    private Stopped() {}

    static void use(Context context) {
        system = context.getApplicationContext().getSystemService(ActivityManager.class);
    }

    /**
     * Android's reason, the time of the end and that of the device's last start in milliseconds since 1970, each followed by
     * a zero byte, and the marker that the ended process had set. Null without a record. Sets `marker` for this process.
     */
    static byte[] last(byte[] marker) throws Exception {
        List<ApplicationExitInfo> ends = system.getHistoricalProcessExitReasons(null, 0, 1);
        system.setProcessStateSummary(marker);
        if (ends.isEmpty()) return null;
        ApplicationExitInfo end = ends.get(0);
        long started = System.currentTimeMillis() - SystemClock.elapsedRealtime();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(Files.bytes(end.getReason() + "\0" + end.getTimestamp() + "\0" + started + "\0"));
        byte[] left = end.getProcessStateSummary();
        if (left != null) out.write(left);
        return out.toByteArray();
    }
}
