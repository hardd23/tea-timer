'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { App } from '@capacitor/app';
import { APP_VERSION, GITHUB_URL } from '../app-info';
import {
  checkForAppUpdate,
  createUpdateChecker,
  getUpdateInstaller,
  isAndroidApp,
  isUpdateCheckAvailable,
  UPDATE_RETRY_INTERVAL_MS,
  type AppUpdateResult,
  type InstallStatus,
} from '../lib/app-update';
import AppDialog from './AppDialog';
import SoundPicker from './SoundPicker';
import { readDeviceAlertVolume, writeDeviceAlertVolume, type DeviceAlertVolume } from '../lib/tea-session';
import { DEFAULT_SOUND_VOLUME, getTimerSound, type TimerSounds } from '../lib/timer-sounds';
import { useLanguage } from './LanguageContext';
import { useTeaSession } from './TeaSessionContext';
import { useColorTheme, useTheme } from './ThemeToggle';

type UpdateCheckState =
  | 'idle' | 'checking' | 'current' | 'error' | 'available' | 'downloading' | 'permission' | 'installing' | 'confirmationRequired' | 'installed' | 'installError';

const subscribeToPlatform = () => () => {};
const getUpdateCheckSnapshot = () => isUpdateCheckAvailable();
const getServerUpdateCheckSnapshot = () => false;

const colorThemeOptions = [
  ['leaf', 'colorThemeLeaf'],
  ['amber', 'colorThemeAmber'],
  ['plum', 'colorThemePlum'],
  ['gray', 'colorThemeGray'],
  ['random', 'colorThemeRandom'],
] as const;

