import fs from 'node:fs';
import type { Store } from './store.js';
import type { AgentRole, Stage, Ticket, WorkSession } from './types.js';

/**
 * Reports the factory's work to Factory Time Ledger (github.com/KrisCagle/factory-time-ledger),
 * which turns it into per-ticket Harvest drafts and the per-ticket metrics report.
 *
 * Everything is derived from the store's own change events, so nothing in the
 * orchestrator has to remember to report:
 *
 * - A ticket entering the factory, waiting on you, finishing, being cancelled or failing.
 * - Agent runs: a run is while a ticket has an active agent in an active stage.
 *   Its cost is what the ticket's cost went up by meanwhile, so plugin agents and
 *   watchdog retries are counted too. Cost that lands outside a run is reported
 *   as a zero-length run so the ticket's total always matches.
 * - Your reviews: sending back the final change is a rework loop; approving it is
 *   an approval. Plan approvals and send-backs go on the ticket's timeline only.
 * - Claude Code sessions: each turn is an agent run, on the session's ticket if it
 *   has one, else on a SESSION-… key of its own.
 * - Attention heartbeats from the web UI (you, looking at a ticket or the floor).
 *
 * Tickets running on Scarif are skipped: the ledger reads those from Scarif
 * directly, and reporting them here too would count them twice.
 *
 * Events are queued in an outbox (saved next to the factory's data) and sent in
 * batches; the ledger ignores repeats, so retrying after a failure is safe.
 */

export const LEDGER_SOURCE = 'ai-dev-factory';
const ACTIVE: Stage[] = ['planning', 'coding', 'testing', 'reviewing'];
/** Ledger agent points for the planner's size. */
const SIZE_POINTS: Record<string, number> = { S: 1, M: 3, L: 5, XL: 8 };
const MAX_OUTBOX = 5000;
const BATCH = 200;

export interface LedgerEvent {
  source: string;
  event_id: string;
  event_type: string;
  occurred_at: string;
  jira_key: string;
  summary?: string;
  repo?: string;
  batch_id?: string;
  batch_label?: string;
  agent_points?: number;
  person_email?: string;
  data?: Record<string, unknown>;
}

export interface LedgerHeartbeat {
  person_email: string;
  activity: 'development' | 'review' | 'qa' | 'supervision';
  at: string;
  jira_key?: string;
  source?: string;
  batch_id?: string;
}

export interface LedgerStatus {
  enabled: boolean;
  configured: boolean;
  queued: number;
  sent: number;
  lastSentAt?: number;
  lastError?: string;
  lastErrorAt?: number;
  /** Events the ledger refused as invalid (not retried). */
  dropped?: number;
  lastDropped?: string;
}

type Outbox = { events: LedgerEvent[]; heartbeats: LedgerHeartbeat[] };

/** What we remember about a ticket between changes (the store mutates tickets in place). */
interface Snap {
  stage: Stage;
  gate?: string;
  activeAgent?: AgentRole;
  costUsd: number;
  tokens: number;
  pmLoops: number;
  prUrl?: string;
  startedAt?: number;
  finishedAt?: number;
  remote: boolean;
  run?: { id: string; role: AgentRole; startedAt: number; costUsd: number; tokens: number };
  started: boolean;
  /** The gate and your send-back count when the ticket started waiting on you. */
  wait?: { gate?: string; pmLoops: number };
}

export interface LedgerOptions {
  /** Where unsent events survive a restart. */
  outboxFile?: string;
  fetch?: typeof fetch;
  now?: () => number;
  /** How often to send (ms). 0 = only when flush() is called (tests). */
  flushEveryMs?: number;
}

export class LedgerReporter {
  private snaps = new Map<string, Snap>();
  private sessions = new Map<string, { state: string; costUsd: number; turn?: { id: string; startedAt: number; costUsd: number } }>();
  private outbox: Outbox = { events: [], heartbeats: [] };
  private seq = 0;
  private timer?: NodeJS.Timeout;
  private flushing?: Promise<void>;
  private failures = 0;
  private nextTryAt = 0;
  status: LedgerStatus = { enabled: false, configured: false, queued: 0, sent: 0 };

