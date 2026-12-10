import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { makeFactory, openItem, waitFor, waitForStage, type TestFactory } from './helpers.js';
import type { LedgerEvent } from '../src/ledger.js';

/** A stand-in for Factory Time Ledger's API that records what it's sent. */
function fakeLedger() {
  const events: LedgerEvent[] = [];
  const heartbeats: Array<Record<string, unknown>> = [];
  const calls: string[] = [];
  let failNext = 0;
  let rejectType: string | undefined;
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    calls.push(path);
    if (failNext > 0) {
      failNext -= 1;
      throw new Error('connect ECONNREFUSED');
    }
    if (path === '/up') return new Response('ok', { status: 200 });
    const body = JSON.parse(String(init?.body ?? '{}'));
    if (path === '/api/v1/events') {
      const batch: LedgerEvent[] = body.events ?? [body];
      if (!batch.length || batch.some((e) => !e.jira_key)) return new Response('{"error":"jira_key is required"}', { status: 422 });
      if (rejectType && batch.some((e) => e.event_type === rejectType)) return new Response('{"error":"bad event"}', { status: 422 });
      for (const e of batch) if (!events.some((x) => x.event_id === e.event_id)) events.push(e);
      return new Response(JSON.stringify({ accepted: batch.length }), { status: 201 });
    }
    if (path === '/api/v1/attention') {
      heartbeats.push(body);
      return new Response('{}', { status: 200 });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return {
    fetchImpl, events, heartbeats, calls,
    failOnce: (n = 1) => { failNext = n; },
    reject: (type: string) => { rejectType = type; },
    types: (key?: string) => events.filter((e) => !key || e.jira_key === key).map((e) => e.event_type),
  };
}

const LEDGER = { enabled: true, url: 'http://ledger.test', token: '', personEmail: 'kris@example.com', trackAttention: true };

let f: TestFactory;
afterEach(async () => f?.close());

function start(ledger = fakeLedger(), settings = {}, mock = {}) {
  f = makeFactory({ ledger: { fetch: ledger.fetchImpl }, settings: { ledger: LEDGER, ...settings }, mock });
  f.orch.start();
  return ledger;
}

describe('time ledger reporting', () => {
  it('reports a ticket’s life, its agent runs with cost, and your approval', async () => {
    const ledger = start();
    const t = f.store.createTicket({ title: 'Add CSV export', stage: 'ready' });
    await waitForStage(f, t.id, 'awaiting_approval');
    const item = openItem(f, t.id, 'merge:')!;
    f.orch.resolve(item.id, { verdicts: item.review!.cases!.map(() => ({ verdict: 'approved' as const })) });
    const done = await waitForStage(f, t.id, 'done');
    await f.ledger.flush(true);

    const types = ledger.types(t.key);
    expect(types[0]).toBe('pipeline_started');
    expect(types).toEqual(expect.arrayContaining(['stage_claimed', 'stage_completed', 'wait_human_entered', 'wait_human_resolved', 'human_review_approved', 'pipeline_completed']));
    expect(types).not.toContain('human_review_changes_requested');

    // every agent run is closed, and the costs add up to the ticket's
    const claimed = ledger.events.filter((e) => e.jira_key === t.key && e.event_type === 'stage_claimed');
    const completed = ledger.events.filter((e) => e.jira_key === t.key && e.event_type === 'stage_completed');
    expect(completed.map((e) => e.data!.stage_id).sort()).toEqual(claimed.map((e) => e.data!.stage_id).sort());
    expect(new Set(claimed.map((e) => e.data!.stage_type))).toEqual(new Set(['planner', 'coder', 'tester', 'reviewer']));
    const cost = completed.reduce((a, e) => a + Number(e.data!.cost_usd), 0);
    expect(cost).toBeCloseTo(done.costUsd, 3);

    const first = ledger.events.find((e) => e.jira_key === t.key)!;
    expect(first.source).toBe('ai-dev-factory');
    expect(first.person_email).toBe('kris@example.com');
    expect(first.summary).toBe('Add CSV export');
    expect(first.batch_id).toMatch(/^factory-\d{4}-\d{2}-\d{2}$/);
  });

  it('counts sending back the final change as a rework loop', async () => {
    const ledger = start();
    const t = f.store.createTicket({ title: 'Fix the export button', stage: 'ready' });
    await waitForStage(f, t.id, 'awaiting_approval');
    f.orch.reject(t.id, 'Button is the wrong colour');
    await waitForStage(f, t.id, ['coding', 'testing', 'reviewing', 'ci']);
    await waitForStage(f, t.id, 'awaiting_approval');
    f.orch.approve(t.id);
    await waitForStage(f, t.id, 'done');
    await f.ledger.flush(true);
    const types = ledger.types(t.key);
    expect(types.filter((x) => x === 'human_review_changes_requested')).toHaveLength(1);
    expect(types.filter((x) => x === 'human_review_approved')).toHaveLength(1);
  });

  it('keeps plan reviews off the rework count', async () => {
    const ledger = start(fakeLedger(), { gates: { plan: true, merge: true } });
    const t = f.store.createTicket({ title: 'Plan me', stage: 'ready' });
    await waitFor(() => f.store.ticket(t.id)?.gate === 'plan' || undefined, { what: 'plan gate' });
    f.orch.reject(t.id, 'Smaller first step please');
    await waitFor(() => (f.store.ticket(t.id)?.gate === 'plan' && f.store.ticket(t.id)?.stage === 'awaiting_approval') || undefined, { what: 'plan gate again' });
    f.orch.approve(t.id);
    await waitFor(() => f.store.ticket(t.id)?.gate === 'merge' || undefined, { what: 'merge gate' });
    await f.ledger.flush(true);
    const types = ledger.types(t.key);
    expect(types).toContain('plan_changes_requested');
    expect(types).toContain('plan_approved');
    expect(types).not.toContain('human_review_changes_requested');
  });

  it('skips tickets running on Scarif (the ledger reads those from Scarif)', async () => {
    const ledger = start();
    const t = f.store.createTicket({ title: 'Remote work', stage: 'backlog' });
    f.store.updateTicket(t.id, { stage: 'remote', remote: { kind: 'scarif', key: 'CRB-9', status: 'queued', since: Date.now(), updatedAt: Date.now() } });
    f.store.updateTicket(t.id, { costUsd: 1.5 });
    f.store.updateTicket(t.id, { stage: 'done', finishedAt: Date.now() });
    await f.ledger.flush(true);
    expect(ledger.types(t.key)).toEqual([]);
  });

  it('sends nothing while it’s off', async () => {
    const ledger = start(fakeLedger(), { ledger: { ...LEDGER, enabled: false } });
    const t = f.store.createTicket({ title: 'Quiet', stage: 'ready' });
    await waitForStage(f, t.id, 'awaiting_approval');
    await f.ledger.flush(true);
    expect(ledger.calls).toEqual([]);
    expect(f.ledger.status.queued).toBe(0);
  });

  it('keeps events through a ledger outage and sends them later', async () => {
    const ledger = start();
    const t = f.store.createTicket({ title: 'Outage', stage: 'ready' });
    await waitForStage(f, t.id, 'awaiting_approval');
    ledger.failOnce();
    await f.ledger.flush(true);
    expect(f.ledger.status.lastError).toMatch('ECONNREFUSED');
    expect(f.ledger.status.queued).toBeGreaterThan(0);
    expect(ledger.events).toHaveLength(0);
    await f.ledger.flush(true);
    expect(f.ledger.status.queued).toBe(0);
    expect(f.ledger.status.lastError).toBeUndefined();
    expect(ledger.types(t.key)).toContain('pipeline_started');
  });

  it('drops only the events the ledger refuses', async () => {
    const ledger = start();
    ledger.reject('pr_created');
    const t = f.store.createTicket({ title: 'One bad apple', stage: 'backlog' });
    f.store.updateTicket(t.id, { stage: 'coding', startedAt: Date.now() });
    f.store.updateTicket(t.id, { prUrl: 'https://github.com/acme/app/pull/1' });
    f.store.updateTicket(t.id, { stage: 'done', finishedAt: Date.now() });
    await f.ledger.flush(true);
    expect(ledger.types(t.key)).toEqual(['pipeline_started', 'pipeline_completed']);
    expect(f.ledger.status.dropped).toBe(1);
    expect(f.ledger.status.queued).toBe(0);
  });

  it('forwards heartbeats for a ticket and for the floor', async () => {
    const ledger = start();
    const t = f.store.createTicket({ title: 'Watch me', stage: 'backlog' });
    await request(f.app).post('/api/ledger/heartbeat').send({ ticketId: t.id }).expect(200);
    await request(f.app).post('/api/ledger/heartbeat').send({}).expect(200);
    await f.ledger.flush(true);
    expect(ledger.heartbeats[0]).toMatchObject({ person_email: 'kris@example.com', activity: 'review', jira_key: t.key });
    expect(ledger.heartbeats[1]).toMatchObject({ activity: 'supervision', source: 'ai-dev-factory' });
    expect(ledger.heartbeats[1].batch_id).toMatch(/^factory-/);
  });

  it('reports a Claude Code session turn as an agent run', async () => {
    const ledger = start();
    const s = await f.sessions.start({ prompt: 'Tidy the README', title: 'README tidy' });
    await waitFor(() => (f.store.session(s.id)?.turns ?? 0) > 0 && f.store.session(s.id)?.state !== 'running' || undefined, { what: 'session turn' });
    await f.ledger.flush(true);
    const key = `SESSION-${s.id.slice(0, 8).toUpperCase()}`;
    const types = ledger.types(key);
    expect(types).toEqual(expect.arrayContaining(['pipeline_started', 'stage_claimed', 'stage_completed']));
    const done = ledger.events.find((e) => e.jira_key === key && e.event_type === 'stage_completed')!;
    expect(Number(done.data!.cost_usd)).toBeCloseTo(f.store.session(s.id)!.costUsd, 3);
  });

  it('tests the connection and shows status, with the token masked', async () => {
    start(fakeLedger(), { ledger: { ...LEDGER, token: 'secret' } });
    const r = await request(f.app).post('/api/ledger/test').expect(200);
    expect(r.body.message).toContain('Connected');
    const st = await request(f.app).get('/api/ledger/status').expect(200);
    expect(st.body).toMatchObject({ enabled: true, configured: true });
    expect(f.store.publicSettings().ledger.token).not.toBe('secret');
    // the masked value coming back from the UI keeps the real token
    f.store.updateSettings({ ledger: f.store.publicSettings().ledger });
    expect(f.store.settings().ledger.token).toBe('secret');
  });
});
