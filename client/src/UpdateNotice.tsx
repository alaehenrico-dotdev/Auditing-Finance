import { useEffect } from "react";
import { applyUpdate, onUpdateAvailable } from "./pwa";
import { useToast } from "./Toaster";

/** Shows "Update available" with a Refresh button when a new version of the app has been deployed. Renders nothing itself. */
export function UpdateNotice() {
  const toast = useToast();
  useEffect(() => onUpdateAvailable(() => toast.action("Update available. Refresh to get the latest version.", "Refresh", applyUpdate)), [toast]);
  return null;
}