  private fetchImpl: typeof fetch;
  private now: () => number;

  constructor(private store: Store, private opts: LedgerOptions = {}) {
    this.fetchImpl = opts.fetch ?? fetch;
    this.now = opts.now ?? Date.now;
    this.load();
    // Start from what's there now, so a restart doesn't replay history as new work.
    for (const t of store.tickets()) this.snaps.set(t.id, this.snap(t, undefined, true));
    for (const s of store.sessions?.() ?? []) this.sessions.set(s.id, { state: s.state, costUsd: s.costUsd });
    store.on('ticket', (t: Ticket) => this.onTicket(t));
    store.on('ticketDeleted', (id: string) => this.snaps.delete(id));
    store.on('session', (s: WorkSession) => this.onSession(s));
    this.refreshStatus();
    const every = opts.flushEveryMs ?? 5000;
    if (every > 0) {
      this.timer = setInterval(() => void this.flush(), every);
      this.timer.unref?.();
    }
  }

  private get settings() {
    return this.store.settings().ledger;
  }

  enabled() {
    const s = this.settings;
    return !!(s?.enabled && s.url);
  }

  // ------------------------------------------------------------------ tickets

  private snap(t: Ticket, prev?: Snap, baseline = false): Snap {
    return {
      stage: t.stage,
      gate: t.gate,
      activeAgent: t.activeAgent,
      costUsd: t.costUsd,
      tokens: t.tokens,
      pmLoops: t.loops?.pm ?? 0,
      prUrl: t.prUrl,
      startedAt: t.startedAt,
      finishedAt: t.finishedAt,
      remote: !!t.remote || t.stage === 'remote',
      run: prev?.run,
      wait: prev?.wait,
      started: prev?.started ?? (baseline && !['backlog', 'ready'].includes(t.stage)),
    };
  }

  private onTicket(t: Ticket) {
    const prev = this.snaps.get(t.id);
    const next = this.snap(t, prev);
    this.snaps.set(t.id, next);
    if (!this.enabled() || next.remote || prev?.remote) return;
    const at = this.now();
    const base = this.base(t);
    const emit = (type: string, id: string, data?: Record<string, unknown>, when = at) =>
      this.queue({ ...base, event_id: `${t.id}:${id}`, event_type: type, occurred_at: new Date(when).toISOString(), data });

    const was = prev?.stage;
    const is = t.stage;

    // entered the factory
    if (!next.started && (ACTIVE.includes(is) || is === 'awaiting_approval' || is === 'ci')) {
      next.started = true;
      emit('pipeline_started', `started:${t.startedAt ?? at}`, undefined, t.startedAt ?? at);
    }

    // agent runs
    const runningNow = !!t.activeAgent && ACTIVE.includes(is);
    if (next.run && (!runningNow || t.activeAgent !== next.run.role)) this.endRun(t, next, at, is === 'failed' ? 'stage_failed' : 'stage_completed');
    if (!next.run && runningNow) {
      next.run = { id: `${t.id}:run:${++this.seq}:${at}`, role: t.activeAgent!, startedAt: at, costUsd: t.costUsd, tokens: t.tokens };
      this.queue({ ...base, event_id: `${next.run.id}:claimed`, event_type: 'stage_claimed', occurred_at: new Date(at).toISOString(), data: { stage_id: next.run.id, stage_type: next.run.role } });
    }
    // cost that arrived with no run open (e.g. a plugin agent after the reviewer finished)
    if (!next.run && prev && t.costUsd > prev.costUsd + 1e-9) {
      const id = `${t.id}:extra:${++this.seq}:${at}`;
      const data = { stage_id: id, stage_type: 'other', cost_usd: +(t.costUsd - prev.costUsd).toFixed(4), tokens: Math.max(0, t.tokens - prev.tokens) };
      this.queue({ ...base, event_id: `${id}:claimed`, event_type: 'stage_claimed', occurred_at: new Date(at).toISOString(), data });
      this.queue({ ...base, event_id: `${id}:done`, event_type: 'stage_completed', occurred_at: new Date(at).toISOString(), data });
    }

    // waiting on you, and how you answered: decided once, when the ticket leaves the gate
    if (is === 'awaiting_approval' && was !== 'awaiting_approval') {
      next.wait = { gate: t.gate, pmLoops: next.pmLoops };
      emit('wait_human_entered', `wait:${at}`, { gate: t.gate });
    } else if (was === 'awaiting_approval' && is !== 'awaiting_approval') {
      const wait = next.wait ?? { gate: prev?.gate, pmLoops: prev?.pmLoops ?? 0 };
      next.wait = undefined;
      emit('wait_human_resolved', `resolved:${at}`, { gate: wait.gate });
      const plan = wait.gate === 'plan';
      if (next.pmLoops > wait.pmLoops) emit(plan ? 'plan_changes_requested' : 'human_review_changes_requested', `sendback:${next.pmLoops}`);
      else if (!['backlog', 'manual', 'failed'].includes(is)) emit(plan ? 'plan_approved' : 'human_review_approved', `approved:${wait.gate}:${at}`);
    }

    if (t.prUrl && t.prUrl !== prev?.prUrl) emit('pr_created', `pr:${t.prUrl}`, { url: t.prUrl });
    if (is === 'done' && was !== 'done') emit('pipeline_completed', `done:${t.finishedAt ?? at}`, undefined, t.finishedAt ?? at);
    if (is === 'failed' && was !== 'failed') emit('escalation', `failed:${at}`, { error: t.error });
    if (is === 'backlog' && was && was !== 'backlog' && was !== 'ready') {
      emit('pipeline_cancelled', `cancelled:${at}`);
      next.started = false;
    }
  }

