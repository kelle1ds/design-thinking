// Accounts, teams and syncing. Knows about the database but nothing about the screens.
// makeCloud(supabaseClient, ui) where ui has: changed, status, conflict, error, gone, session, recovery.
//
// How syncing works: every card is one database row. A change shows on screen at once, then
// waits in a queue and is saved in order. Edits carry the row's version number, so if a
// teammate changed the same card first, the save is refused and the user is asked what to do.
window.makeCloud = (sb, ui) => {
  const META = ['name', 'challenge', 'datum', 'chosen', 'why'];
  const S = { user: null, name: '', teams: [], status: 'saved' };
  let P = null;          // the open project: { pid, tid, meta, rows, votes, live, stale, tick, ch }
  let jobs = [], running = false, fails = 0, timer = 0, clashes = new Map(), fetching = null, opening = 0;

  const key = (kind, id) => kind + '\n' + id;
  const canon = o => JSON.stringify(Object.keys(o || {}).sort().map(k => [k, o[k]]));
  const setStatus = s => { if (S.status !== s) { S.status = s; ui.status(); } };
  async function ok(query) {
    const r = await query;
    if (r.error) throw Object.assign(new Error(r.error.message || 'Something went wrong'), { status: r.status });
    return r.data;
  }
  async function all(make) {            // the API returns at most 1000 rows at a time
    const out = [];
    for (let i = 0; ; i += 1000) { const d = await ok(make().range(i, i + 999)); out.push(...d); if (d.length < 1000) return out; }
  }

  /* ---------- Teams ---------- */
  async function loadTeams() {
    if (!S.user) return;
    const uid = S.user.id;
    const [t, m, p, j] = await Promise.all([
      ok(sb.from('teams').select('id,name,join_code,created_at').order('created_at')),
      ok(sb.from('team_members').select('team_id,user_id,role,joined_at').order('joined_at')),
      ok(sb.from('profiles').select('id,name')),
      ok(sb.from('projects').select('id,team_id,name,deleted,created_at').order('created_at'))]);
    if (S.user?.id !== uid) return;
    const names = new Map(p.map(x => [x.id, x.name]));
    S.name = names.get(uid) || 'Me';
    S.teams = t.map(x => {
      const seen = {}, members = m.filter(y => y.team_id === x.id).map(y => {
        const n = names.get(y.user_id) || 'Member', c = seen[n] = (seen[n] || 0) + 1;
        return { id: y.user_id, role: y.role, name: c > 1 ? `${n} (${c})` : n };
      });
      return { id: x.id, name: x.name, code: x.join_code, members, owner: members.some(y => y.id === uid && y.role === 'owner'), projects: j.filter(y => y.team_id === x.id) };
    });
  }
  const team = id => S.teams.find(t => t.id === id);

  /* ---------- The open project ---------- */
  function project() {
    if (!P?.meta) return null;
    const t = team(P.tid), who = id => t?.members.find(m => m.id === id)?.name || 'Former member';
    const o = { ...P.meta, id: P.pid, team: t ? t.members.map(m => m.name) : [], pugh: {} };
    const rows = [...P.rows.values()].filter(r => !r.deleted).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || (a.id < b.id ? -1 : 1));
    for (const r of rows) {
      if (r.kind === 'pugh') o.pugh[r.id] = r.data.v;
      else (o[r.kind] ||= []).push({ ...r.data, id: r.id, by: who(r.created_by), votes: r.kind === 'ideas' ? [...P.votes.values()].filter(v => v.active && v.entry_id === r.id).map(v => v.user_id) : undefined });
    }
    return { raw: o, tid: P.tid, tname: t?.name || '' };
  }
  const busy = p => jobs.some(j => j.p === p);

  async function refetch() {
    const p = P;
    if (!p) return;
    if (busy(p) || fetching === p) { p.stale = true; return; }
    fetching = p; p.stale = false;
    const tick = p.tick;
    try {
      const [meta, rows, votes] = await Promise.all([
        ok(sb.from('projects').select('*').eq('id', p.pid)),
        all(() => sb.from('entries').select('*').eq('project_id', p.pid).order('kind').order('id')),
        all(() => sb.from('votes').select('*').eq('project_id', p.pid).order('entry_id').order('user_id'))]);
      if (P !== p) return;
      if (!meta[0] || meta[0].deleted) { close(); ui.gone(); return; }
      if (busy(p) || p.tick !== tick) { p.stale = true; return; }   // something moved while loading: go again
      p.meta = Object.fromEntries(META.map(k => [k, meta[0][k]])); p.tid = meta[0].team_id;
      for (const [k, r] of p.rows) if (!r.rev) p.rows.delete(k);     // additions the server refused
      for (const r of rows) { const k = key(r.kind, r.id), have = p.rows.get(k); r.rev = Number(r.rev); if (!have || r.rev >= have.rev) p.rows.set(k, r); }
      p.votes = new Map(votes.map(v => [key(v.entry_id, v.user_id), v]));
      const known = team(p.tid)?.members;
      if (!known || rows.some(r => r.created_by && !known.some(m => m.id === r.created_by))) await loadTeams().catch(() => {});
      if (P !== p) return;
      ui.changed();
      for (const c of clashes.values()) {
        const now = p.rows.get(key(c.kind, c.id));
        if (now && !now.deleted && canon(now.data) === canon(c.data)) continue;   // it had saved after all
        ui.conflict({ kind: c.kind, id: c.id, data: c.data, who: team(p.tid)?.members.find(m => m.id === now?.updated_by)?.name || 'A teammate', deleted: !now || now.deleted });
      }
      clashes.clear();
    } finally {
      if (fetching === p) fetching = null;
      if (P === p && p.stale && !busy(p)) setTimeout(() => P === p && refetch().catch(() => {}), 150);
    }
  }

  function onEntry(p, n) {
    if (P !== p || !n?.id) return;
    const k = key(n.kind, n.id), have = p.rows.get(k);
    if (jobs.some(j => j.p === p && j.key === k)) { p.stale = true; return; }
    n = { ...n, rev: Number(n.rev) };
    if (have && n.rev <= have.rev) return;
    p.rows.set(k, n); ui.changed();
    if (n.created_by && !team(p.tid)?.members.some(m => m.id === n.created_by)) loadTeams().then(ui.changed).catch(() => {});
  }
  function onVote(p, v) {
    if (P !== p || !v?.entry_id) return;
    p.tick++;
    if (jobs.some(j => j.p === p && j.key === key('vote', v.entry_id)) && v.user_id === S.user?.id) return;
    p.votes.set(key(v.entry_id, v.user_id), v); ui.changed();
  }
  function onMeta(p, m) {
    if (P !== p || !m?.id) return;
    p.tick++;
    if (m.deleted) { close(); ui.gone(); return; }
    if (jobs.some(j => j.p === p && j.key === 'meta')) { p.stale = true; return; }
    p.meta = Object.fromEntries(META.map(k => [k, m[k]])); ui.changed();
  }

  async function open(pid) {
    close();
    const p = P = { pid, tid: null, meta: null, rows: new Map(), votes: new Map(), live: false, stale: false, tick: 0, ch: null };
    const turn = ++opening;
    try { await refetch(); } catch (e) { if (P === p) close(); throw e; }
    if (P !== p || turn !== opening || !p.meta) return false;
    const f = { event: '*', schema: 'public' }, mine = `project_id=eq.${pid}`;
    p.ch = sb.channel('project:' + pid)
      .on('postgres_changes', { ...f, table: 'entries', filter: mine }, x => onEntry(p, x.new))
      .on('postgres_changes', { ...f, table: 'votes', filter: mine }, x => onVote(p, x.new))
      .on('postgres_changes', { ...f, table: 'projects', filter: `id=eq.${pid}` }, x => onMeta(p, x.new))
      .subscribe(st => { p.live = st === 'SUBSCRIBED'; if (p.live && P === p) refetch().catch(() => {}); });
    return true;
  }
  function close() { const p = P; P = null; opening++; if (p?.ch) sb.removeChannel(p.ch); }

  // If live updates drop out, check for changes every 20 seconds instead.
  setInterval(() => { if (P && !P.live && !document.hidden) refetch().catch(() => {}); }, 20000);
  document.addEventListener('visibilitychange', () => { if (P && !document.hidden) refetch().catch(() => {}); });
  addEventListener('online', () => { fails = 0; run(); });
  addEventListener('beforeunload', e => { if (jobs.length) e.preventDefault(); });

  /* ---------- Saving ---------- */
  // ops: { t: 'entry', kind, id, before, after } | { t: 'meta', id, after } | { t: 'vote', id, after }
  function push(ops) {
    const p = P, meta = {};
    for (const op of ops) {
      if (op.t === 'meta') { p.meta[op.id] = meta[op.id] = op.after; continue; }
      if (op.t === 'vote') {
        const active = !!op.after, uid = S.user.id;
        p.votes.set(key(op.id, uid), { entry_id: op.id, user_id: uid, active });
        jobs.push({ p, key: key('vote', op.id), go: () => ok(sb.from('votes').upsert({ project_id: p.pid, entry_id: op.id, user_id: uid, active }, { onConflict: 'project_id,entry_id,user_id' })) });
        continue;
      }
      const k = key(op.kind, op.id), at = { project_id: p.pid, kind: op.kind, id: op.id };
      let row = p.rows.get(k);
      if (!row) p.rows.set(k, row = { ...at, rev: 0, created_by: S.user.id, created_at: new Date().toISOString() });
      if (op.after) row.data = op.after;
      row.deleted = !op.after;
      jobs.push({ p, key: k, go: async () => {
        const r = !op.after ? await ok(sb.from('entries').update({ deleted: true }).match(at).select())
          : !row.rev || !op.before ? await ok(sb.from('entries').upsert({ ...at, data: op.after, deleted: false }, { onConflict: 'project_id,kind,id' }).select())
          : await ok(sb.from('entries').update({ data: op.after }).match(at).eq('rev', row.rev).select());
        if (r.length) { row.rev = Number(r[0].rev); row.created_by = r[0].created_by; row.created_at = r[0].created_at; row.updated_by = r[0].updated_by; }
        else { p.stale = true; if (op.after) clashes.set(k, { kind: op.kind, id: op.id, data: op.after }); }
      } });
    }
    if (Object.keys(meta).length) jobs.push({ p, key: 'meta', go: () => ok(sb.from('projects').update(meta).eq('id', p.pid)) });
    if (jobs.length) { if (S.status !== 'offline') setStatus('saving'); run(); }
  }
  async function run() {
    if (running) return;
    running = true; clearTimeout(timer);
    while (jobs.length) {
      const j = jobs[0];
      try { await j.go(); if (jobs[0] === j) jobs.shift(); if (fails) { fails = 0; setStatus('saving'); } }
      catch (e) {
        if (jobs[0] !== j) continue;                                  // signed out meanwhile
        if (!e.status || e.status >= 500 || e.status === 429 || e.status === 401) {   // connection trouble: keep it and retry
          fails++; setStatus('offline'); timer = setTimeout(run, Math.min(30000, 1000 * 2 ** fails)); break;
        }
        jobs.shift(); j.p.stale = true; ui.error('That change could not be saved. ' + friendly(e));
      }
    }
    running = false;
    if (!jobs.length) { setStatus('saved'); if (P?.stale) refetch().catch(() => {}); }
  }

  /* ---------- Accounts ---------- */
  const here = () => location.origin + location.pathname;
  function friendly(e) {
    const m = e?.message || '';
    if (/invalid login/i.test(m)) return 'That email and password don’t match an account.';
    if (/already registered/i.test(m)) return 'There is already an account with that email. Sign in instead.';
    if (/not confirmed/i.test(m)) return 'Open the confirmation link in your email first, then sign in.';
    if (/not authorized|sending .*email/i.test(m)) return 'This site can’t send email yet. Ask your instructor for help.';
    if (/rate limit|too many/i.test(m) || e?.status === 429) return 'Too many tries. Wait a few minutes and try again.';
    if (/fetch|network|load failed/i.test(m)) return 'Can’t reach the server. Check your connection and try again.';
    if (/check constraint/i.test(m)) return 'It is too long.';
    if (/row-level security|permission denied/i.test(m)) return 'You no longer have access to this team.';
    return m || 'Something went wrong. Try again.';
  }
  const auth = async q => { const { data, error } = await q; if (error) throw error; return data; };
  function setUser(u) {
    if ((u?.id || null) === (S.user?.id || null)) return;
    if (S.user) { close(); jobs = []; clashes.clear(); clearTimeout(timer); fails = 0; setStatus('saved'); S.teams = []; S.name = ''; }
    S.user = u || null;
    if (!u) return ui.session();
    loadTeams().catch(e => ui.error(friendly(e))).then(() => S.user?.id === u.id && ui.session());
  }
  // Supabase warns against calling it back from inside this callback, hence the timeout.
  sb.auth.onAuthStateChange((ev, s) => setTimeout(() => { setUser(s?.user); if (ev === 'PASSWORD_RECOVERY') ui.recovery(); }, 0));

  return {
    S, project, open, close, push, refetch, loadTeams, friendly, team,
    pending: () => jobs.length,
    signUp: async (name, email, password) => !!(await auth(sb.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: here() } }))).session,
    signIn: (email, password) => auth(sb.auth.signInWithPassword({ email, password })),
    forgot: email => auth(sb.auth.resetPasswordForEmail(email, { redirectTo: here() })),
    setPassword: password => auth(sb.auth.updateUser({ password })),
    async signOut() {
      if (jobs.length) throw new Error('Your last change is still being saved. Try again in a moment.');
      await auth(sb.auth.signOut({ scope: 'local' })); setUser(null);
    },
    async rename(name) { await ok(sb.from('profiles').update({ name }).eq('id', S.user.id)); await loadTeams(); },
    async createTeam(name) { const id = await ok(sb.rpc('create_team', { team_name: name })); await loadTeams(); return id; },
    async joinTeam(code) { const id = await ok(sb.rpc('join_team', { code })); await loadTeams(); return id; },
    async removeMember(t, member) { await ok(sb.rpc('remove_member', { team: t, member })); if (member === S.user.id && P?.tid === t) close(); await loadTeams(); },
    async resetCode(t) { await ok(sb.rpc('reset_join_code', { team: t })); await loadTeams(); },
    async setDeleted(pid, deleted) { await ok(sb.from('projects').update({ deleted }).eq('id', pid)); if (deleted && P?.pid === pid) close(); await loadTeams(); },
    // Creates a shared project. entries: [{ kind, id, data }]
    async create(tid, meta, entries = []) {
      const pid = crypto.randomUUID();
      await ok(sb.from('projects').insert({ ...meta, id: pid, team_id: tid }));
      try {
        for (let i = 0; i < entries.length; i += 200) await ok(sb.from('entries').insert(entries.slice(i, i + 200).map(x => ({ project_id: pid, kind: x.kind, id: x.id, data: x.data }))));
      } catch (e) { await sb.from('projects').update({ deleted: true }).eq('id', pid); throw e; }   // no half-copied projects
      await loadTeams();
      return pid;
    }
  };
};
