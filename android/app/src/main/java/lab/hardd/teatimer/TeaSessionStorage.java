package lab.hardd.teatimer;

import android.Manifest;
import android.media.AudioManager;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONObject;

@CapacitorPlugin(name = "TeaSessionStorage", permissions = {
    @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public class TeaSessionStorage extends Plugin {
    private static final int VOLUME_STREAM = AudioManager.STREAM_NOTIFICATION;
    private static final int MAX_VOLUME_LEVEL = 5;

    @PluginMethod
    public void read(PluginCall call) {
        TeaTimerAudio.prepare(getContext());
        String value = TeaTimerAlerts.restore(getContext());
        JSObject result = new JSObject();
        result.put("value", value == null ? JSONObject.NULL : value);
        call.resolve(result);
    }

    @PluginMethod
    public void write(PluginCall call) {
        String value = call.getString("value");
        if (value == null) {
            call.reject("Tea session snapshot is missing");
            return;
        }
        if (!TeaTimerAlerts.save(getContext(), value)) {
            call.reject("Could not save tea session");
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void requestAlerts(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED
            && !TeaTimerAlerts.preferences(getContext()).getBoolean("asked_notifications", false)) {
            TeaTimerAlerts.preferences(getContext()).edit().putBoolean("asked_notifications", true).apply();
            requestPermissionForAlias("notifications", call, "alertsPermissionResult");
        } else call.resolve();
    }

    @PermissionCallback
    private void alertsPermissionResult(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void setAlertLanguage(PluginCall call) {
        TeaTimerAlerts.setLanguage(getContext(), call.getString("language"));
        call.resolve();
    }

    @PluginMethod
    public void signal(PluginCall call) {
        TeaTimerAlerts.deliver(getContext(), call.getString("timerId"), call.getString("phase"), -1);
        call.resolve();
    }

    @PluginMethod
    public void preview(PluginCall call) {
        String token = call.getString("token");
        if (token == null) {
            call.reject("Preview token is missing");
            return;
        }
        TeaTimerAlerts.preview(getContext(), TimerSound.fromId(call.getString("soundId")), token, call::resolve);
    }

    @PluginMethod
    public void getAlertVolume(PluginCall call) {
        call.resolve(alertVolume(getContext().getSystemService(AudioManager.class)));
    }

    @PluginMethod
    public void setAlertVolume(PluginCall call) {
        Integer level = call.getInt("level");
        if (level == null || level < 1 || level > MAX_VOLUME_LEVEL) {
            call.reject("Alert volume level must be between 1 and 5");
            return;
        }
        AudioManager audio = getContext().getSystemService(AudioManager.class);
        int min = minimumAudibleVolume(audio);
        int max = audio.getStreamMaxVolume(VOLUME_STREAM);
        if (!audio.isVolumeFixed() && min < max) {
            int current = audio.getStreamVolume(VOLUME_STREAM);
            try {
                audio.setStreamVolume(VOLUME_STREAM, nextVolumeIndex(level, current, min, max), 0);
            } catch (SecurityException ignored) {
                // Keep the actual system volume when Android blocks a change.
            }
        }
        call.resolve(alertVolume(audio));
    }

    private static JSObject alertVolume(AudioManager audio) {
        int min = minimumAudibleVolume(audio);
        int max = audio.getStreamMaxVolume(VOLUME_STREAM);
        JSObject result = new JSObject();
        result.put("level", volumeLevel(audio.getStreamVolume(VOLUME_STREAM), min, max));
        result.put("adjustable", !audio.isVolumeFixed() && min < max);
        return result;
    }

    private static int minimumAudibleVolume(AudioManager audio) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? Math.max(1, audio.getStreamMinVolume(VOLUME_STREAM)) : 1;
    }

    static int volumeIndex(int level, int min, int max) {
        return max <= min ? max : min + Math.round((level - 1) * (max - min) / (float) (MAX_VOLUME_LEVEL - 1));
    }

    static int nextVolumeIndex(int level, int current, int min, int max) {
        int target = volumeIndex(level, min, max);
        if (target != current) return target;
        int direction = Integer.compare(level, volumeLevel(current, min, max));
        return Math.max(min, Math.min(current + direction, max));
    }

    static int volumeLevel(int index, int min, int max) {
        if (max <= min) return MAX_VOLUME_LEVEL;
        int audible = Math.max(min, Math.min(index, max));
        return 1 + Math.round((audible - min) * (MAX_VOLUME_LEVEL - 1) / (float) (max - min));
    }

    @PluginMethod
    public void stopPreview(PluginCall call) {
        String token = call.getString("token");
        if (token != null) TeaTimerAudio.stopPreview(token);
        call.resolve();
    }
}