  private endRun(t: Ticket, s: Snap, at: number, type: 'stage_completed' | 'stage_failed') {
    const run = s.run!;
    s.run = undefined;
    this.queue({
      ...this.base(t),
      event_id: `${run.id}:done`,
      event_type: type,
      occurred_at: new Date(at).toISOString(),
      data: { stage_id: run.id, stage_type: run.role, cost_usd: +Math.max(0, t.costUsd - run.costUsd).toFixed(4), tokens: Math.max(0, t.tokens - run.tokens) },
    });
  }

  /** The ticket fields every event carries (the ledger only needs them once, but they're cheap). */
  private base(t: Ticket): Omit<LedgerEvent, 'event_id' | 'event_type' | 'occurred_at'> {
    const project = this.store.settings().projects.find((p) => p.id === t.projectId);
    const day = localDay(t.startedAt ?? t.createdAt);
    const points = t.plan?.estimate ? SIZE_POINTS[t.plan.estimate.size] : undefined;
    return {
      source: LEDGER_SOURCE,
      jira_key: t.key,
      summary: t.title,
      repo: project?.githubRepo || project?.name,
      batch_id: `factory-${day}`,
      batch_label: `Factory floor ${day}`,
      ...(points ? { agent_points: points } : {}),
      ...(this.settings.personEmail ? { person_email: this.settings.personEmail } : {}),
    };
  }

  // ------------------------------------------------------------------ sessions

