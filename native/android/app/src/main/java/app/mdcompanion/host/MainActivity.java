// SPDX-License-Identifier: GPL-3.0-only
package app.mdcompanion.host;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.ActivityOptions;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.hardware.display.DisplayManager;
import android.hardware.input.InputManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Log;
import android.view.Display;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.File;
import java.io.IOException;
import java.util.Collections;

/**
 * Forwards to the program what only Java can receive: screens, touches, controllers, the pickers for files and folders,
 * and the activity's lifecycle. The program itself outlives this activity.
 */
public final class MainActivity extends Activity implements InputManager.InputDeviceListener {
    private static final String MOVED = "moved";
    /** Intent extra: the name of a file in the program's folder. */
    private static final String ROM = "rom";
    /** Added to the program's tag in the request code, to tell the result for a folder from that for a file. */
    private static final int FOLDER = 1 << 16;
    private static final int FOLDER_TO_WRITE = 2 << 16;
    /** `KEY_BACK`, the Linux scan code of a real Back button. */
    private static final int BACK_BUTTON = 158;

    /** The current activity. */
    private static MainActivity here;
    // What the program asked for. It asks when it starts, which can be before there is an activity.
    static boolean secondWanted = true;
    static boolean sixty = true;
    private static boolean keepOn;
    private static boolean playing;

