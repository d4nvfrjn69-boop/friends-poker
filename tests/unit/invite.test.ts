// Invite behaviour found in Paul's QR round 1: (2) host after a server restart, (6) approved members and old links.
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../../server/db.ts';
import { GameServer } from '../../server/game.ts';
import { DEFAULT_SETTINGS } from '../../server/engine/settings.ts';
import { qrEncode } from '../../shared/qr.ts';

const ROOT = join(import.meta.dirname, '../..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const servers: GameServer[] = [];
afterEach(() => servers.splice(0).forEach((s) => s.shutdown()));

function boot(store: Store, opts: any = {}) {
  const gs = new GameServer(store, { resultMs: 30, startMs: 10, runoutMs: 10, graceMs: 80, signupsPerIpPerDay: 50, dailyPerIpPerDay: 50, ...opts });
  servers.push(gs);
  return gs;
}
class Client {
  inbox: any[] = [];
  conn: any;
  token = '';
  id = '';
  constructor(public gs: GameServer, public ip = '10.0.0.1') {
    this.conn = gs.connect(ip, (m) => this.inbox.push(JSON.parse(JSON.stringify(m))), () => {});
  }
  send(o: any) {
    this.gs.receive(this.conn, JSON.stringify(o));
  }
  last(t: string) {
    for (let i = this.inbox.length - 1; i >= 0; i--) if (this.inbox[i].t === t) return this.inbox[i];
  }
  errors() {
    return this.inbox.filter((m) => m.t === 'error').map((m) => m.code);
  }
  get view() {
    return this.last('table')?.table;
  }
  signup(name: string) {
    this.send({ t: 'signup', name });
    this.token = this.last('session').token;
    this.id = this.last('me').me.id;
    return this;
  }
  resume(token: string) {
    this.send({ t: 'hello', token });
    this.id = this.last('me').me.id;
    this.token = token;
    return this;
  }
}

describe('INVITE-RESTART: the host can invite again after a server restart', () => {
  it('after a restart the host view has no invite (plaintext is memory-only), but a host can make one and a guest can use it', () => {
    const store = new Store(':memory:');
    const gs1 = boot(store);
    const host = new Client(gs1).signup('Hosty');
    host.send({ t: 'createTable', name: 'Restart Room', settings: { ...DEFAULT_SETTINGS, turnSeconds: 10 } });
    const tableId = host.view.id;
    expect(host.view.hostPanel.invite).not.toBeNull();
    const oldToken = host.view.hostPanel.invite.token;
    gs1.shutdown();

    const gs2 = boot(store);
    const h2 = new Client(gs2).resume(host.token);
    h2.send({ t: 'openTable', id: tableId });
    expect(h2.view.isHost).toBe(true);
    expect(h2.view.hostPanel).not.toBeNull();
    expect(h2.view.hostPanel.invite).toBeNull(); // the state Paul reproduced
    // the old link still works for a guest until it expires or is replaced (the hash is stored)
    h2.send({ t: 'newInvite' });
    const inv = h2.view.hostPanel.invite;
    expect(inv).not.toBeNull();
    expect(inv.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(inv.token).not.toBe(oldToken);
    // the new link encodes into a QR
    expect(qrEncode(`http://192.168.1.20:8787/j/${inv.token}`)).not.toBeNull();
    // a guest can use the new link and is pending; the old one is revoked
    const guest = new Client(gs2, '10.0.3.2').signup('Gus22');
    guest.send({ t: 'useInvite', token: oldToken });
    expect(guest.errors()).toContain('badInvite');
    guest.send({ t: 'useInvite', token: inv.token });
    expect(guest.last('pending')).toBeTruthy();
    h2.send({ t: 'approve', playerId: guest.id, ok: true });
    guest.send({ t: 'openTable', id: tableId });
    expect(guest.view.id).toBe(tableId);
    expect(guest.view.hostPanel).toBeNull(); // a guest never sees the invite
  });
  it('a non-host never gets the invite panel content or a working New invite', () => {
    const store = new Store(':memory:');
    const gs = boot(store);
    const host = new Client(gs).signup('Hosty');
    host.send({ t: 'createTable', name: 'Room', settings: { ...DEFAULT_SETTINGS, turnSeconds: 10 } });
    const guest = new Client(gs, '10.0.3.3').signup('Gus22');
    guest.send({ t: 'useInvite', token: host.view.hostPanel.invite.token });
    host.send({ t: 'approve', playerId: guest.id, ok: true });
    guest.send({ t: 'openTable', id: host.view.id });
    guest.send({ t: 'newInvite' });
    expect(guest.errors()).toContain('hostOnly');
  });
  it('Host.tsx: whenever the viewer is the host the panel shows the New invite button, even when invite is null; only non-hosts see the host-only text', () => {
    const src = read('client/src/ui/Host.tsx');
    const panel = src.slice(src.indexOf('export function InvitePanel'), src.indexOf('export function HostPanel'));
    expect(panel).toMatch(/!t\.isHost \?/);
    expect(panel).not.toMatch(/!t\.isHost \|\| !inv/);
    expect(panel).toMatch(/data-testid="invite-new"/);
    expect(panel).toMatch(/data-testid="invite-none"/);
    // the New invite button comes after the `inv ? ... : invite-none` choice, so it is rendered for the host in both cases
    expect(panel.indexOf('data-testid="invite-new"')).toBeGreaterThan(panel.indexOf('data-testid="invite-none"'));
    expect(panel).toMatch(/data-testid="invite-none"[\s\S]*<\/p>\s*\)\}\s*<button class="btn ghost" data-testid="invite-new"/);
  });
});

