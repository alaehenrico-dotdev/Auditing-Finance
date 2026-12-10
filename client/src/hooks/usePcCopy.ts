import { useEffect, useRef, useState } from "react";
import { useToast } from "../Toaster";
import { monthEndCopy } from "../lib/pcBackup";
import { isPcCopyDue } from "../lib/pcCopy";

/** Whether a month-end copy is still owed on this PC. Updates when one is saved. */
export function usePcCopyDue() {
  const [due, setDue] = useState(isPcCopyDue);
  useEffect(() => {
    const refresh = () => setDue(isPcCopyDue());
    window.addEventListener("pc-copy", refresh);
    const hourly = window.setInterval(refresh, 3_600_000);
    return () => { window.removeEventListener("pc-copy", refresh); window.clearInterval(hourly); };
  }, []);
  return due;
}

let running = false;

/** Saves the month-end copy by itself when signed in, on opening the app and then hourly while it stays open. */
export function useAutoPcCopy(enabled: boolean) {
  const toastNow = useToast();
  const toast = useRef(toastNow);
  toast.current = toastNow;
  useEffect(() => {
    if (!enabled) return;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        if (await monthEndCopy()) toast.current.ok("Month-end backup saved to your folder.");
      } catch {
        // The red dot on the gear stays; Settings has the button to do it by hand.
      } finally {
        running = false;
      }
    };
    void run();
    const hourly = window.setInterval(run, 3_600_000);
    return () => window.clearInterval(hourly);
  }, [enabled]);
}
