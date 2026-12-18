// Manual starts (e.g. the compass button re-opening the guide while the
// onboarding reminder is up) queue the same way, so a popup only ever
// appears after the previous one has been completed or dismissed.

export type PopupKind = "site-guide" | "onboarding-reminder";

let activePopup: PopupKind | null = null;
let pendingPopup: PopupKind | null = null;

const listeners = new Set<(active: PopupKind | null) => void>();

function emit() {
  listeners.forEach((listener) => listener(activePopup));
}

export function getActivePopup(): PopupKind | null {
  return activePopup;
}

export function subscribeActivePopup(
  listener: (active: PopupKind | null) => void,
): () => void {
  listeners.add(listener);
  listener(activePopup);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Ask to show `kind` now. Returns true when acquired immediately; false when
 * another popup is active and this one is queued to show when it closes.
 */
export function requestPopup(kind: PopupKind): boolean {
  if (activePopup === null || activePopup === kind) {
    activePopup = kind;
    emit();
    return true;
  }
  pendingPopup = kind;
  return false;
}

/** Release the slot held by `kind`, promoting any queued popup. */
export function releasePopup(kind: PopupKind): void {
  if (activePopup !== kind) return;
  activePopup = pendingPopup;
  pendingPopup = null;
  emit();
}
