import type { MouseEvent } from "react";

export function shouldHandleAdminLinkClick(
  event: Pick<MouseEvent<HTMLAnchorElement>, "button" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">,
): boolean {
  return event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
}
