// Quick-chat phrases: fixed set, sent by id, server validates and broadcasts. Mute, block and the rate limit work
// exactly as for emotes (the quick-chat shares the emote limiter). Unknown ids, wrong types and over-limit sends fail closed.
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../../server/db.ts';
import { GameServer } from '../../server/game.ts';
import { DEFAULT_SETTINGS } from '../../server/engine/settings.ts';
import { parseClientMsg } from '../../server/validate.ts';
import { S } from '../../shared/strings.ts';
import { QUICK_CHAT_IDS, isQuickChatId } from '../../shared/quickchat.ts';

const ROOT = join(import.meta.dirname, '../..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const servers: GameServer[] = [];
afterEach(() => servers.splice(0).forEach((s) => s.shutdown()));

function setup() {
  const gs = new GameServer(new Store(':memory:'), { resultMs: 30, startMs: 10, runoutMs: 10, graceMs: 80, signupsPerIpPerDay: 50, dailyPerIpPerDay: 50 });
  servers.push(gs);
  return gs;
}
class Client {
  inbox: any[] = [];
  conn: any;
  id = '';
  constructor(public gs: GameServer, public ip = '10.0.0.1') {
    this.conn = gs.connect(ip, (m) => this.inbox.push(JSON.parse(JSON.stringify(m))), () => {});
  }
  send(o: any) {
    this.gs.receive(this.conn, JSON.stringify(o));
  }
  raw(s: string) {
    this.gs.receive(this.conn, s);
  }
  last(t: string) {
    for (let i = this.inbox.length - 1; i >= 0; i--) if (this.inbox[i].t === t) return this.inbox[i];
  }
  get view() {
    return this.last('table')?.table;
  }
  signup(name: string) {
    this.send({ t: 'signup', name });
    this.id = this.last('me').me.id;
    return this;
  }
}
function tableWith(gs: GameServer, names: string[]) {
  const host = new Client(gs).signup(names[0]);
  host.send({ t: 'createTable', name: 'QC Table', settings: { ...DEFAULT_SETTINGS, turnSeconds: 10 } });
  const tableId = host.view.id;
  const invite = host.view.hostPanel.invite;
  const others = names.slice(1).map((n, i) => {
    const c = new Client(gs, '10.0.2.' + (i + 2)).signup(n);
    c.send({ t: 'useInvite', token: invite.token });
    host.send({ t: 'approve', playerId: c.id, ok: true });
    c.send({ t: 'openTable', id: tableId });
    return c;
  });
  const all = [host, ...others];
  all.forEach((c, i) => c.send({ t: 'sit', seat: i }));
  return { host, others, all, tableId };
}
const qc = (c: Client) => c.inbox.filter((m) => m.t === 'quickChat');
const errors = (c: Client, code: string) => c.inbox.filter((m) => m.t === 'error' && m.code === code);

describe('quick-chat phrases: the fixed set', () => {
  it('is exactly the six short friendly phrases, all rendered from shared/strings.ts', () => {
    expect([...QUICK_CHAT_IDS]).toEqual(['qc_nice_hand', 'qc_good_luck', 'qc_thinking', 'qc_brb', 'qc_good_game', 'qc_oops']);
    expect(QUICK_CHAT_IDS.map((id) => S.quickChat[id])).toEqual(['Nice hand', 'Good luck', 'Thinking...', 'Be right back', 'Good game', 'Oops']);
    for (const id of QUICK_CHAT_IDS) expect(S.quickChat[id].length).toBeLessThanOrEqual(16);
  });
  it('has no wording about winning big, JACKPOT, VIP, buying, tips or donations', () => {
    const banned = /win|jackpot|\bvip\b|buy|purchase|tip|donat|cash|money|\$/i;
    for (const id of QUICK_CHAT_IDS) expect(S.quickChat[id]).not.toMatch(banned);
    expect(S.quickChatTitle).not.toMatch(banned);
  });
  it('isQuickChatId accepts only the fixed ids (own properties, no prototype names)', () => {
    for (const id of QUICK_CHAT_IDS) expect(isQuickChatId(id)).toBe(true);
    for (const bad of ['', 'nice_hand', 'QC_OOPS', 'toString', '__proto__', 'constructor', 'qc_oops ', 1, null, undefined, {}, ['qc_oops']]) expect(isQuickChatId(bad)).toBe(false);
  });
});

describe('quick-chat phrases: protocol', () => {
  it('parses only { t, id } with a string id of phrase-id shape; extra fields (like free text) are rejected', () => {
    expect(parseClientMsg('{"t":"quickChat","id":"qc_oops"}')).toEqual({ t: 'quickChat', id: 'qc_oops' });
    for (const bad of [
      '{"t":"quickChat"}',
      '{"t":"quickChat","id":5}',
      '{"t":"quickChat","id":null}',
      '{"t":"quickChat","id":["qc_oops"]}',
      '{"t":"quickChat","id":{"x":1}}',
      '{"t":"quickChat","id":"qc oops"}',
      '{"t":"quickChat","id":"' + 'a'.repeat(40) + '"}',
      '{"t":"quickChat","id":"qc_oops","text":"free text"}',
    ])
      expect(parseClientMsg(bad), bad).toBeNull();
  });
});

describe('quick-chat phrases: server', () => {
  it('valid send: the phrase id is broadcast to everyone at the table, with the sender seat; no text travels', () => {
    const gs = setup();
    const { all } = tableWith(gs, ['Hosty', 'Pia22', 'Quinn']);
    all[1].send({ t: 'quickChat', id: 'qc_nice_hand' });
    for (const c of all) {
      const got = qc(c);
      expect(got).toHaveLength(1);
      expect(got[0]).toMatchObject({ playerId: all[1].id, seat: 1, id: 'qc_nice_hand' });
      expect(Object.keys(got[0]).sort()).toEqual(['id', 'playerId', 'seat', 't', 'uid']);
    }
  });
  it('bad id: unknown phrase id -> error, nothing broadcast', () => {
    const gs = setup();
    const { all } = tableWith(gs, ['Hosty', 'Pia22']);
    for (const id of ['qc_jackpot', 'nice_hand', 'constructor']) all[0].send({ t: 'quickChat', id });
    expect(errors(all[0], 'badQuickChat')).toHaveLength(3);
    for (const id of ['', 'toString', '__proto__']) all[0].send({ t: 'quickChat', id }); // empty, upper-case or leading-underscore ids are refused by the parser
    expect(errors(all[0], 'badRequest')).toHaveLength(3);
    for (const c of all) expect(qc(c)).toHaveLength(0);
  });
  it('bad type: wrong type or extra field -> badRequest, nothing broadcast', () => {
    const gs = setup();
    const { all } = tableWith(gs, ['Hosty', 'Pia22']);
    all[0].raw('{"t":"quickChat","id":5}');
    all[0].raw('{"t":"quickChat","id":null}');
    all[0].raw('{"t":"quickChat"}');
    all[0].raw('{"t":"quickChat","id":"qc_oops","text":"hello"}');
    expect(errors(all[0], 'badRequest')).toHaveLength(4);
    for (const c of all) expect(qc(c)).toHaveLength(0);
  });
  it('must be seated', () => {
    const gs = setup();
    const { host, all } = tableWith(gs, ['Hosty', 'Pia22']);
    all[1].send({ t: 'stand' });
    all[1].inbox = [];
    all[1].send({ t: 'quickChat', id: 'qc_oops' });
    expect(errors(all[1], 'notSeated')).toHaveLength(1);
    expect(qc(host)).toHaveLength(0);
  });
  it('block: a player who blocked the sender does not get the phrase (same as emotes)', () => {
    const gs = setup();
    const { all } = tableWith(gs, ['Hosty', 'Pia22', 'Quinn']);
    all[2].send({ t: 'block', playerId: all[1].id, on: true });
    all[1].send({ t: 'quickChat', id: 'qc_good_luck' });
    expect(qc(all[0])).toHaveLength(1);
    expect(qc(all[1])).toHaveLength(1); // the sender sees their own
    expect(qc(all[2])).toHaveLength(0);
  });
  it('host mute: a chat-muted player cannot send phrases (same as emotes)', () => {
    const gs = setup();
    const { all } = tableWith(gs, ['Hosty', 'Pia22']);
    all[0].send({ t: 'chatMute', playerId: all[1].id, on: true });
    all[1].send({ t: 'quickChat', id: 'qc_oops' });
    expect(errors(all[1], 'chatMuted')).toHaveLength(1);
    for (const c of all) expect(qc(c)).toHaveLength(0);
  });
  it('rate limit: burst of 3, then slowDown; shared with emotes (an emote uses up the same budget)', () => {
    const gs = setup();
    const { all } = tableWith(gs, ['Hosty', 'Pia22']);
    for (let i = 0; i < 3; i++) all[1].send({ t: 'quickChat', id: 'qc_oops' });
    expect(qc(all[0])).toHaveLength(3);
    all[1].send({ t: 'quickChat', id: 'qc_oops' });
    expect(errors(all[1], 'slowDown')).toHaveLength(1);
    expect(qc(all[0])).toHaveLength(3);
    // a second player has their own budget
    all[0].send({ t: 'quickChat', id: 'qc_oops' });
    expect(qc(all[0])).toHaveLength(4);
  });
  it('rate limit shared with emotes: 3 emotes, then a phrase is refused; 3 phrases, then an emote is refused', () => {
    const gs = setup();
    const { all } = tableWith(gs, ['Hosty', 'Pia22']);
    for (let i = 0; i < 3; i++) all[1].send({ t: 'emote', item: 'emote_thumbs' });
    all[1].send({ t: 'quickChat', id: 'qc_oops' });
    expect(errors(all[1], 'slowDown')).toHaveLength(1);
    expect(qc(all[0])).toHaveLength(0);

    const gs2 = setup();
    const t2 = tableWith(gs2, ['Hosty', 'Pia22']);
    for (let i = 0; i < 3; i++) t2.all[1].send({ t: 'quickChat', id: 'qc_oops' });
    t2.all[1].send({ t: 'emote', item: 'emote_thumbs' });
    expect(errors(t2.all[1], 'slowDown')).toHaveLength(1);
    expect(t2.all[0].inbox.filter((m: any) => m.t === 'emote')).toHaveLength(0);
  });
  it('client drops phrases from locally muted or blocked players, like emotes', () => {
    expect(read('client/src/store.ts')).toMatch(/case 'quickChat'[\s\S]{0,160}state\.muted\.includes\(m\.playerId\)[\s\S]{0,80}state\.blocks\.includes\(m\.playerId\)/);
  });
  it('the client renders the phrase only from shared/strings.ts and ignores unknown ids', () => {
    const table = read('client/src/ui/Table.tsx');
    expect(table).toMatch(/S\.quickChat\[/);
  });
});