export default function SettingsMenu() {
  const { language, setLanguage, t } = useLanguage();
  const {
    adjustCoolingDuration, adjustPourCount, coolingDurationMinutes, coolingEnabled,
    pourCount, requestSessionReset, secondsStep, setSecondsStep,
    sounds, setSound, soundVolume, setSoundVolume,
  } = useTeaSession();
  const { theme, setTheme } = useTheme();
  const { colorTheme, setColorTheme } = useColorTheme();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const soundTriggerRef = useRef<HTMLButtonElement>(null);
  const checkerRef = useRef(createUpdateChecker(checkForAppUpdate));
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [deviceVolume, setDeviceVolume] = useState<DeviceAlertVolume | null>(null);
  const volumeRevision = useRef(0);
  const volumeWritePending = useRef(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [soundPhase, setSoundPhase] = useState<keyof TimerSounds | null>(null);
  const [isUpdateOpen, setIsUpdateOpen] = useState(false);
  const [updateState, setUpdateState] = useState<UpdateCheckState>('idle');
  const [updateResult, setUpdateResult] = useState<AppUpdateResult | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const canCheckForUpdates = useSyncExternalStore(
    subscribeToPlatform,
    getUpdateCheckSnapshot,
    getServerUpdateCheckSnapshot,
  );
  const usesDeviceVolume = isAndroidApp();
  const volumeLevel = usesDeviceVolume ? deviceVolume?.level : soundVolume;
  const canAdjustVolume = !usesDeviceVolume || deviceVolume?.adjustable === true;

  useEffect(() => {
    if (!usesDeviceVolume || !isMenuOpen) return;
    let open = true;
    const refreshVolume = async () => {
      if (volumeWritePending.current) return;
      const revision = volumeRevision.current;
      try {
        const result = await readDeviceAlertVolume();
        if (open && revision === volumeRevision.current) setDeviceVolume(result);
      } catch {
        if (open && revision === volumeRevision.current) setDeviceVolume(null);
      }
    };
    void refreshVolume();
    const poll = window.setInterval(() => void refreshVolume(), 500);
    return () => { open = false; window.clearInterval(poll); };
  }, [isMenuOpen, usesDeviceVolume]);

  const adjustSoundVolume = async (change: -1 | 1) => {
    if (volumeLevel === undefined || !canAdjustVolume || volumeWritePending.current) return;
    const nextLevel = Math.max(1, Math.min(DEFAULT_SOUND_VOLUME, volumeLevel + change));
    if (!usesDeviceVolume) {
      setSoundVolume(nextLevel);
      return;
    }
    volumeWritePending.current = true;
    volumeRevision.current += 1;
    try {
      setDeviceVolume(await writeDeviceAlertVolume(nextLevel));
    } catch {
      setDeviceVolume(null);
    } finally {
      volumeWritePending.current = false;
    }
  };

  useEffect(() => {
    if (!isAndroidApp()) return;
    let mounted = true;
    let appIsActive = true;
    const backgroundCheck = async () => {
      try {
        const result = await checkerRef.current();
        if (mounted && result) {
          setUpdateResult(result);
          setUpdateAvailable(result.updateAvailable);
        }
      } catch {
        // Keep the last confirmed notification; a manual check can retry.
      }
    };
    void backgroundCheck();
    const listener = App.addListener('appStateChange', ({ isActive }) => {
      appIsActive = isActive;
      if (isActive) void backgroundCheck();
    });
    const checkTimer = window.setInterval(() => {
      if (appIsActive) void backgroundCheck();
    }, UPDATE_RETRY_INTERVAL_MS);
    return () => {
      mounted = false;
      window.clearInterval(checkTimer);
      void listener.then((handle) => handle.remove()).catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (!isAndroidApp()) return;
    let active = true;
    const installer = getUpdateInstaller();
    const onStatus = ({ status }: { status: InstallStatus }) => {
      if (!active || status === 'idle') return;
      setUpdateState(status === 'success' ? 'installed' : status === 'failed' ? 'installError' : status);
      if (status === 'success') setUpdateAvailable(false);
    };
    const listener = installer.addListener('installStatus', onStatus);
    void installer.getStatus().then(onStatus).catch(() => {});
    return () => { active = false; void listener.then((handle) => handle.remove()).catch(() => {}); };
  }, []);

  const openAbout = () => {
    setIsMenuOpen(false);
    setIsAboutOpen(true);
  };

  const openResetConfirmation = () => {
    setIsMenuOpen(false);
    window.setTimeout(requestSessionReset, 0);
  };

  const checkForUpdates = async () => {
    setIsMenuOpen(false);
    setIsUpdateOpen(true);
    if (['downloading', 'installing', 'confirmationRequired', 'permission'].includes(updateState)) return;
    setUpdateState('checking');

    try {
      const result = await checkerRef.current(true);
      if (!result) return;
      setUpdateResult(result);
      setUpdateAvailable(result.updateAvailable);
      setUpdateState(result.updateAvailable ? 'available' : 'current');
    } catch {
      setUpdateState('error');
    }
  };

  const downloadUpdate = async () => {
    if (!updateResult?.apk || !isAndroidApp()) return;
    setUpdateState('downloading');
    try {
      await getUpdateInstaller().download(updateResult.apk);
      await installUpdate();
    }
    catch { setUpdateState('error'); }
  };

  const installUpdate = async (requestPermission = false) => {
    if (!isAndroidApp()) return;
    setUpdateState('installing');
    try {
      const installer = getUpdateInstaller();
      const result = await (requestPermission ? installer.requestPermission() : installer.install());
      if (result.status === 'permissionRequired') setUpdateState('permission');
      else {
        const current = await installer.getStatus();
        setUpdateState(current.status === 'success' ? 'installed' : current.status === 'failed' ? 'installError' : current.status === 'confirmationRequired' ? 'confirmationRequired' : 'installing');
      }
    } catch { setUpdateState('installError'); }
  };

  const continueInstall = async () => {
    try {
      const installer = getUpdateInstaller();
      const result = await installer.continueInstall();
      if (result.status === 'installing') {
        const current = await installer.getStatus();
        setUpdateState(current.status === 'success' ? 'installed' : current.status === 'failed' ? 'installError' : current.status === 'confirmationRequired' ? 'confirmationRequired' : 'installing');
      }
    }
    catch { setUpdateState('installError'); }
  };

  const updateMessage = updateState === 'checking'
    ? t('checkingForUpdates')
    : updateState === 'current'
      ? t('latestVersionInstalled')
      : updateState === 'available'
        ? t('updateAvailable')
        : updateState === 'error'
          ? t('updateCheckFailed')
          : updateState === 'downloading' ? t('updateDownloading')
            : updateState === 'permission' ? t('updatePermission')
              : updateState === 'installing' ? t('updateInstalling')
                : updateState === 'confirmationRequired' ? t('updateInstallerOpened')
                  : updateState === 'installed' ? t('updateInstalled')
                    : updateState === 'installError' ? t('updateInstallFailed') : '';

  return (
    <>
      <button
        id="settings-menu-button"
        ref={triggerRef}
        type="button"
        className="header-action settings-menu-trigger"
        onClick={() => setIsMenuOpen(true)}
        aria-label={updateAvailable ? `${t('openSettings')} — ${t('updateNotification')}` : t('openSettings')}
        aria-haspopup="dialog"
        aria-expanded={isMenuOpen}
        aria-controls="settings-menu-dialog"
        title={t('settingsTitle')}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
        </svg>
        {updateAvailable ? <span className="update-badge update-badge-trigger" aria-hidden="true" /> : null}
      </button>

      <AppDialog
        id="settings-menu-dialog"
        isOpen={isMenuOpen}
        labelledBy="settings-menu-title"
        closeLabel={t('closeSettings')}
        contentClassName="settings-menu-panel"
        fullScreen
        onRequestClose={() => setIsMenuOpen(false)}
        returnFocusRef={triggerRef}
      >
        <div className="settings-menu-content">
          <h2 id="settings-menu-title">{t('settingsTitle')}</h2>

          <div className="settings-menu-row">
            <span>{t('themeSetting')}</span>
            <div className="settings-segmented-control" role="group" aria-label={t('themeSetting')}>
              <button type="button" onClick={() => setTheme('light')} aria-pressed={theme === 'light'}>
                {t('lightTheme')}
              </button>
              <button type="button" onClick={() => setTheme('dark')} aria-pressed={theme === 'dark'}>
                {t('darkTheme')}
              </button>
            </div>
          </div>

          <div className="settings-menu-row">
            <span>{t('colorThemeSetting')}</span>
            <div className="settings-color-themes" role="group" aria-label={t('colorThemeSetting')}>
              {colorThemeOptions.map(([option, label]) => (
                <button
                  key={option}
                  type="button"
                  className={`settings-color-choice settings-color-choice-${option}`}
                  onClick={() => setColorTheme(option)}
                  aria-pressed={colorTheme === option}
                  aria-label={t(label)}
                  title={t(label)}
                >
                  <span className="settings-color-swatch" aria-hidden="true">{colorTheme === option ? '✓' : ''}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="settings-menu-row">
            <span>{t('languageSetting')}</span>
            <div className="settings-segmented-control" role="group" aria-label={t('languageSetting')}>
              <button type="button" onClick={() => setLanguage('ru')} aria-pressed={language === 'ru'}>
                RU
              </button>
              <button type="button" onClick={() => setLanguage('en')} aria-pressed={language === 'en'}>
                EN
              </button>
            </div>
          </div>

          <div className="settings-menu-row settings-pour-row">
            <span id="settings-pour-count-label">{t('pourCountSetting')}</span>
            <div className="settings-pour-control" role="group" aria-labelledby="settings-pour-count-label">
              <button type="button" onClick={() => adjustPourCount(-1)} aria-label={t('decreasePourCount')} disabled={pourCount === 0}>−</button>
              <output aria-live="polite">{pourCount}</output>
              <button type="button" onClick={() => adjustPourCount(1)} aria-label={t('increasePourCount')} disabled={pourCount === 99}>+</button>
            </div>
          </div>

          <div className="settings-menu-row">
            <span>{t('secondsStepSetting')}</span>
            <div className="settings-segmented-control" role="group" aria-label={t('secondsStepSetting')}>
              <button type="button" onClick={() => setSecondsStep(5)} aria-pressed={secondsStep === 5}>5 {t('seconds')}</button>
              <button type="button" onClick={() => setSecondsStep(10)} aria-pressed={secondsStep === 10}>10 {t('seconds')}</button>
            </div>
          </div>

          {coolingEnabled && (
            <div className="settings-menu-row settings-pour-row">
              <span>{t('coolingAlertAfter')}</span>
              <div className="settings-pour-control" role="group" aria-label={t('coolingAlertAfter')}>
                <button type="button" onClick={() => adjustCoolingDuration(-1)} aria-label={t('decreaseCoolingDuration')} disabled={coolingDurationMinutes === 1}>−</button>
                <output aria-live="polite">{coolingDurationMinutes}</output>
                <button type="button" onClick={() => adjustCoolingDuration(1)} aria-label={t('increaseCoolingDuration')} disabled={coolingDurationMinutes === 5}>+</button>
              </div>
            </div>
          )}

          <section className="settings-menu-row settings-sounds" aria-labelledby="settings-sounds-title">
            <h3 id="settings-sounds-title">{t('soundsSetting')}</h3>
            {(['brewing', 'cooling'] as const).map((phase) => (
              <div key={phase} className="settings-sound-row">
                <span id={`settings-sound-${phase}`}>{t(phase === 'brewing' ? 'brewingSoundSetting' : 'coolingSoundSetting')}</span>
                <button
                  type="button"
                  id={`settings-sound-value-${phase}`}
                  aria-labelledby={`settings-sound-${phase} settings-sound-value-${phase}`}
                  aria-haspopup="dialog"
                  aria-controls="sound-picker-dialog"
                  onClick={(event) => {
                    soundTriggerRef.current = event.currentTarget;
                    setSoundPhase(phase);
                  }}
                >
                  {t(getTimerSound(sounds[phase]).label)}
                </button>
              </div>
            ))}
            <div className="settings-menu-row settings-pour-row">
              <span>{t('soundVolumeSetting')}</span>
              <div className="settings-pour-control" role="group" aria-label={t('soundVolumeSetting')}>
                <button type="button" onClick={() => void adjustSoundVolume(-1)} aria-label={t('decreaseSoundVolume')} disabled={!canAdjustVolume || volumeLevel === 1}>−</button>
                <output aria-live="polite">{volumeLevel ?? '—'}</output>
                <button type="button" onClick={() => void adjustSoundVolume(1)} aria-label={t('increaseSoundVolume')} disabled={!canAdjustVolume || volumeLevel === DEFAULT_SOUND_VOLUME}>+</button>
              </div>
            </div>
          </section>

          <div className="settings-menu-separator" />

          <button type="button" className="settings-menu-link" onClick={openAbout}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 10.5V17M12 7.2v.1" strokeLinecap="round" />
            </svg>
            {t('aboutTeaTimer')}
          </button>

          {canCheckForUpdates ? (
            <button
              type="button"
              className="settings-menu-link"
              onClick={() => void checkForUpdates()}
              aria-label={updateAvailable ? `${t('checkForUpdates')} — ${t('updateNotification')}` : undefined}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M20 11a8 8 0 0 0-14.8-4M4 4v5h5M4 13a8 8 0 0 0 14.8 4M20 20v-5h-5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {t('checkForUpdates')}
              {updateAvailable ? <span className="update-badge" aria-hidden="true" /> : null}
            </button>
          ) : null}

          <div className="settings-menu-separator" />

          <button
            id="session-reset-button"
            type="button"
            className="settings-menu-link settings-menu-reset"
            onClick={openResetConfirmation}
          >
            {t('resetTeaSession')}
          </button>
        </div>
      </AppDialog>

      <SoundPicker
        isOpen={isMenuOpen && soundPhase !== null}
        selected={sounds[soundPhase ?? 'brewing']}
        volume={soundVolume}
        onSelect={(id) => { if (soundPhase) setSound(soundPhase, id); }}
        onClose={() => setSoundPhase(null)}
        returnFocusRef={soundTriggerRef}
      />

      <AppDialog
        id="update-check-dialog"
        isOpen={isUpdateOpen}
        labelledBy="update-check-title"
        closeLabel={t('closeUpdateCheck')}
        contentClassName="update-dialog-panel"
        onRequestClose={() => setIsUpdateOpen(false)}
        returnFocusRef={triggerRef}
      >
        <div className="update-dialog-content">
          <svg
            className={updateState === 'checking' || updateState === 'downloading' || updateState === 'installing' ? 'update-dialog-icon is-checking' : 'update-dialog-icon'}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <path d="M20 11a8 8 0 0 0-14.8-4M4 4v5h5M4 13a8 8 0 0 0 14.8 4M20 20v-5h-5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h2 id="update-check-title">{t('updateCheckTitle')}</h2>
          <p role="status" aria-live="polite">{updateMessage}</p>
          {updateResult && updateState !== 'checking' ? <p>{t('installedVersion')}: {updateResult.currentVersion}<br />{t('availableVersion')}: {updateResult.latestVersion}</p> : null}
          {updateState === 'available' && isAndroidApp() && updateResult?.apk ? <button type="button" className="update-dialog-download" onClick={() => void downloadUpdate()}>{t('updateApp')}</button> : null}
          {updateState === 'confirmationRequired' ? <button type="button" className="update-dialog-download" onClick={() => void continueInstall()}>{t('continueInstallation')}</button> : null}
          {updateState === 'permission' ? <button type="button" className="update-dialog-download" onClick={() => void installUpdate(true)}>{t('allowInstall')}</button> : null}
          {updateState === 'error' || updateState === 'installError' ? <button type="button" className="update-dialog-download" onClick={() => void checkForUpdates()}>{t('retryUpdate')}</button> : null}
          {updateResult?.updateAvailable && (updateState === 'available' || updateState === 'error' || updateState === 'installError') ? (
            <>
              {!updateResult.apk || !isAndroidApp() ? <p>{t('updateApkUnavailable')}</p> : null}
              <a href={updateResult.releaseUrl} target="_blank" rel="noopener noreferrer">{t('openReleasePage')}</a>
            </>
          ) : null}
        </div>
      </AppDialog>

      <AppDialog
        id="about-tea-timer-dialog"
        isOpen={isAboutOpen}
        labelledBy="about-tea-timer-title"
        closeLabel={t('closeAboutTeaTimer')}
        contentClassName="about-dialog-panel"
        onRequestClose={() => setIsAboutOpen(false)}
        returnFocusRef={triggerRef}
      >
        <div className="about-dialog-content">
          <p className="about-dialog-mark" aria-hidden="true">茶</p>
          <h2 id="about-tea-timer-title">Tea Timer</h2>
          <p>{t('aboutDescription')}</p>
          <dl>
            <div><dt>{t('versionLabel')}</dt><dd>{APP_VERSION}</dd></div>
            <div><dt>{t('developerLabel')}</dt><dd>HARDD lab</dd></div>
          </dl>
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">GitHub</a>
        </div>
      </AppDialog>
    </>
  );
}