  private onSession(s: WorkSession) {
    const prev = this.sessions.get(s.id);
    const cur = { state: s.state, costUsd: s.costUsd, turn: prev?.turn };
    this.sessions.set(s.id, cur);
    if (!this.enabled()) return;
    const at = this.now();
    const ticket = s.ticketId ? this.store.ticket(s.ticketId) : undefined;
    if (ticket?.remote) return;
    const project = this.store.settings().projects.find((p) => p.id === s.projectId);
    const base = {
      source: LEDGER_SOURCE,
      jira_key: ticket?.key ?? `SESSION-${s.id.slice(0, 8).toUpperCase()}`,
      summary: ticket?.title ?? s.title,
      repo: project?.githubRepo || project?.name,
      ...(this.settings.personEmail ? { person_email: this.settings.personEmail } : {}),
    };
    if (s.state === 'running' && !cur.turn) {
      cur.turn = { id: `session:${s.id}:${++this.seq}:${at}`, startedAt: at, costUsd: prev?.costUsd ?? s.costUsd };
      if (!ticket && !prev?.turn) this.queue({ ...base, event_id: `session:${s.id}:started`, event_type: 'pipeline_started', occurred_at: new Date(at).toISOString() });
      this.queue({ ...base, event_id: `${cur.turn.id}:claimed`, event_type: 'stage_claimed', occurred_at: new Date(at).toISOString(), data: { stage_id: cur.turn.id, stage_type: 'session' } });
    } else if (s.state !== 'running' && cur.turn && (s.state !== 'queued' || s.costUsd > cur.turn.costUsd)) {
      const turn = cur.turn;
      cur.turn = undefined;
      this.queue({
        ...base,
        event_id: `${turn.id}:done`,
        event_type: s.state === 'error' ? 'stage_failed' : 'stage_completed',
        occurred_at: new Date(at).toISOString(),
        data: { stage_id: turn.id, stage_type: 'session', cost_usd: +Math.max(0, s.costUsd - turn.costUsd).toFixed(4) },
      });
    }
    if (!ticket && (s.state === 'done' || s.state === 'stopped') && prev?.state !== s.state) {
      this.queue({ ...base, event_id: `session:${s.id}:${s.state}:${at}`, event_type: s.state === 'done' ? 'pipeline_completed' : 'pipeline_cancelled', occurred_at: new Date(at).toISOString() });
    }
  }

  // ------------------------------------------------------------------ attention

  /**
   * You're actively working: on a ticket (review, by default) or on the floor in
   * general (supervision, which the ledger splits across today's tickets).
   */
  heartbeat(input: { ticketId?: string; activity?: LedgerHeartbeat['activity'] }) {
    if (!this.enabled()) return { ok: false, reason: 'The time ledger is off.' };
    const email = this.settings.personEmail;
    if (!email) return { ok: false, reason: 'Add your email in Settings → Time ledger.' };
    const at = new Date(this.now()).toISOString();
    if (input.ticketId) {
      const t = this.store.ticket(input.ticketId);
      if (!t) return { ok: false, reason: 'Ticket not found' };
      const key = t.remote?.key ?? t.key;
      this.outbox.heartbeats.push({ person_email: email, activity: input.activity ?? 'review', at, jira_key: key });
    } else {
      this.outbox.heartbeats.push({ person_email: email, activity: input.activity ?? 'supervision', at, source: LEDGER_SOURCE, batch_id: `factory-${localDay(this.now())}` });
    }
    this.trim();
    this.save();
    this.refreshStatus();
    return { ok: true };
  }

  // ------------------------------------------------------------------ sending

  private queue(e: LedgerEvent) {
    this.outbox.events.push(e);
    this.trim();
    this.save();
    this.refreshStatus();
  }

  private trim() {
    if (this.outbox.events.length > MAX_OUTBOX) this.outbox.events.splice(0, this.outbox.events.length - MAX_OUTBOX);
    if (this.outbox.heartbeats.length > MAX_OUTBOX) this.outbox.heartbeats.splice(0, this.outbox.heartbeats.length - MAX_OUTBOX);
  }

  /** Sends what's queued. Safe to call any time; calls don't overlap. */
  flush(force = false): Promise<void> {
    if (this.flushing) return this.flushing;
    if (!this.enabled() || (!force && this.now() < this.nextTryAt)) return Promise.resolve();
    this.flushing = this.send().finally(() => {
      this.flushing = undefined;
    });
    return this.flushing;
  }

