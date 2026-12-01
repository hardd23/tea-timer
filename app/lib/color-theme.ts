export type ColorThemeSelection = 'leaf' | 'amber' | 'plum' | 'gray' | 'random';

// This function also runs inline before React hydrates, so keep it self-contained.
export function applyColorTheme(selection?: ColorThemeSelection) {
  const root = document.documentElement;
  const selectionKey = 'tea-timer-color-theme';
  const lastRandomColorKey = 'tea-timer-last-random-color';
  const palettes = ['leaf', 'amber', 'plum', 'gray'];
  let saved: string | null | undefined = selection;
  let previous = root.dataset.colorTheme;

  try {
    saved ??= window.localStorage.getItem(selectionKey);
    previous ??= window.localStorage.getItem(lastRandomColorKey) ?? undefined;
  } catch {
    // The palette still applies when storage is unavailable.
  }

  const choice = saved === 'random' ? saved : palettes.find((palette) => palette === saved) ?? 'leaf';
  const alternatives = palettes.filter((palette) => palette !== previous);
  const palette = choice === 'random' ? alternatives[Math.floor(Math.random() * alternatives.length)] : choice;
  root.dataset.colorTheme = palette;
  root.dataset.colorThemeChoice = choice;

  try {
    if (selection) window.localStorage.setItem(selectionKey, choice);
    if (choice === 'random') window.localStorage.setItem(lastRandomColorKey, palette);
  } catch {
    // The palette still applies when storage is unavailable.
  }

  window.dispatchEvent(new Event('tea-timer-color-theme-change'));
}

// Shared with the pre-hydration script so browser chrome matches the active palette.
export function updateThemeColor() {
  const background = getComputedStyle(document.documentElement).getPropertyValue('--color-bg-primary').trim();
  if (background) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background);
}
