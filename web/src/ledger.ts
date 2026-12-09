import { useEffect, useRef } from 'react';
import { api } from './api';
import type { Settings } from './types';

const EVERY_MS = 30_000;
const IDLE_MS = 2 * 60_000;

/**
 * While you're working in the factory, tell the time ledger every 30 seconds:
 * on the ticket you have open (review time on that ticket), otherwise on the
 * floor (supervision, split across today's tickets). Pauses when the tab is
 * hidden or you've been idle for 2 minutes, like the ledger's own tracker.
 */
export function useLedgerHeartbeat(settings: Settings | null | undefined, openTicketId: string | null) {
  const lastInput = useRef(Date.now());
  const on = !!settings?.ledger?.enabled && !!settings.ledger.url && !!settings.ledger.personEmail && settings.ledger.trackAttention !== false;

  useEffect(() => {
    const touch = () => {
      lastInput.current = Date.now();
    };
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'focus'] as const;
    for (const e of events) window.addEventListener(e, touch, { passive: true });
    return () => {
      for (const e of events) window.removeEventListener(e, touch);
    };
  }, []);

  useEffect(() => {
    if (!on) return;
    const beat = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastInput.current > IDLE_MS) return;
      api.ledgerHeartbeat(openTicketId ?? undefined).catch(() => undefined);
    };
    beat();
    const id = window.setInterval(beat, EVERY_MS);
    return () => window.clearInterval(id);
  }, [on, openTicketId]);
}