  private async send() {
    try {
      while (this.outbox.events.length) {
        const chunk = this.outbox.events.slice(0, BATCH);
        try {
          await this.post('/api/v1/events', { events: chunk });
          this.status.sent += chunk.length;
        } catch (e) {
          if ((e as { status?: number }).status !== 422) throw e;
          // One bad event rejects the batch. Send them one by one and drop only the bad ones
          // (the ledger ignores the repeats among those it already took).
          for (const ev of chunk) {
            try {
              await this.post('/api/v1/events', ev);
              this.status.sent += 1;
            } catch (err) {
              if ((err as { status?: number }).status !== 422) throw err;
              this.status.dropped = (this.status.dropped ?? 0) + 1;
              this.status.lastDropped = `${ev.event_type} on ${ev.jira_key}: ${(err as Error).message}`;
            }
            this.outbox.events.shift();
          }
          this.save();
          continue;
        }
        this.outbox.events.splice(0, chunk.length);
        this.save();
      }
      while (this.outbox.heartbeats.length) {
        const hb = this.outbox.heartbeats[0];
        try {
          await this.post('/api/v1/attention', hb);
        } catch (e) {
          // a heartbeat for a ticket the ledger doesn't know yet is dropped, not retried forever
          if ((e as { status?: number }).status === 422 || (e as { status?: number }).status === 404) {
            this.outbox.heartbeats.shift();
            continue;
          }
          throw e;
        }
        this.outbox.heartbeats.shift();
        this.status.sent += 1;
      }
      this.save();
      this.failures = 0;
      this.nextTryAt = 0;
      this.status.lastSentAt = this.now();
      this.status.lastError = undefined;
    } catch (e) {
      this.failures += 1;
      // back off: 5s, 10s, 20s … up to 5 minutes
      this.nextTryAt = this.now() + Math.min(300_000, 5000 * 2 ** (this.failures - 1));
      this.status.lastError = (e as Error).message;
      this.status.lastErrorAt = this.now();
    } finally {
      this.refreshStatus();
    }
  }

  private async post(path: string, body: unknown) {
    const s = this.settings;
    const res = await this.fetchImpl(new URL(path, s.url).toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(s.token ? { 'X-Ledger-Token': s.token } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw Object.assign(new Error(`Ledger answered ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`), { status: res.status });
    }
  }

  /** Checks the ledger is reachable (its health check) and that it accepts our token. */
  async test() {
    const s = this.settings;
    if (!s.url) throw new Error('Add the ledger’s address first.');
    const res = await this.fetchImpl(new URL('/up', s.url).toString(), { signal: AbortSignal.timeout(10_000) }).catch((e) => {
      throw new Error(`Couldn’t reach the ledger at ${s.url} (${(e as Error).message}). Is it running (bin/dev)?`);
    });
    if (!res.ok) throw new Error(`The ledger at ${s.url} answered ${res.status}.`);
    // an empty batch exercises the token check without recording anything
    await this.post('/api/v1/events', { events: [] }).catch((e) => {
      if ((e as { status?: number }).status === 401) throw new Error('The ledger refused the token. Check LEDGER_API_TOKEN in the ledger’s .env.');
      if ((e as { status?: number }).status !== 422) throw e;
    });
    await this.flush(true);
    return { message: `Connected to the ledger at ${s.url}.` };
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.save(true);
  }

  // ------------------------------------------------------------------ persistence

  private load() {
    const f = this.opts.outboxFile;
    if (!f || !fs.existsSync(f)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(f, 'utf8')) as Partial<Outbox>;
      this.outbox = { events: raw.events ?? [], heartbeats: raw.heartbeats ?? [] };
    } catch {
      // a damaged outbox is not worth refusing to start over
    }
  }

  private saveTimer?: NodeJS.Timeout;
  private save(now = false) {
    const f = this.opts.outboxFile;
    if (!f) return;
    const write = () => {
      this.saveTimer = undefined;
      try {
        fs.writeFileSync(f, JSON.stringify(this.outbox));
      } catch {
        // best effort
      }
    };
    if (now) {
      if (this.saveTimer) clearTimeout(this.saveTimer);
      write();
    } else if (!this.saveTimer) {
      this.saveTimer = setTimeout(write, 250);
      this.saveTimer.unref?.();
    }
  }

  private refreshStatus() {
    this.status = {
      ...this.status,
      enabled: !!this.settings?.enabled,
      configured: this.enabled(),
      queued: this.outbox.events.length + this.outbox.heartbeats.length,
    };
  }

  /** For tests and the status card. */
  queued() {
    return { events: [...this.outbox.events], heartbeats: [...this.outbox.heartbeats] };
  }
}

/** YYYY-MM-DD in the factory's local time zone. */
function localDay(ms: number) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
