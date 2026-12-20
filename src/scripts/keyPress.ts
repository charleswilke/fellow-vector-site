// Keep fast taps visible without delaying the control's native action.
export function bindKeyPress(key: HTMLElement, minimumMs = 85) {
  const control = key.closest<HTMLElement>('a, button, summary') ?? key;
  let pressedAt = 0;
  let releaseTimer: number | undefined;
  let shortcutHeld = false;

  function press() {
    window.clearTimeout(releaseTimer);
    pressedAt = performance.now();
    key.setAttribute('data-depressed', '');
  }

  function release(immediate = false) {
    if (shortcutHeld) return;
    window.clearTimeout(releaseTimer);
    releaseTimer = window.setTimeout(
      () => key.removeAttribute('data-depressed'),
      immediate ? 0 : Math.max(0, minimumMs - (performance.now() - pressedAt)),
    );
  }

  control.addEventListener('pointerdown', (event) => {
    if (event.button === 0 && event.isPrimary) press();
  });
  control.addEventListener('pointerup', () => release());
  control.addEventListener('pointerleave', () => release());
  control.addEventListener('pointercancel', () => release(true));
  control.addEventListener('blur', () => release(true));
  control.addEventListener('keydown', (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (event.key === 'Enter' || (event.key === ' ' && control.matches('summary, button, [role="tab"]'))) press();
  });
  control.addEventListener('keyup', (event) => {
    if (event.key === 'Enter' || (control.matches('summary, button') && event.key === ' ')) release();
  });

  // A matching physical key can stay down through auto-repeat or pointerleave.
  return function setShortcutHeld(held: boolean) {
    if (held === shortcutHeld) return;
    shortcutHeld = held;
    if (held) press();
    else release();
  };
}
