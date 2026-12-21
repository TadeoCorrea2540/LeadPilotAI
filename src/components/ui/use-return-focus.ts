import * as React from "react";

type Handlers = {
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/** Where the focus goes when an open dialog closes, so a dialog opened from it can reuse it. */
const targets = new WeakMap<Element, HTMLElement>();

/**
 * Gives the focus back to whatever opened a dialog. Radix only does this for
 * dialogs with a `Trigger`; ours are often opened from state (⌘K, menus, the
 * banner), which would leave keyboard users at the top of the page.
 */
export function useReturnFocus({ onOpenAutoFocus, onCloseAutoFocus }: Handlers) {
  const candidates = React.useRef<HTMLElement[]>([]);
  return {
    onOpenAutoFocus(event: Event) {
      const opener = document.activeElement;
      const list: HTMLElement[] = [];
      if (opener instanceof HTMLElement && opener !== document.body) {
        list.push(opener);
        // A menu item or a palette row is gone by the time the dialog closes:
        // fall back to the menu's button, or to where that dialog would return.
        const menu = opener.closest("[role=menu]")?.getAttribute("aria-labelledby");
        const button = menu ? document.getElementById(menu) : null;
        if (button) list.push(button);
        const dialog = opener.closest("[role=dialog], [role=alertdialog]");
        const inherited = dialog ? targets.get(dialog) : undefined;
        if (inherited) list.push(inherited);
      }
      candidates.current = list;
      const last = list.at(-1);
      if (last && event.target instanceof Element) targets.set(event.target, last);
      onOpenAutoFocus?.(event);
    },
    onCloseAutoFocus(event: Event) {
      onCloseAutoFocus?.(event);
      if (event.defaultPrevented) return;
      const target = candidates.current.find((el) => el.isConnected);
      if (!target) return;
      event.preventDefault();
      target.focus();
    },
  };
}
