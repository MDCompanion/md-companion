// SPDX-License-Identifier: GPL-3.0-only
package app.mdcompanion.host;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Android's installer answers here. Only the published app declares it, and no other app can send to it. */
public final class UpdateAnswer extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        Updates.answered(intent);
    }
}
