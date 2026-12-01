package lab.hardd.teatimer;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class TeaTimerAlertsTest {
    @Test
    public void retainedSoundChannelsAreStableAndRemovedOptionsUseTheShortGong() {
        assertEquals(TimerSound.GONG_CLEAR, TimerSound.fromId(null));
        assertEquals(TimerSound.DEFAULT, TimerSound.fromId("unknown"));
        assertEquals(TimerSound.GONG_CLEAR, TimerSound.fromId("default"));
        assertEquals(TimerSound.GONG_CLEAR, TimerSound.fromId("gong_soft"));
        assertEquals(TimerSound.SILENT, TimerSound.fromId("silent"));
        assertEquals("tea-timer-alerts-silent", TimerSound.SILENT.channelId());
        assertEquals(TimerSound.SILENT, TimerSound.SILENT.available(null));
        assertEquals("tea-timer-alerts-gong_clear", TimerSound.fromId("gong_clear").channelId());
        assertEquals("tea-timer-alerts-singing_bowl", TimerSound.fromId("singing_bowl").channelId());
    }

    @Test
    public void alertVolumeMapsFiveLevelsToTheDevicesNotificationVolumeRange() {
        assertEquals(1, TeaSessionStorage.volumeLevel(0, 1, 7));
        assertEquals(1, TeaSessionStorage.volumeIndex(1, 1, 7));
        assertEquals(7, TeaSessionStorage.volumeIndex(5, 1, 7));
        for (int level = 1; level <= 5; level++) {
            int index = TeaSessionStorage.volumeIndex(level, 1, 7);
            assertEquals(level, TeaSessionStorage.volumeLevel(index, 1, 7));
        }
        assertEquals(3, TeaSessionStorage.volumeIndex(3, 3, 3));
        assertEquals(2, TeaSessionStorage.nextVolumeIndex(4, 3, 1, 3));
    }

    @Test
    public void foregroundWithUnlockedScreenPlaysOnlyTheSound() {
        assertFalse(TeaTimerAlerts.shouldPostNotification(true, true, false));
    }

    @Test
    public void backgroundOrCoveredActivityPostsNotification() {
        assertTrue(TeaTimerAlerts.shouldPostNotification(false, true, false));
    }

    @Test
    public void lockedOrSleepingScreenPostsNotificationEvenBeforeTheActivityPauses() {
        assertTrue(TeaTimerAlerts.shouldPostNotification(true, true, true));
        assertTrue(TeaTimerAlerts.shouldPostNotification(true, false, false));
    }
}