describe('INVITE-MEMBER: membership is checked before revoked/expired', () => {
  function room() {
    let now = 1_800_000_000_000;
    const store = new Store(':memory:');
    const gs = boot(store, { now: () => now });
    const host = new Client(gs).signup('Hosty');
    host.send({ t: 'createTable', name: 'Room', settings: { ...DEFAULT_SETTINGS, turnSeconds: 10 } });
    const tableId = host.view.id;
    const first = host.view.hostPanel.invite.token;
    const mk = (name: string, ip: string) => new Client(gs, ip).signup(name);
    return { gs, host, tableId, first, mk, advance: (ms: number) => (now += ms) };
  }
  it('an approved member opening an OLD (replaced) link gets in; a stranger gets badInvite', () => {
    const { host, tableId, first, mk } = room();
    const ann = mk('Ann22', '10.0.4.2');
    ann.send({ t: 'useInvite', token: first });
    host.send({ t: 'approve', playerId: ann.id, ok: true });
    host.send({ t: 'newInvite' }); // `first` is now revoked
    const again = new Client(ann.gs, '10.0.4.2').resume(ann.token);
    again.send({ t: 'useInvite', token: first });
    expect(again.errors()).toEqual([]);
    expect(again.view?.id).toBe(tableId);
    const stranger = mk('Stan22', '10.0.4.3');
    stranger.send({ t: 'useInvite', token: first });
    expect(stranger.errors()).toContain('badInvite');
  });
  it('an approved member opening an EXPIRED link gets in; a stranger gets inviteExpired', () => {
    const { host, tableId, first, mk, advance } = room();
    const ann = mk('Ann22', '10.0.4.4');
    ann.send({ t: 'useInvite', token: first });
    host.send({ t: 'approve', playerId: ann.id, ok: true });
    advance(25 * 3600000);
    const again = new Client(ann.gs, '10.0.4.4').resume(ann.token);
    again.send({ t: 'useInvite', token: first });
    expect(again.errors()).toEqual([]);
    expect(again.view?.id).toBe(tableId);
    const stranger = mk('Stan22', '10.0.4.5');
    stranger.send({ t: 'useInvite', token: first });
    expect(stranger.errors()).toContain('inviteExpired');
  });
  it('banned stays banned, a pending player stays pending, and an unknown token is still badInvite (nothing leaks)', () => {
    const { host, first, mk } = room();
    const pen = mk('Pen22', '10.0.4.6');
    pen.send({ t: 'useInvite', token: first });
    host.send({ t: 'newInvite' });
    pen.send({ t: 'useInvite', token: first }); // pending member, old link: not a member yet -> badInvite is fine, but never in
    expect(pen.view).toBeUndefined();
    const bad = mk('Bad22', '10.0.4.7');
    bad.send({ t: 'useInvite', token: 'A'.repeat(22) });
    expect(bad.errors()).toContain('badInvite');
    const ban = mk('Ban22', '10.0.4.8');
    ban.send({ t: 'useInvite', token: host.view.hostPanel.invite.token });
    host.send({ t: 'approve', playerId: ban.id, ok: true });
    host.send({ t: 'ban', playerId: ban.id });
    host.send({ t: 'newInvite' });
    ban.send({ t: 'useInvite', token: first });
    expect(ban.errors()).toContain('banned');
  });
});

describe('INVITE-URL: the invite token does not linger in the address bar', () => {
  it('store.ts replaces /j/<token> with / once the request is pending, and with /t/<id> once approved', () => {
    const src = read('client/src/store.ts');
    const pend = src.slice(src.indexOf("case 'pending'"), src.indexOf("case 'approved'"));
    const appr = src.slice(src.indexOf("case 'approved'"), src.indexOf("case 'kicked'"));
    expect(pend).toMatch(/leaveInviteUrl\('\/'\)/);
    expect(appr).toMatch(/leaveInviteUrl\('\/t\/' \+ m\.table\.id\)/);
    expect(src).toMatch(/function leaveInviteUrl\(path: string\) \{\s*history\.replaceState\(null, '', path\);/);
  });
});

import { isLoopbackHost } from '../../shared/net.ts';
import { S } from '../../shared/strings.ts';

describe('INVITE-LAN: a link that only works on the host computer gets a warning', () => {
  it('isLoopbackHost: localhost, 127.x, ::1 and 0.0.0.0 are loopback; LAN, public and look-alike hosts are not', () => {
    for (const h of ['localhost', 'LOCALHOST', 'localhost.', 'app.localhost', '127.0.0.1', '127.1.2.3', '127.255.255.255', '::1', '[::1]', '0.0.0.0', '::ffff:127.0.0.1']) expect(isLoopbackHost(h), h).toBe(true);
    for (const h of ['192.168.1.20', '10.0.0.5', '172.16.0.9', '128.0.0.1', '126.0.0.1', '127.0.0.256', '127.0.0', 'localhost.example.com', 'mylocalhost', 'poker.local', 'example.com', '[fe80::1]', '', '1270.0.0.1']) expect(isLoopbackHost(h), h).toBe(false);
    expect(isLoopbackHost(undefined as any)).toBe(false);
  });
  it('the warning string exists in shared/strings.ts and the panel shows it only for a loopback origin', () => {
    expect(S.inviteLoopbackWarning).toMatch(/only works on this computer/i);
    expect(S.inviteLoopbackWarning).toMatch(/network address/i);
    expect(S.inviteLoopbackWarning).not.toMatch(/buy|tip|donat|cash|money|\$/i);
    const src = read('client/src/ui/Host.tsx');
    expect(src).toMatch(/isLoopbackHost\(location\.hostname\)/);
    expect(src).toMatch(/data-testid="invite-loopback-warning"/);
    expect(src).toMatch(/\{loopback && \(/);
  });
});