    private SecondScreen second;
    private Typing typing;
    private AudioManager audio;
    private final AudioFocusRequest focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
        .setOnAudioFocusChangeListener(change -> {
            if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) Native.interrupted();
        }).build();
    /** The headphones were unplugged: a game must not go on through the loudspeaker. */
    private final BroadcastReceiver unplugged = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            Native.interrupted();
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Files.use(this);
        Updates.use(this);
        Stopped.use(this);
        DisplayManager displays = getSystemService(DisplayManager.class);
        float[] screens = SecondScreen.list(displays, Collections.emptySet());
        int own = getDisplay() == null ? Display.DEFAULT_DISPLAY : getDisplay().getDisplayId();
        File files = getExternalFilesDir(null);
        Native.begin(Files.bytes(getFilesDir().getPath()), files == null ? null : Files.bytes(files.getPath()), Files.bytes(Build.MODEL),
            Files.bytes("Android " + Build.VERSION.RELEASE), Files.bytes(version()), screens, own);
        int larger = Native.larger(screens, own);
        // The permission to read the file ends with this activity: before a move to another screen it is read at once.
        if (state == null) opened(getIntent(), larger >= 0);
        if (state == null && moveTo(larger)) return;

        // Nothing is drawn before the saves of the versions up to 0.70 are copied, which can take some seconds.
        boolean bringing = new File(getDataDir(), "app_webview/Default").isDirectory() && !new File(getFilesDir(), "own/brought-over.kept1").exists();
        if (state == null && bringing) Toast.makeText(this, "Transferring saves from the previous version...", Toast.LENGTH_LONG).show();

        here = this;
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        audio = getSystemService(AudioManager.class);
        registerReceiver(unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        getSystemService(InputManager.class).registerInputDeviceListener(this, null);
        for (int id : InputDevice.getDeviceIds()) onInputDeviceAdded(id);
        second = new SecondScreen(this);
        typing = new Typing(this);
        FrameLayout all = new FrameLayout(this);
        all.addView(new Panel(this, Panel.MAIN));
        all.addView(typing, 1, 1);
        setContentView(all);
        // The keyboard covers the picture instead of resizing it, and the text field learns when the keyboard goes.
        getWindow().setDecorFitsSystemWindows(false);
        // Many controllers report the D-pad as motion events, which are otherwise batched until the next vsync.
        getWindow().getDecorView().requestUnbufferedDispatch(InputDevice.SOURCE_CLASS_JOYSTICK);
        follow();
    }

    private String version() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    /**
     * If the app was opened on the smaller of two screens, restarts it on the larger one, which is for the game. True if
     * it did.
     */
    private boolean moveTo(int display) {
        if (display < 0 || getIntent().getBooleanExtra(MOVED, false)) return false;
        Intent again = new Intent(this, MainActivity.class).putExtra(MOVED, true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (!getSystemService(ActivityManager.class).isActivityStartAllowedOnDisplay(this, display, again)) return false;
        // The task is finished first, because starting a singleTask activity only brings a running task to the front.
        finishAndRemoveTask();
        startActivity(again, ActivityOptions.makeBasic().setLaunchDisplayId(display).toBundle());
        return true;
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (second != null) second.start();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (second != null) Native.awake(true);
    }

    @Override
    protected void onPause() {
        if (second != null) {
            Native.letGo();
            Native.awake(false);
        }
        super.onPause();
    }

    @Override
    protected void onStop() {
        if (second != null) second.stop();
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        if (second != null) {
            getSystemService(InputManager.class).unregisterInputDeviceListener(this);
            unregisterReceiver(unplugged);
            audio.abandonAudioFocusRequest(focus);
        }
        if (here == this) here = null;
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (second == null) return;
        if (focused) Panel.hideBars(getWindow());
        // Also when the focus is back. The window on the second screen never takes it, so a touch there changes nothing.
        Native.letGo();
        moved();
    }

    @Override
    public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        if (second != null) moved();
    }

    /** The activity may be on another screen now. */
    private void moved() {
        Panel.refresh(getWindow(), getDisplay(), sixty);
        second.update();
    }

    static void asked(int what, int number, String first, String more) {
        switch (what) {
            case Native.SECOND_SCREEN: secondWanted = number != 0; break;
            case Native.SIXTY: sixty = number != 0; break;
            case Native.KEEP_ON: keepOn = number != 0; break;
            case Native.PLAYING: playing = number != 0; break;
            case Native.FORGET: Files.forget(first); return;
            default:
                if (here != null) here.does(what, number, first, more);
                return;
        }
        if (here != null) here.follow();
    }

    /** Opens a page of the system's over the app. False if there is none, or the app is not open. */
    static boolean show(Intent page) {
        if (here == null) return false;
        try {
            here.startActivity(page);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            Log.e("mdc", "the page was not opened: " + e.getClass().getSimpleName());
            return false;
        }
    }

    private boolean focusHeld;

    private void follow() {
        // This flag on one window keeps every screen on.
        int flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
        getWindow().setFlags(keepOn ? flag : 0, flag);
        if (playing != focusHeld) {
            focusHeld = playing;
            if (playing) audio.requestAudioFocus(focus);
            else audio.abandonAudioFocusRequest(focus);
        }
        moved();
    }

    private void does(int what, int tag, String name, String kind) {
        switch (what) {
            case Native.PICK_FOLDER: pick(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), tag, FOLDER); break;
            case Native.PICK_FOLDER_TO_WRITE: pick(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), tag, FOLDER_TO_WRITE); break;
            // ROM files have no MIME type of their own, so a narrower filter would hide some.
            case Native.PICK_FILE:
                pick(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), tag, 0);
                break;
            case Native.SAVE_AS:
                pick(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(kind)
                    .putExtra(Intent.EXTRA_TITLE, name), tag, 0);
                break;
            case Native.TYPE: typing.open(name); break;
            case Native.TYPE_NO_MORE:
                typing.close();
                Panel.hideBars(getWindow());
                break;
            case Native.QUIT: finishAndRemoveTask(); break;
            default: break;
        }
    }

    private void pick(Intent intent, int tag, int kind) {
        try {
            startActivityForResult(intent, tag | kind);
        } catch (ActivityNotFoundException e) {
            Log.e("mdc", "this device has no file picker");
            Native.picked(tag, null);
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        int kind = request & (FOLDER | FOLDER_TO_WRITE);
        if (uri != null && kind != 0) {
            try {
                Files.keep(uri, kind == FOLDER_TO_WRITE);
            } catch (SecurityException e) {
                Log.e("mdc", "the access to the folder was not kept");
                Toast.makeText(this, "Couldn't keep access to that folder. Your previous selections are unchanged.", Toast.LENGTH_LONG).show();
                uri = null;
            }
        }
        Native.picked(request & 0xffff, uri == null ? null : Files.bytes(uri.toString()));
    }

    /** The app was started again, perhaps by another app with a ROM file. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        opened(intent, false);
    }

    private void opened(Intent intent, boolean atOnce) {
        // For tests from a computer: other apps must not choose what is played.
        boolean test = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        String rom = test ? intent.getStringExtra(ROM) : null;
        if (rom != null) Native.named(Files.bytes(rom));
        Uri uri = Intent.ACTION_VIEW.equals(intent.getAction()) ? intent.getData() : null;
        // A URI with another scheme could name one of the app's own files.
        if (uri == null || !"content".equals(uri.getScheme())) return;
        // Otherwise not on this thread: the app that offers the file may be slow to answer.
        if (atOnce) read(uri);
        else new Thread(() -> read(uri), "opened").start();
    }

    private void read(Uri uri) {
        String name = null;
        int file = -1;
        try (Cursor c = getContentResolver().query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (RuntimeException e) {
            Log.e("mdc", "the file has no name: " + e.getClass().getSimpleName());
        }
        try {
            file = Files.open(uri, false);
        } catch (IOException | RuntimeException e) {
            Log.e("mdc", "the file was not opened: " + e.getClass().getSimpleName());
        }
        if (name == null && uri.getLastPathSegment() != null) {
            // On Android's own storage this is the whole path, with the number of the card.
            name = uri.getLastPathSegment();
            name = name.substring(Math.max(name.lastIndexOf('/'), name.lastIndexOf(':')) + 1);
        }
        Native.opened(Files.bytes(name == null ? "" : name), file);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            // Some handhelds send B as Back too, or Android turns it into Back. Only a real button or gesture counts.
            boolean fromPad = event.isFromSource(InputDevice.SOURCE_GAMEPAD) || event.isFromSource(InputDevice.SOURCE_JOYSTICK);
            boolean fallback = (event.getFlags() & KeyEvent.FLAG_FALLBACK) != 0;
            boolean released = event.getAction() == KeyEvent.ACTION_UP && !event.isCanceled();
            if (released && !fallback && (!fromPad || event.getScanCode() == BACK_BUTTON)) Native.back();
            return true;
        }
        boolean down = event.getAction() == KeyEvent.ACTION_DOWN;
        if (!isTyped(event)) {
            return Native.key(event.getDeviceId(), event.getKeyCode(), down, event.getRepeatCount() > 0) || super.dispatchKeyEvent(event);
        }
        if (typing != null && typing.isOpen()) {
            if (event.getKeyCode() != KeyEvent.KEYCODE_ESCAPE) return super.dispatchKeyEvent(event);
            if (down) typing.done();
            return true;
        }
        boolean alone = !event.isCtrlPressed() && !event.isAltPressed() && !event.isMetaPressed();
        return Native.letter(event.getKeyCode(), event.getUnicodeChar(), down, alone, event.getRepeatCount() > 0)
            || super.dispatchKeyEvent(event);
    }

    /**
     * Whether a key comes from a keyboard. The event is checked as well as the device: some controllers also report as
     * keyboards, and other apps send the buttons of a controller from a keyboard device.
     */
    private static boolean isTyped(KeyEvent event) {
        InputDevice device = event.getDevice();
        boolean button = event.isFromSource(InputDevice.SOURCE_GAMEPAD) || event.isFromSource(InputDevice.SOURCE_JOYSTICK)
            || KeyEvent.isGamepadButton(event.getKeyCode());
        return !button && device != null && device.getKeyboardType() == InputDevice.KEYBOARD_TYPE_ALPHABETIC && !isController(device);
    }

    private static boolean isController(InputDevice device) {
        return device.supportsSource(InputDevice.SOURCE_GAMEPAD) || device.supportsSource(InputDevice.SOURCE_JOYSTICK);
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent e) {
        if (!e.isFromSource(InputDevice.SOURCE_JOYSTICK) || e.getActionMasked() != MotionEvent.ACTION_MOVE) {
            return super.dispatchGenericMotionEvent(e);
        }
        Native.axes(e.getDeviceId(), e.getAxisValue(MotionEvent.AXIS_X), e.getAxisValue(MotionEvent.AXIS_Y),
            e.getAxisValue(MotionEvent.AXIS_Z), e.getAxisValue(MotionEvent.AXIS_RZ),
            e.getAxisValue(MotionEvent.AXIS_HAT_X), e.getAxisValue(MotionEvent.AXIS_HAT_Y),
            Math.max(e.getAxisValue(MotionEvent.AXIS_LTRIGGER), e.getAxisValue(MotionEvent.AXIS_BRAKE)),
            Math.max(e.getAxisValue(MotionEvent.AXIS_RTRIGGER), e.getAxisValue(MotionEvent.AXIS_GAS)));
        return true;
    }

    @Override
    public void onInputDeviceRemoved(int id) {
        Native.gone(id);
    }

    @Override
    public void onInputDeviceAdded(int id) {
        InputDevice device = InputDevice.getDevice(id);
        if (device != null && !device.isVirtual() && isController(device)) Native.controller(id, Files.bytes(device.getName()));
    }

    @Override
    public void onInputDeviceChanged(int id) {
        onInputDeviceAdded(id);
    }
}
