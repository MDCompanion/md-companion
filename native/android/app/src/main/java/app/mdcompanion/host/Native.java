// SPDX-License-Identifier: GPL-3.0-only
package app.mdcompanion.host;

import android.os.Handler;
import android.os.Looper;
import android.view.Surface;

/**
 * The JNI interface to the program. The program handles these calls on its own thread. Only `surface` and `awake(false)`
 * wait for that. Strings are passed as UTF-8 bytes.
 */
final class Native {
    static {
        System.loadLibrary("mdcompanion");
    }

    // The codes for `ask`.
    static final int PICK_FOLDER = 0;
    static final int PICK_FOLDER_TO_WRITE = 1;
    static final int PICK_FILE = 2;
    static final int SAVE_AS = 3;
    static final int FORGET = 4;
    static final int SECOND_SCREEN = 5;
    static final int SIXTY = 6;
    static final int QUIT = 7;
    static final int PLAYING = 8;
    static final int KEEP_ON = 9;
    static final int TYPE = 10;
    static final int TYPE_NO_MORE = 11;

    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private Native() {}

    /**
     * Starts the program, on the first call only. `files` is a folder that a computer can access, or null; `screens` as for
     * `second`.
     */
    static native void begin(byte[] folder, byte[] files, byte[] model, byte[] system, byte[] version, float[] screens, int own);

    /**
     * The id of the second screen beside `own`, or -1. Seven values for each screen: id, width and height in pixels, dots per
     * inch across and down, density, and state (2 on, 1 asleep, 0 not usable).
     */
    static native int second(float[] screens, int own);

    /** The id of the larger screen on which the app should be restarted, or -1. */
    static native int larger(float[] screens, int own);

    /** Screen 0 is the game's, 1 the second; `display` holds the seven values of `second`. Null: the surface is gone. */
    static native void surface(int screen, Surface surface, int width, int height, float[] display);

    static native void awake(boolean on);

    /** `again`: a repeat of a key that is held. True if the key belongs to a controller. */
    static native boolean key(int device, int code, boolean down, boolean again);

    static native void axes(int device, float x, float y, float z, float rz, float hatX, float hatY, float left, float right);

    /** A controller was disconnected. */
    static native void gone(int device);

    /** A controller was connected or renamed. */
    static native void controller(int device, byte[] name);

    /** A key of a keyboard, with the character it types or 0. True if the program handles the key. */
    static native boolean letter(int code, int sign, boolean down, boolean alone, boolean again);

    /** The whole text in the field of `TYPE`; `done` once the keyboard is closed. */
    static native void typed(byte[] text, boolean done);

    /** Releases every button, and has the program wait until those that are really held are released. */
    static native void letGo();

    /** `what` as in MotionEvent: 0 down, 1 up, 2 move, 3 cancel. */
    static native void touch(int screen, int finger, int what, float x, float y);

    static native void back();

    static native void interrupted();

    static native void picked(int tag, byte[] place);

    /** `file` is a file descriptor that the program now owns, or -1 if the file could not be opened. */
    static native void opened(byte[] name, int file);

    /** The app was started with the name of a file. */
    static native void named(byte[] name);

    // Called by the program, on its threads.

    static void ask(int what, int number, byte[] first, byte[] second) {
        MAIN.post(() -> MainActivity.asked(what, number, Files.text(first), Files.text(second)));
    }

    static byte[] list(byte[] folder) throws Exception {
        return Files.list(folder);
    }

    static int open(byte[] file, boolean write) throws Exception {
        return Files.open(file, write);
    }

    static byte[] make(byte[] folder, byte[] name, boolean isFolder) throws Exception {
        return Files.make(folder, name, isFolder);
    }

    static byte[] rename(byte[] place, byte[] name) throws Exception {
        return Files.rename(place, name);
    }

    static boolean remove(byte[] place) throws Exception {
        return Files.remove(place);
    }

    static byte[] describe(byte[] file) throws Exception {
        return Updates.describe(file);
    }

    static byte[] get(byte[] address) throws Exception {
        return Updates.get(address);
    }

    static byte[] more() throws Exception {
        return Updates.more();
    }

    static byte[] digest(byte[] file) throws Exception {
        return Updates.digest(file);
    }

    static boolean allowed() {
        return Updates.allowed();
    }

    static void allow() {
        MAIN.post(Updates::allow);
    }

    static int install(byte[] file, byte[] digest) throws Exception {
        return Updates.install(file, digest);
    }

    static void stop() {
        Updates.stop();
    }

    static byte[] stopped(byte[] marker) throws Exception {
        return Stopped.last(marker);
    }
}
