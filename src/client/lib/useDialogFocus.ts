import { useEffect, useRef, useState } from 'react';

/** Moves focus into a dialog when it opens and back to where it was when it closes. */
export function useDialogFocus() {
  const dialogRef = useRef<HTMLDivElement>(null);
  // Read during render: the page behind turns inert, and loses focus, once the dialog is mounted
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    if (!dialogRef.current?.contains(document.activeElement)) dialogRef.current?.focus();
    return () => opener?.focus();
  }, [opener]);
  return dialogRef;
}
