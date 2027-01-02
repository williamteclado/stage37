/* SPDX-License-Identifier: GPL-3.0-only */
/* Stage 37: abre timbres do Kontakt (.nki) e entrega no mesmo formato que o leitor de SF2 (banco.js), para os dois conversores
 * do site. Le os formatos do Kontakt 1 (texto), 2 a 4.1 (texto), 4.2 e 5 a 8 (binario), com as gravacoes soltas (WAV, AIFF, NCW) ou dentro do .nki.
 * O desenho dos arquivos foi aprendido no ConvertWithMoss, de Juergen Mossgraber (LGPL-3.0,
 * https://github.com/git-moss/ConvertWithMoss). Nao abre biblioteca protegida nem pacote .nkx/.nkr: isso e de proposito.
 * Scripts, efeitos e filtros do Kontakt nao vem. Tudo no navegador: nenhum arquivo sai do computador. */
(function (root) {
  'use strict';
  const MAXS = 20, MAXL = 30;                  /* segundos guardados de cada gravacao: sem e com repeticao */
  const erro = (cod, msg) => Object.assign(new Error(msg), { cod });
  const T = (pt, en) => (root.STAGE37_IDIOMA && root.STAGE37_IDIOMA.get() === 'en' ? en : pt);
  const estragado = () => erro('estragado', T('o arquivo .nki está danificado ou é de uma versão que o site não conhece', 'the .nki file is damaged or comes from a version the site does not know'));
  const protegido = () => erro('protegido', T('este timbre é de uma biblioteca protegida do Kontakt, e o site não abre esse tipo', 'this sound comes from a protected Kontakt library, and the site does not open those'));

  /* leitura em ordem, sempre conferindo o tamanho */
  function leitor(u8, le = true) {
    const d = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), r = {
      p: 0, n: u8.length, u8,
      ve(n) { if (!(n >= 0) || r.p + n > r.n) throw estragado(); const p = r.p; r.p += n; return p; },
      b() { return u8[r.ve(1)]; }, h() { return d.getUint16(r.ve(2), le); }, i() { return d.getInt32(r.ve(4), le); }, u() { return d.getUint32(r.ve(4), le); },
      f() { return d.getFloat32(r.ve(4), le); }, q() { const p = r.ve(8), a = d.getUint32(p, le), b = d.getUint32(p + 4, le); return le ? a + b * 4294967296 : b + a * 4294967296; },
      t(n) { const p = r.ve(n); return u8.subarray(p, p + n); }, s(n) { return String.fromCharCode(...r.t(n)); },
      w() { const n = r.u(), a = r.t(n * 2); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(a[2 * i] | a[2 * i + 1] << 8); return s; },
      resta() { return r.n - r.p; } };
    return r;
  }

  /* FastLZ (niveis 1 e 2) -> Uint8Array, ou null quando os dados nao sao FastLZ (biblioteca cifrada) */
  function fastlz(e, n) {
    if (!(n > 0) || n > 2e8 || !e.length) return null;
    const s = new Uint8Array(n), nv = (e[0] >> 5) + 1;
    if (nv > 2) return null;
    let i = 0, o = 0, c = e[i++] & 31;
    for (;;) {
      if (c >= 32) {
        let len = (c >> 5) - 1, of = (c & 31) << 8, x;
        if (len === 6) { if (nv === 1) { if (i >= e.length) return null; len += e[i++]; } else do { if (i >= e.length) return null; x = e[i++]; len += x; } while (x === 255); }
        if (i >= e.length) return null;
        x = e[i++];
        let ref = o - of - x - 1;
        if (nv === 2 && x === 255 && of === 31 << 8) { if (i + 1 >= e.length) return null; of = e[i] << 8 | e[i + 1]; i += 2; ref = o - of - 8191 - 1; }
        len += 3;
        if (ref < 0 || o + len > n) return null;
        while (len--) s[o++] = s[ref++];
      } else {
        c++;
        if (i + c > e.length || o + c > n) return null;
        while (c--) s[o++] = e[i++];
      }
      if (i >= e.length) break;
      c = e[i++];
    }
    return o === n ? s : null;
  }
  async function zlib(u8) {                    /* o que vier depois do fim do zlib e ignorado */
    const ds = new DecompressionStream('deflate'), w = ds.writable.getWriter(), rd = ds.readable.getReader(), ps = [];
    w.write(u8).catch(() => {}); w.close().catch(() => {});
    let n = 0;
    try { for (;;) { const { done, value } = await rd.read(); if (done) break; ps.push(value); n += value.length; if (n > 3e8) break; } } catch (e) { if (!n) throw estragado(); }
    const s = new Uint8Array(n); let o = 0;
    for (const p of ps) { s.set(p, o); o += p.length; }
    return s;
  }

  /* ---- Kontakt 4.2 em diante: pedacos binarios ---- */
  function pedacos(u8) { const r = leitor(u8), l = []; while (r.resta() > 0) l.push(pedaco(r)); return l; }
  function estrutura(r, c, tam) {
    if (!r.b()) { if (tam > 0) c.pub = r.t(tam - 1); return c; }
    c.ver = r.h(); c.priv = r.t(r.u()); c.pub = r.t(r.u()); c.filhos = pedacos(r.t(r.u()));
    return c;
  }
  const ESTR = new Set([0x03, 0x29, 0x28, 0x06, 0x17, 0x32, 0x3A, 0x45, 0x47, 0x4E]);
  function pedaco(r0) {
    const c = { id: r0.h(), ver: -1, pub: new Uint8Array(0), priv: new Uint8Array(0), filhos: [] }, tam = r0.u(), u8 = r0.t(tam), r = leitor(u8);
    if (c.id === 0x33 || c.id === 0x34) {      /* as listas de grupos e de zonas */
      const n = r.u();
      for (let i = 0; i < n; i++) { const ref = c.id === 0x34 ? r.i() : 4; c.filhos.push(estrutura(r, { id: ref, ver: -1, pub: new Uint8Array(0), priv: new Uint8Array(0), filhos: [] }, 0)); }
    } else if (ESTR.has(c.id)) {
      if (c.id === 0x28 || c.id === 0x29 || c.id === 3) estrutura(r, c, tam); else { try { estrutura(r, c, tam); } catch (e) { /* uma parte que nao uso */ } }
    } else if (c.id === 0x3B || c.id === 0x3C) {
      r.b(); c.ver = r.h();
      const n = c.ver >= 0x13 ? r.u() : c.id === 0x3B ? 16 : 32;
      for (let i = 0; i < n && r.resta() > 0; i++) if (r.b()) { const id = r.h(); c.filhos.push({ id, pos: i, pub: r.t(r.u()), filhos: [] }); }
    } else c.pub = u8;
    return c;
  }
  const acha = (l, id) => { let s = []; for (const c of l) s = c.id === id ? s.concat(c) : s.concat(acha(c.filhos, id)); return s; };
  function caminho(r) {
    let s = ''; const n = r.u();
    for (let i = 0; i < n; i++) {
      const t = r.b();
      if (t === 0) { const d = r.s(2).replace(/[\0 ]/g, ''); s += d ? d + ':/' : '/'; } else if (t === 1) { const d = r.w(); s += d ? d + ':/' : '/'; } else if (t === 2) s += r.w() + '/'; else if (t === 3) s += '../';
      else if (t === 4 || t === 8 || t === 9) s += r.w(); else if (t !== 6) throw estragado();
    }
    return s;
  }
  function arquivos(l) {
    const c = l.find((x) => x.id === 0x3D) || l.find((x) => x.id === 0x4B);
    if (!c) return [];
    const r = leitor(c.pub), lista = () => { const s = []; if (r.resta() > 0) { const n = r.i(); for (let i = 0; i < n; i++) s.push(caminho(r)); } return s; };
    if (c.id === 0x4B) {
      const v = r.h();
      if (v === 3) { const n = r.i(), s = []; r.t(8); for (let i = 0; i < n - 1; i++) { s.push(caminho(r)); if (r.resta() >= 28) r.t(28); } return s; }
      if (v !== 2) throw estragado();
    }
    lista();
    return lista();
  }
  /* o envelope de volume de um grupo (ms; sus de 0 a 1), ou null */
  function envelope5(u8, base) {
    const r = leitor(u8);
    if (base) r.u();
    let v = r.b(); if (!v) v = r.b();
    if (v !== 1) return null;
    r.h();
    const b1 = r.t(r.u()); r.u();
    const b2 = r.t(r.u()), t1 = String.fromCharCode(...b1), dv = new DataView(b2.buffer, b2.byteOffset, b2.byteLength), F = (o) => dv.getFloat32(o, true);
    const fim = new DataView(b1.buffer, b1.byteOffset, b1.byteLength), fonte = b1.length >= 4 ? fim.getUint32(b1.length - 4, true) : 99;
    if (!t1.startsWith('volume', 8) || (fonte !== 0 && fonte !== 2)) return null;
    const nome = (t1.slice(0, -4).match(/ENV_[A-Z]+$/) || [''])[0], ob = b1.length - 4 - nome.length - 4 - 8;   /* antes do nome: 3 chaves; a segunda desliga o envelope */
    if (ob > 0 && nome && b1[ob + 1] === 1) return null;
    if (nome === 'ENV_DBD') return b2.length < 46 ? null : { a: 0, h: 0, d: F(38) ? F(34) + F(42) : F(34), s: 0, r: 0 };
    if (b2.length < 59) return null;
    const so = b2[58] > 0 || nome === 'ENV_AHD', e = { a: F(38), d: F(42), h: F(46), r: so ? F(42) : F(50), s: so ? 0 : F(54) };
    return Object.values(e).every((x) => Number.isFinite(x) && x >= 0 && x < 1e6) ? e : null;
  }
  function programa5(c, arq) {
    const r = leitor(c.pub), P = { nome: r.w(), grupos: [], zonas: [] };
    r.t(8); P.transp = r.b(); if (P.transp > 127) P.transp -= 256;
    r.f(); r.f(); P.tune = r.f(); r.b(); r.b(); P.klo = r.b(); P.khi = r.b(); P.ks = r.h(); r.t(16); P.solo = r.b() > 0;
    for (const gl of c.filhos.filter((x) => x.id === 0x33)) for (const g of gl.filhos) {
      const q = leitor(g.pub), G = { nome: q.w(), vol: q.f() };
      q.f(); G.tune = q.f(); G.segue = q.b() > 0; G.inv = q.b() > 0; G.solta = q.b() > 0; q.b(); q.i(); q.h(); q.i(); q.i(); G.mudo = q.b() > 0; G.solo = q.b() > 0;
      for (const m of g.filhos) {
        if (m.id === 0x3B && !G.env) for (const k of m.filhos) if ((k.id === 0x0D || k.id === 0) && !G.env) { try { G.env = envelope5(k.pub, k.id === 0); } catch (e) { /* sem envelope */ } }
        if (m.id === 0x38 && m.pub.length) {   /* quando o grupo toca: vez (round robin) ou tecla que escolhe */
          const d = new DataView(m.pub.buffer, m.pub.byteOffset, m.pub.byteLength);
          for (let i = 0, o = 1; i < m.pub[0] && o + 34 <= m.pub.length && d.getUint16(o + 1, true) === 0x70; i++, o += 34) {
            const md = d.getUint32(o + 3, true);
            if (md === 3 || md === 4) G.vez = d.getUint16(o + 21, true); else if (md === 1 && G.ks === undefined && d.getUint16(o + 11, true) < 128) G.ks = d.getUint16(o + 11, true);
          }
        }
      }
      P.grupos.push(G);
    }
    for (const zl of c.filhos.filter((x) => x.id === 0x34)) for (const z of zl.filhos) {
      const q = leitor(z.pub), Z = { g: z.id, ini: q.u(), corta: q.u() };
      q.u(); Z.vlo = q.h(); Z.vhi = q.h(); Z.klo = q.h(); Z.khi = q.h(); q.t(8); Z.root = q.h(); Z.vol = q.f(); q.f(); Z.tune = q.f();
      if (z.ver >= 0x9A) { q.t(6); if (!q.resta()) continue; }
      Z.id = q.i(); Z.arq = arq[Z.id];
      if (Z.id < 0) continue;
      for (const k of z.filhos) if (k.id === 0x39 && k.pub.length) {
        const l = leitor(k.pub), m = l.b();
        for (let i = 0; i < 8 && !Z.loop; i++) if (m >> i & 1) {
          const L = { modo: l.i(), ini: l.u(), tam: l.u() }; l.u(); L.vai = l.b() > 0; l.f(); L.x = l.u(); if (l.resta()) l.b();
          if (L.modo === 1 || L.modo === 2) Z.loop = L;
        }
      }
      P.zonas.push(Z);
    }
    return P;
  }

  /* ---- Kontakt 1 a 4.1: texto XML ---- */
  const DES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  const limpo = (s) => s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, e) => (e[0] === '#' ? String.fromCharCode(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : DES[e] || m));
  function xml(t) {
    const raiz = { nome: '', at: {}, f: [] }, pilha = [raiz], re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
    for (let m; (m = re.exec(t));) {
      if (m[1]) { if (pilha.length > 1) pilha.pop(); continue; }
      const e = { nome: m[2], at: {}, f: [] };
      for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) e.at[a[1]] = limpo(a[2] === undefined ? a[3] : a[2]);
      pilha[pilha.length - 1].f.push(e);
      if (!m[4]) pilha.push(e);
    }
    return raiz;
  }
  const filho = (e, n) => (e ? e.f.find((x) => x.nome === n) : undefined), todos = (e, re, s = []) => { for (const x of e.f) if (re.test(x.nome)) s.push(x); else todos(x, re, s); return s; };
  const vals = (e) => { const s = {}; if (e) for (const x of e.f) if (x.nome === 'V') s[x.at.name] = x.at.value; return s; };
  const num = (v, d) => { const x = parseFloat(v); return Number.isFinite(x) ? x : d; };
  function caminhoAntigo(s) {
    if (!s || s[0] !== '@') return (s || '').replace(/\\/g, '/');
    let p = 1, o = '';
    while (p < s.length) {
      const c = s[p++];
      if (c === 'b') o += '../'; else if (c === 'v' || c === 'd' || c === 'm') { const n = +s.substr(p, 3); o += s.substr(p + 3, n) + (c === 'm' ? '.nkx/' : '/'); p += 3 + n; } else if (c === 'F' || c === 'f') { o += s.slice(p + (c === 'f' ? 6 : 11)); break; } else break;
    }
    return o.replace(/%([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  }
  function programasXml(t) {
    return todos(xml(t), /^(K2|NiSS)_Program$/).map((e) => {
      const v = vals(filho(e, 'Parameters')), soma = e.nome === 'K2_Program' && num(e.at.version, 0) >= 0.8, tn = (x) => (x === undefined ? 1 : soma ? Math.pow(2, num(x, 0)) : num(x, 1) || 1);
      const P = { nome: e.at.name || '', transp: num(v.transpose, 0), tune: tn(v.tune || v.masterTune), klo: num(v.lowKey, 0), khi: num(v.highKey, 127), ks: num(v.defaultKeyKeySwitch, 65535), solo: false, grupos: [], zonas: [] };
      for (const g of todos(e, /^(K2|NiSS)_Group$/)) {
        const q = vals(filho(g, 'Parameters')), sim = (x) => x === 'yes', G = { nome: g.at.name || '', vol: num(q.volume, 1), tune: tn(q.tune), segue: q.keyTracking !== 'no', inv: sim(q.reverse), solta: sim(q.releaseTrigger), mudo: sim(q.muted || q.m_bMuted), solo: sim(q.soloed || q.m_bSolo) };
        for (const c of todos(g, /^StartCriteria$/)) { const s = vals(c), md = s.mode || ''; if (/^cycle/.test(md)) G.vez = num(s.cycleClass, 0); else if (md === 'on_key' && G.ks === undefined) G.ks = num(s.key_min, 0); }
        for (const m of todos(g, /^(K2_)?IntMod(ulator)?$|^NiSS_IntMod$/)) {
          const en = m.f.find((x) => x.nome === 'Envelope'), w = vals(m), alvo = (todos(m, /^Target$/).map(vals)[0] || w).target;
          if (!en || sim(w.bypass) || alvo !== 'volume' || G.env) continue;
          const s = vals(en), so = en.at.type === 'ahd' || sim(s.noteOffLessMode) || sim(s.ahd_only);
          G.env = { a: num(s.attack, 0), h: num(s.hold, 0), d: num(s.decay, 0), s: so ? 0 : num(s.sustain, 1), r: so ? num(s.decay, 0) : num(s.release, 300) };
        }
        P.grupos.push(G);
      }
      if (P.grupos.some((g) => g.solo)) P.solo = true;
      for (const z of todos(e, /^(K2|NiSS)_Zone$/)) {
        const q = vals(filho(z, 'Parameters')), s = vals(filho(z, 'Sample'));
        const Z = { g: num(z.at.groupIdx, 0), ini: num(q.sampleStart, 0), corta: num(q.sampleEnd, 0), vlo: num(q.lowVelocity, 0), vhi: num(q.highVelocity, 127), klo: num(q.lowKey, 0), khi: num(q.highKey, 127), root: num(q.rootKey, 60), vol: num(q.zoneVolume, 1), tune: num(q.zoneTune, 1) || 1,
          arq: caminhoAntigo(s.file_ex2 || s.file_ex || s.file) };
        for (const l of todos(z, /^Loop$/)) { const w = vals(l); if (!Z.loop && (w.mode === 'until_end' || w.mode === 'until_release')) Z.loop = { ini: num(w.loopStart, 0), tam: num(w.loopLength, 0), vai: w.alternatingLoop === 'yes', x: num(w.xfadeLength, 0) }; }
        if (Z.arq) P.zonas.push(Z);
      }
      return P;
    });
  }

  /* ---- as embalagens ---- */
  /* Kontakt 5 a 8: itens "hsin" um dentro do outro -> os pedacos do timbre */
  function hsin(u8) {
    let achou = null, fechado = false;
    const item = (r0) => {
      const n = r0.q(), r = leitor(r0.t(n - 8));
      if (r.u() !== 1 || r.s(4) !== 'hsin') throw estragado();
      r.t(24); dado(r); r.u();
      const k = r.u();
      for (let i = 0; i < k; i++) { r.t(12); item(r); }
    };
    const dado = (r0) => {
      const r = leitor(r0.t(r0.q() - 8));
      r.s(4); const t = r.u(); r.u();
      if (t !== 1) dado(r);
      if (t === 115) {
        r.u();
        if (r.b()) { const n = r.u(), m = r.u(), s = fastlz(r.t(m), n); if (s && s.length > 16 && String.fromCharCode(...s.subarray(12, 16)) === 'hsin') item(leitor(s)); else fechado = true; } else item(r);
      } else if (t === 109 && !achou) { r.u(); r.u(); r.u(); const n = r.u(); r.u(); achou = r.t(n); }
    };
    item(leitor(u8));
    if (!achou) throw fechado ? protegido() : estragado();
    return achou;
  }
  const bytes = async (bl, a, b) => new Uint8Array(await bl.slice(a, b).arrayBuffer());
  const wtxt = (u8, le = true) => { let s = ''; for (let i = 0; i + 1 < u8.length; i += 2) { const c = le ? u8[i] | u8[i + 1] << 8 : u8[i] << 8 | u8[i + 1]; if (!c) break; s += String.fromCharCode(c); } return s; };
  /* Kontakt 5+ com as gravacoes dentro: "/\ NI FC MTD  /\" -> [{ nome, blob }] */
  async function caixa(f) {
    const c = leitor(await bytes(f, 272, 280)), n = c.q();
    if (!(n > 0 && n < 50000)) throw estragado();
    const r = leitor(await bytes(f, 904, 904 + n * 640)), l = [], s = [];
    for (let i = 0; i < n; i++) { const id = r.q(); r.t(16); const nome = wtxt(r.t(600)); r.q(); l.push({ id, nome, fim: r.q() }); }
    l.sort((a, b) => a.id - b.id);
    let o = 904 + n * 640 + 8 + 16 + 16 + 592;
    for (let i = 0, de = 0; i < n; i++) { s.push({ nome: l[i].nome, blob: f.slice(o + de, o + l[i].fim) }); de = l[i].fim; }
    return s;
  }
  /* Kontakt 2 a 4.1 com as gravacoes dentro -> { sons: [{ nome, blob }], o: onde comeca o texto } */
  async function caixaAntiga(f, o, le) {
    const pastas = new Map(), dados = [];
    while (o < f.size) {
      const c = leitor(await bytes(f, o, Math.min(f.size, o + 64)), le), m = c.u();
      if (m === 0x5E70AC54) {
        c.t(10); const n = c.u(); let tam = 65536, r, l;
        for (;;) {                             /* a pasta nao diz quantos bytes tem: le mais ate caber */
          r = leitor(await bytes(f, o + 22, Math.min(f.size, o + 22 + tam)), le); l = [];
          try { for (let i = 0; i < n; i++) { const k = r.h(), pos = r.u(), tipo = r.h(), t = wtxt(r.t(k - 8), le); l.push({ pos, t, tipo: tipo === 3 && /\.(wav|ncw|aiff?)$/i.test(t) ? 2 : tipo }); } break; } catch (e) { if (o + 22 + tam >= f.size) throw e; tam *= 4; }
        }
        pastas.set(o, l); o += 22 + r.p;
      } else if (m === 0x2AE905FA) { c.p = 14; o += 22 + c.q(); }
      else if (m === 0x4916E63C) { o += 27 + 170; break; }
      else if (m === 0x16CCF80A) { c.p = 19; const n = c.u(), v = c.u(); if (v) dados.push(f.slice(o + 31, o + 31 + n)); o += 31 + n + v; }
      else if (m === 0x0040179F) { c.p = 8; const b = c.u(), ch = c.u(), pt = c.u(); o += 36 + pt * ch * 2 * (b / 8); }
      else throw estragado();
    }
    const ir = new Set(); for (const l of pastas.values()) for (const x of l) if (x.tipo === 1 && x.t === 'IR Samples') ir.add(x.pos);
    const nomes = []; for (const [p, l] of pastas) if (!ir.has(p)) for (const x of l) if (x.tipo === 2) nomes.push(x.t);
    return { sons: nomes.slice(0, dados.length).map((nome, i) => ({ nome, blob: dados[i] })), o };
  }

  /* ---- as gravacoes: -> { sr, n, ch: [Float32Array] }, so os primeiros "seg" segundos ---- */
  function pcm(u8, o, n, nc, bits, le, flu) {
    const d = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), by = bits >> 3, ch = Array.from({ length: nc }, () => new Float32Array(n));
    for (let c = 0; c < nc; c++) for (let i = 0, p = o + c * by, x = ch[c]; i < n; i++, p += by * nc)
      x[i] = flu ? (bits === 64 ? d.getFloat64(p, le) : d.getFloat32(p, le)) : bits === 16 ? d.getInt16(p, le) / 32768 : bits === 24 ? (le ? d.getInt8(p + 2) << 16 | u8[p + 1] << 8 | u8[p] : d.getInt8(p) << 16 | u8[p + 1] << 8 | u8[p + 2]) / 8388608 : bits === 32 ? d.getInt32(p, le) / 2147483648 : le ? (u8[p] - 128) / 128 : d.getInt8(p) / 128;
    return ch;
  }
  const RUIM = (nome) => erro('som', T('não consegui ler a gravação ', "couldn't read the recording ") + nome);
  async function audio(bl, seg, nome) {
    const cab = await bytes(bl, 0, 12), id = String.fromCharCode(...cab), u32 = (u, le) => new DataView(u.buffer).getUint32(0, le);
    if (cab.length < 12) throw RUIM(nome);
    if (u32(cab, true) === 0xD69EA801) return ncw(bl, seg, nome);
    const wav = id.startsWith('RIFF') && id.endsWith('WAVE'), aif = id.startsWith('FORM') && /AIF[FC]$/.test(id);
    if (!wav && !aif) return navegador(bl, seg, nome);
    let F = null, D = null, M = null;
    for (let o = 12; o + 8 <= bl.size && !(F && D && M);) {
      const h = leitor(await bytes(bl, o, Math.min(bl.size, o + 72)), wav), k = h.s(4), t = h.u();
      if (k === 'fmt ') { const tag = h.h(), nc = h.h(), sr = h.u(); h.t(6); const bits = h.h(); F = { nc, sr, bits, le: true, flu: (tag === 0xFFFE && t >= 26 ? (h.t(8), h.h()) : tag) === 3, ok: tag === 1 || tag === 3 || tag === 0xFFFE }; }
      else if (k === 'COMM') { const nc = h.h(); h.u(); const bits = h.h(), ex = h.h() & 0x7FFF, hi = h.u(), lo = h.u(), c = id.endsWith('C') ? h.s(4) : 'NONE'; F = { nc, bits: Math.ceil(bits / 8) * 8, sr: Math.round((hi * 4294967296 + lo) * Math.pow(2, ex - 16446)), le: c === 'sowt', flu: /^fl(32|64)$/i.test(c), ok: /^(NONE|sowt|twos|fl32|FL32|fl64|FL64)$/.test(c) }; }
      else if (k === 'smpl' && t >= 36) { h.t(28); M = {}; if (h.u() && t >= 60) { h.t(4); h.t(8); const a = h.u(), b = h.u(); M = { ini: a, tam: b - a + 1 }; } }   /* a repeticao escrita no WAV */
      else if (k === 'data') D = { o: o + 8, t }; else if (k === 'SSND') { const x = h.u(); D = { o: o + 16 + x, t: t - 8 - x }; }
      o += 8 + t + (t & 1);
    }
    if (!F || !D || !F.ok || !F.nc || !F.sr || ![8, 16, 24, 32, 64].includes(F.bits) || (F.bits === 64 && !F.flu)) return navegador(bl, seg, nome);
    const q = F.nc * F.bits / 8, n = Math.floor(Math.min(D.t, bl.size - D.o) / q), m = Math.min(n, Math.ceil(seg * F.sr));
    return { sr: F.sr, n, loop: M && M.tam > 8 && M.ini + M.tam <= n ? M : null, ch: pcm(await bytes(bl, D.o, D.o + m * q), 0, m, F.nc, F.bits, F.le, F.flu) };
  }
  /* MP3, M4A, FLAC, OGG e WAV comprimido: quem abre e o navegador */
  async function navegador(bl, seg, nome) {
    const C = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    if (!C || bl.size > 2e8) throw RUIM(nome);
    let a;
    try { a = await new C(1, 44100, 44100).decodeAudioData(await bl.arrayBuffer()); } catch (e) { throw RUIM(nome); }
    const m = Math.min(a.length, Math.ceil(seg * a.sampleRate));
    return { sr: a.sampleRate, n: a.length, ch: Array.from({ length: Math.min(2, a.numberOfChannels) }, (_, c) => a.getChannelData(c).slice(0, m)) };
  }
  /* NCW, o WAV comprimido (sem perda) do Kontakt: blocos de 512 amostras, em diferencas ou com menos bits */
  async function ncw(bl, seg, nome) {
    const h = leitor(await bytes(bl, 0, 120)); h.t(8);
    const nc = h.h(), bits = h.h(), sr = h.u(), n = h.u(), t0 = h.u(), d0 = h.u(), nb = (d0 - t0) / 4 - 1;
    if (!nc || nc > 2 || !sr || ![8, 16, 24, 32].includes(bits) || !(nb > 0)) throw RUIM(nome);
    const m = Math.min(n, Math.ceil(seg * sr)), usa = Math.min(nb, Math.ceil(m / 512)), tb = leitor(await bytes(bl, t0, t0 + (usa + 1) * 4)), on = [];
    for (let i = 0; i <= usa; i++) on.push(tb.u());
    const u8 = await bytes(bl, d0, d0 + on[usa]), dv = new DataView(u8.buffer), ch = Array.from({ length: nc }, () => new Float32Array(m)), v = [new Int32Array(512), new Int32Array(512)], fl = new Float32Array(1), fi = new Int32Array(fl.buffer), esc = Math.pow(2, 1 - bits);
    for (let b = 0; b < usa; b++) {
      let p = on[b], ms = false, flu = false;
      for (let c = 0; c < nc; c++) {
        if (p + 16 > u8.length || dv.getUint32(p, true) !== 0x3E9A0C16) throw RUIM(nome);
        let ac = dv.getInt32(p + 4, true); const k = dv.getInt16(p + 8, true), f = dv.getUint16(p + 10, true), w = Math.abs(k) || bits, x = v[c];
        ms = ms || !!(f & 1); flu = flu || !!(f & 2); p += 16;
        if (p + 64 * w > u8.length || w > 32) throw RUIM(nome);
        for (let i = 0, bit = 0; i < 512; i++, bit += w) {
          let q = p + (bit >> 3), s = bit & 7, y = 0, tem = 0;
          while (tem < w) { const pega = Math.min(8 - s, w - tem); y |= (u8[q] >> s & (1 << pega) - 1) << tem; tem += pega; s = 0; q++; }
          y = y << 32 - w >> 32 - w;
          if (k > 0) { x[i] = ac; ac = ac + y | 0; } else x[i] = y;
        }
        p += 64 * w;
      }
      for (let i = 0, j = b * 512; i < 512 && j < m; i++, j++) {
        const num = (y) => { if (!flu) return y * esc; fi[0] = y; return fl[0]; }, a = num(v[0][i]);
        if (nc === 1) ch[0][j] = a; else { const e = num(v[1][i]); ch[0][j] = ms ? a + e : a; ch[1][j] = ms ? a - e : e; }
      }
    }
    return { sr, n, ch };
  }

  /* ---- o timbre pronto para os conversores do site ---- */
  /* as zonas que tocam, as mais importantes na frente. so: o numero de um grupo, ou -1 para o timbre inteiro */
  function zonasDe(P, so) {
    const comKs = P.grupos.filter((g) => g.ks !== undefined), ks = P.ks < 128 && comKs.some((g) => g.ks === P.ks) ? P.ks : Math.min(...comKs.map((g) => g.ks), 999), vez = Math.min(...P.grupos.filter((g) => g.vez !== undefined).map((g) => g.vez), 9999);
    const solo = P.solo && P.grupos.some((g) => g.solo), vale = (g, i) => g && (so >= 0 ? i === so : !(solo ? !g.solo : g.mudo) && !g.solta && (g.ks === undefined || g.ks === ks) && (g.vez === undefined || g.vez === vez)) && g.vol > 1e-4;
    const s = [];
    for (const z of P.zonas) {
      const g = P.grupos[z.g];
      if (!vale(g, z.g) || !z.arq || !(z.vol > 1e-4)) continue;
      const key = [Math.max(z.klo, P.klo), Math.min(z.khi, P.khi)], vel = [z.vlo <= 1 ? 0 : z.vlo, z.vhi];
      if (key[0] > key[1] || vel[0] > vel[1] || z.khi > 127) continue;
      if (!g.segue && key[0] !== key[1]) continue;         /* o som que nao muda com a tecla: o teclado nao faz */
      const t = (z.tune > 0 ? z.tune : 1) * (g.tune > 0 ? g.tune : 1) * (P.tune > 0 ? P.tune : 1);
      s.push({ z, g, key, vel, root: g.segue ? Math.min(127, z.root) : key[0], cents: Math.round(1200 * Math.log2(t)) + (g.segue ? P.transp * 100 : 0), forca: z.vol * g.vol });
    }
    const pg = new Map();
    for (const x of s) { const q = pg.get(x.g) || { f: 0, k: 0, n: 0 }; q.f += x.forca; q.n++; q.k += x.key[1] - x.key[0] + 1; pg.set(x.g, q); }
    const peso = (x) => { const q = pg.get(x.g); return q.f / q.n * Math.sqrt(Math.min(88, q.k)); };
    return s.map((x, i) => [x, i]).sort((a, b) => peso(b[0]) - peso(a[0]) || a[1] - b[1]).map((a) => a[0]);
  }
  /* quais gravacoes o conversor vai usar: so essas sao lidas (um timbre de Kontakt pode ter milhares) */
  function precisa(zs, quem) {
    if (quem === 'pen') return new Set(root.PendriveSom.escolhe(zs, root.PendriveSom.ZMAX, 2).zonas.map((e) => e.z));
    const v = zs.some((z) => z.vel[0] <= 100 && z.vel[1] >= 100) ? 100 : Math.max(...zs.map((z) => z.vel[1])), l = zs.filter((z) => z.vel[0] <= v && z.vel[1] >= v);
    const k = [...new Set(l.map((z) => z.key.join()))].sort((a, b) => parseInt(a) - parseInt(b)), q = Math.min(16, k.length), usa = new Set(Array.from({ length: q }, (_, i) => k[Math.floor((i + 0.5) * k.length / q)]));
    const s = new Set(); for (const c of usa) for (const z of l.filter((x) => x.key.join() === c).slice(0, 3)) s.add(z);
    return s;
  }
  const arqDe = (s) => s.replace(/\\/g, '/').split('/').pop(), base = (s) => arqDe(s).toLowerCase(), semExt = (s) => s.replace(/\.[^.]+$/, '');

  /* uma zona -> { x Float32Array, sr, ls, le (sem repeticao: 0, 0) } */
  async function prepara1(z, bl) {
    const L = z.z.loop, a = await audio(bl, L ? MAXL : MAXS + (z.z.ini ? 5 : 0), arqDe(z.z.arq));
    let x = a.ch[0];
    if (a.ch.length > 1) {                     /* o teclado toca um lado: vai o mais forte, com o volume dos dois juntos */
      const e = a.ch.slice(0, 2).map((c) => { let s = 0; const f = Math.min(c.length, Math.round(a.sr * 1.5) + z.z.ini); for (let i = z.z.ini; i < f; i++) s += c[i] * c[i]; return s; }), q = e[1] > e[0] * 16 ? 1 : 0;
      x = a.ch[q];
      if (e[q] > 0) { const g = Math.sqrt((e[0] + e[1]) / 2 / e[q]); if (Math.abs(g - 1) > 0.001) x = x.map((v) => v * g); }
    }
    const fim = Math.min(x.length, a.n - z.z.corta), ini = Math.min(z.z.ini, Math.max(0, fim - 1));
    x = x.slice(ini, fim);
    if (z.g.inv) { x.reverse(); return { x, sr: a.sr, ls: 0, le: 0 }; }
    let ls = 0, le = 0;
    if (L && L.tam > 8 && L.ini - ini >= 0 && L.ini - ini + L.tam <= x.length) {
      ls = L.ini - ini; le = ls + L.tam;
      if (L.vai) { const n = Float32Array.from({ length: le + L.tam }); n.set(x.subarray(0, le)); for (let i = 0; i < L.tam; i++) n[le + i] = x[le - 1 - i]; x = n; le += L.tam; }   /* vai e volta: a volta vem escrita */
      else { const X = Math.min(L.x || 0, ls, L.tam - 1); for (let i = 0; i < X; i++) { const t = (i + 1) / X; x[le - X + i] = x[le - X + i] * (1 - t) + x[ls - X + i] * t; } }
    }
    return { x, sr: a.sr, ls, le };
  }
  /* 16 bits logo que le, para nao encher a memoria do celular. g: o que passou de 0 dB (so em WAV de 32 bits) */
  function em16(p) {
    let pk = 1;
    for (let i = 0; i < p.x.length; i++) { const v = Math.abs(p.x[i]); if (v > pk) pk = v; }
    const x = new Int16Array(p.x.length);
    for (let i = 0; i < x.length; i++) x[i] = Math.round(p.x[i] / pk * 32767);
    return { x, sr: p.sr, ls: p.ls, le: p.le, g: pk };
  }
  const tc = (ms) => Math.max(-12000, Math.round(1200 * Math.log2(Math.max(ms, 1) / 1000)));

  class Timbre {
    constructor(nome, ps, sons) {
      Object.assign(this, { nome, tipo: 'NKI', sons: new Map(), lista: [], presets: [] });
      if (sons) for (const s of sons) this.poe(s.nome, s.blob);
      for (const P of ps) {
        const nm = ps.length === 1 ? nome : P.nome || nome;
        if (zonasDe(P, -1).length) this.lista.push({ P, so: -1, nome: nm, rot: nm });
        const gs = P.grupos.map((g, i) => [g, i]).filter(([g, i]) => zonasDe(P, i).length);
        if (gs.length > 1) for (const [g, i] of gs.slice(0, 200)) this.lista.push({ P, so: i, nome: (g.nome || nm).trim() || nm, rot: `${nm} · ${(g.nome || '').trim() || T('grupo ', 'group ') + (i + 1)}` });
      }
      if (!this.lista.length) throw erro('vazio', T('este .nki não tem gravações que o site consiga usar', 'this .nki has no recordings the site can use'));
      this.presets = this.lista.map((l, i) => ({ i, name: l.rot, bank: 0, preset: i }));
      this.arqs = [...new Set((this.lista.some((l) => l.so < 0) ? this.lista.filter((l) => l.so < 0) : this.lista).flatMap((l) => zonasDe(l.P, l.so).map((z) => z.z.arq)))];
    }
    poe(cam, blob) { const b = base(cam), q = { cam: cam.replace(/\\/g, '/').toLowerCase(), blob }; for (const k of [b, semExt(b)]) { if (!this.sons.has(k)) this.sons.set(k, []); this.sons.get(k).push(q); } }
    /* os arquivos da pasta que a pessoa escolheu */
    pasta(fs) { for (const f of fs) if (/\.(wav|aiff?|ncw)$/i.test(f.name)) this.poe(f.webkitRelativePath || f.name, f); return this.faltam(); }
    som(arq) {
      const a = arq.toLowerCase().split('/'), l = this.sons.get(base(arq)) || this.sons.get(semExt(base(arq)));
      if (!l) return null;
      const nota = (c) => { const p = c.split('/'); let n = 0; while (n < a.length && n < p.length && a[a.length - 1 - n] === p[p.length - 1 - n]) n++; return n; };   /* nomes iguais em pastas diferentes: a que mais parece */
      return l.reduce((m, q) => (nota(q.cam) > nota(m.cam) ? q : m)).blob;
    }
    faltam() { return this.arqs.filter((a) => !this.som(a)); }
    fechadas() { return this.faltam().some((a) => /\.nk[xrs]/i.test(a)); }   /* as gravacoes estao num pacote do Kontakt */
    /* quem: 'pen' (arquivo do pendrive) ou 'pad' (memoria do teclado). -> { sf, i } para o conversor de SF2 */
    async prepara(pi, quem, anda) {
      const l = this.lista[pi], tem = new Map(), zs = zonasDe(l.P, l.so).filter((z) => { if (!tem.has(z.z.arq)) tem.set(z.z.arq, !!this.som(z.z.arq)); return tem.get(z.z.arq); });
      if (!zs.length) throw erro('falta', T('as gravações deste timbre não estão no que você escolheu', 'the recordings for this sound are not in what you chose'));
      const usa = [...precisa(zs, quem)], feito = new Map(), pr = [], sh = [], gen = [], bag = [];
      for (let k = 0; k < usa.length; k++) {
        const z = usa[k], c = [z.z.arq, z.z.ini, z.z.corta, JSON.stringify(z.z.loop || 0), z.g.inv].join('|');
        if (!feito.has(c)) { feito.set(c, pr.length); pr.push(em16(await prepara1(z, this.som(z.z.arq)))); }
        z.pr = feito.get(c); z.forca *= pr[z.pr].g;
        if (anda) await anda((k + 1) / usa.length);
      }
      const smpl = new Int16Array(pr.reduce((a, p) => a + p.x.length, 0) + 1);
      let o = 0;
      for (const p of pr) { p.o = o; smpl.set(p.x, o); o += p.x.length; }
      const top = Math.max(...usa.map((z) => z.forca));
      for (const z of zs) {
        const p = z.pr === undefined ? null : pr[z.pr], g = (op, v) => gen.push({ op, v, lo: v, hi: v });
        bag.push(gen.length);
        gen.push({ op: 43, v: 0, lo: z.key[0], hi: z.key[1] }, { op: 44, v: 0, lo: z.vel[0], hi: z.vel[1] });
        g(58, z.root); g(52, z.cents); g(48, Math.max(0, Math.min(5000, Math.round(-500 * Math.log10(z.forca / top)))));   /* (o conversor usa 40% da atenuacao do SF2) */
        if (p && p.le) g(54, 1);
        const e = z.g.env;
        if (e) {
          const sus = Math.min(1000, Math.round(-200 * Math.log10(Math.max(e.s, 1e-5))));
          g(34, tc(e.a)); g(35, tc(e.h)); g(38, tc(Math.max(50, Math.min(20000, e.r))));
          if (sus > 0) { g(36, tc(Math.min(40000, e.d * 1000 / sus))); g(37, sus); }
        }
        g(53, sh.length);
        sh.push(p ? { name: '', start: p.o, end: p.o + p.x.length, ls: p.o + p.ls, le: p.o + p.le, sr: p.sr, pitch: z.root, corr: 0, link: 0, type: 1 } : { name: '', start: 0, end: 1, ls: 0, le: 0, sr: 44100, pitch: z.root, corr: 0, link: 0, type: 1 });
        delete z.pr;
      }
      bag.push(gen.length);
      const sf = { tipo: this.rotulo || 'NKI', phdr: [{ name: l.nome, preset: 0, bank: 0, bag: 0 }, { name: '', bag: 1 }], pbag: [0, 1], pgen: [{ op: 41, v: 0, lo: 0, hi: 0 }], inst: [{ name: l.nome, bag: 0 }, { name: '', bag: zs.length }], ibag: bag, igen: gen, shdr: sh, smpl, presets: [] };
      /* na memoria do teclado so entram as que foram lidas */
      if (quem !== 'pen') sf.shdr.forEach((h) => { if (h.end === 1) h.end = 0; });
      return { sf, i: 0, usadas: usa.length };
    }
  }

  /* ---- samples soltos: um ou varios audios do mesmo instrumento viram um timbre ---- */
  const EXT = /\.(wav|aiff?|ncw|mp3|m4a|aac|flac|ogg|opus)$/i, ehAudio = (f) => EXT.test(f.name), NOTAS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], DOS = ['Dó', 'Dó#', 'Ré', 'Ré#', 'Mi', 'Fá', 'Fá#', 'Sol', 'Sol#', 'Lá', 'Lá#', 'Si'];
  const nota = (n) => { const s = NOTAS[n % 12] + (Math.floor(n / 12) - 1); return T(DOS[n % 12] + ' (' + s + ')', s); };
  /* a nota que soa -> { m: numero MIDI com fracao, c: certeza de 0 a 1 } (autocorrelacao normalizada; a primeira volta boa) */
  function ouve(x, sr) {
    let pk = 0, i0 = 0;
    for (let i = 0; i < x.length; i++) pk = Math.max(pk, Math.abs(x[i]));
    while (i0 < x.length && Math.abs(x[i0]) < pk * 0.05) i0++;
    const q = Math.max(1, Math.floor(sr / 40000)), r = sr / q, N = 2048, L = Math.floor(r / 30), a = Math.min(i0 + Math.round(sr * 0.12), x.length - (N + L + 2) * q);
    if (a < 0 || !pk) return { m: 60, c: 0 };
    const y = new Float32Array(N + L + 1);
    for (let i = 0; i < y.length; i++) { let s = 0; for (let j = 0; j < q; j++) s += x[a + i * q + j]; y[i] = s; }
    const c = new Float32Array(L + 1);
    let e0 = 1e-9, e1 = 0, mx = 0;
    for (let i = 0; i < N; i++) e0 += y[i] * y[i];
    for (let i = 0; i < N; i++) e1 += y[i] * y[i];
    for (let l = 1; l <= L; l++) { e1 += y[l + N - 1] * y[l + N - 1] - y[l - 1] * y[l - 1]; let s = 0; for (let i = 0; i < N; i++) s += y[i] * y[i + l]; c[l] = s / Math.sqrt(e0 * Math.max(e1, 1e-9)); }
    let l = 2;
    while (l < L && c[l] > 0) l++;                  /* passa do primeiro morro, que e o som com ele mesmo */
    for (let i = l; i < L; i++) mx = Math.max(mx, c[i]);
    for (; l < L; l++) if (c[l] >= c[l - 1] && c[l] >= c[l + 1]) { const e = c[l - 1] - 2 * c[l] + c[l + 1], g = c[l - 1] - c[l + 1]; if (c[l] - (e ? g * g / 8 / e : 0) >= mx * 0.93) break; }   /* (o pico de verdade fica entre duas amostras) */
    if (l >= L || mx < 0.3) return { m: 60, c: 0 };
    const d = c[l - 1] - 2 * c[l] + c[l + 1], f = r / (l + (d ? 0.5 * (c[l - 1] - c[l + 1]) / d : 0));
    return { m: 69 + 12 * Math.log2(f / 440), c: mx };
  }
  /* a nota escrita no nome do arquivo: "Piano C#3 v2" -> { pc, oit }, "Strings 060" -> { midi } */
  function noNome(s) {
    const l = [...s.matchAll(/(?:^|[^A-Za-z])([A-Ga-g])(#|♯|s(?=-?\d)|b|♭)?(-?\d)(?!\d)/g)].pop();
    if (l) return { pc: ({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[l[1].toUpperCase()] + (!l[2] ? 0 : /[b♭]/.test(l[2]) ? 11 : 1)) % 12, oit: +l[3] + (l[1].toUpperCase() === 'C' && /[b♭]/.test(l[2] || '') ? -1 : 0) };
    const k = [...s.matchAll(/(?:^|\D)0?(\d{2,3})(?!\d)/g)].map((m) => +m[1]).filter((n) => n >= 21 && n <= 108);
    return k.length ? { midi: k } : null;
  }
  async function deAudios(fs, anda) {
    const l = [], ruins = [];
    fs = fs.filter(ehAudio).slice(0, 200);
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i];
      try {
        const a = await audio(f, 4, f.name), x = a.ch[0];
        if (a.ch[1]) for (let k = 0; k < x.length; k++) x[k] = (x[k] + a.ch[1][k]) / 2;
        let e = 0; const w = Math.min(x.length, a.sr); for (let k = 0; k < w; k++) e += x[k] * x[k];
        l.push({ f, arq: (f.webkitRelativePath || f.name) + '', o: ouve(x, a.sr), n: noNome(semExt(f.name)), e: e / Math.max(1, w), loop: a.loop });
      } catch (err) { ruins.push(f.name); }
      if (anda) await anda((i + 1) / fs.length);
    }
    if (!l.length) throw RUIM(ruins[0] || '');
    /* uns escrevem o do central como C3 e outros como C4: vale o que bate com o som na maioria dos arquivos */
    let v = 0;
    for (const s of l) if (s.n && s.n.oit !== undefined && s.o.c > 0.6) { const b = (s.n.oit + 1) * 12 + s.n.pc; v += Math.abs(s.o.m - b) <= Math.abs(s.o.m - b - 12) ? 1 : -1; }
    for (const s of l) {
      const som = Math.round(s.o.m);
      if (s.n && s.n.oit !== undefined) { s.root = (s.n.oit + (v < 0 ? 2 : 1)) * 12 + s.n.pc; s.certa = true; }
      else {
        const k = s.n && s.n.midi.filter((m) => s.o.c > 0.6 && Math.abs(((m - s.o.m) % 12 + 18) % 12 - 6) < 0.8);
        s.root = k && k.length ? k.sort((a, b) => Math.abs(a - s.o.m) - Math.abs(b - s.o.m))[0] : som; s.certa = s.o.c > 0.75;
      }
      s.root = Math.max(12, Math.min(115, s.root));
    }
    const P = { nome: '', transp: 0, tune: 1, klo: 0, khi: 127, ks: 65535, solo: false, grupos: [{ nome: '', vol: 1, tune: 1, segue: true, env: null }], zonas: [] }, pasta = (fs[0].webkitRelativePath || '').split('/').slice(-2, -1)[0];
    let nome = semExt(l[0].f.name);
    if (l.length > 1) { let k = nome.length; for (const s of l) while (k && !s.f.name.startsWith(nome.slice(0, k))) k--; nome = nome.slice(0, k).replace(/[\s_.\-(\[]+[A-Ga-g]?[#b]?\d*$/, '').replace(/[\s_.-]+$/, ''); if (nome.length < 3) nome = pasta || 'SAMPLES'; }
    const monta = () => {                           /* as teclas de cada gravacao: metade do caminho ate a vizinha */
      const r = [...new Set(l.map((s) => s.root))].sort((a, b) => a - b);
      P.zonas = [];
      r.forEach((n, i) => {
        const klo = i ? Math.floor((r[i - 1] + n) / 2) + 1 : 0, khi = i + 1 < r.length ? Math.floor((n + r[i + 1]) / 2) : 127;
        let c = l.filter((s) => s.root === n).sort((a, b) => a.e - b.e);
        c = c.filter((s, j) => !j || s.e > c[j - 1].e * 1.6);      /* a mesma nota mais forte (2 dB ou mais) e outra forca de toque */
        if (c.length > 3) c = [c[0], c[c.length >> 1], c[c.length - 1]];
        c.forEach((s, j) => P.zonas.push({ g: 0, ini: 0, corta: 0, vlo: j ? [0, 90, 110][c.length === 2 ? 1 : j] - (c.length === 3 ? 20 * (2 - j) : 0) + 1 : 0, vhi: 127, klo, khi, root: n, vol: 1, tune: 1, arq: s.arq, loop: s.loop ? { modo: 1, ini: s.loop.ini, tam: s.loop.tam, x: 0 } : undefined }));
        const z = P.zonas.slice(-c.length); z.forEach((q, j) => { if (j + 1 < z.length) q.vhi = z[j + 1].vlo - 1; });
      });
    };
    monta();
    const t = new Timbre(nome, [P], l.map((s) => ({ nome: s.arq, blob: s.f })));
    return Object.assign(t, { rotulo: 'SAMPLE', samples: l, monta, ruins });
  }

  async function abre(f) {
    const nome = semExt(f.name), c = await bytes(f, 0, 204), t = String.fromCharCode(...c.subarray(0, 16));
    if (c.length < 200) throw estragado();
    const bin = (u8) => { const l = pedacos(u8), a = arquivos(l); return acha(l, 0x28).map((p) => programa5(p, a)); };
    if (t.startsWith('/\\ NI FC MTD')) {
      const s = await caixa(f), m = s.find((x) => /\.nki$/i.test(x.nome));
      if (!m) throw estragado();
      return new Timbre(nome, bin(hsin(await bytes(m.blob, 0, m.blob.size))), s.filter((x) => x !== m));
    }
    if (t.slice(12, 16) === 'hsin') return new Timbre(nome, bin(hsin(await bytes(f, 0, f.size))));
    const mg = new DataView(c.buffer).getUint32(0, true), le = c[9] === 1;   /* le: feito no Windows; senao, no Mac antigo */
    if (mg === 0x1290A87F || mg === 0x7FA89012) {
      const r = leitor(c, le); r.p = 4;
      const n = r.u(), ver = r.h();
      if (ver === 0x110) { r.p = 0xB6 + 4; const d = fastlz(await bytes(f, 0xDE, 0xDE + n), r.u()); if (!d) throw protegido(); return new Timbre(nome, bin(d)); }
      r.p = 0x2A;
      const m = r.u() === 1 ? await caixaAntiga(f, 0xAA, le) : { o: 0xAA, sons: null };
      return new Timbre(nome, programasXml(new TextDecoder('utf-8').decode(await zlib(await bytes(f, m.o, m.o + n)))), m.sons);
    }
    if (mg === 0x5EE56EB3 || mg === 0xB36EE55E) { const o = c[4] ? c[4] | c[5] << 8 : c[6] << 8 | c[7]; return new Timbre(nome, programasXml(new TextDecoder('utf-8').decode(await zlib(await bytes(f, o, f.size))))); }
    throw estragado();
  }
  /* ---- a parte da tela ---- */
  const ehNki = (f) => /\.nki$/i.test(f.name);
  /* abre o que a pessoa escolheu; as gravacoes podem ter vindo junto, na mesma escolha */
  async function escolhidos(fs) { const t = await abre(fs.find(ehNki)); t.pasta(fs); if (t.fechadas()) throw erro('protegido', T('as gravações deste timbre estão num pacote do Kontakt (.nkx), e o site não abre esse tipo de arquivo', 'the recordings for this sound are inside a Kontakt package (.nkx), and the site does not open that kind of file')); return t; }
  /* as gravacoes estao fora do .nki: pede a pasta dentro de "caixa" e chama pronto(faltam) quando achar alguma */
  function pede(caixa, t, pronto) {
    const n = t.faltam().length, tot = t.arqs.length, el = (q, x) => { const e = document.createElement(q); if (x) e.textContent = x; return e; };
    caixa.innerHTML = '';
    if (!n) return pronto(0);
    const p = el('p', T(`Falta a pasta das gravações. O .nki só diz onde elas estão: ${tot > 1 ? 'são ' + tot + ' arquivos, e um deles é' : 'é o arquivo'} ${arqDe(t.faltam()[0])}. A pasta costuma se chamar Samples e ficar perto do .nki.`,
      `The folder with the recordings is missing. The .nki only says where they are: ${tot > 1 ? tot + ' files, and one of them is' : 'the file is'} ${arqDe(t.faltam()[0])}. The folder is usually called Samples and sits near the .nki.`));
    const li = el('div'), ms = el('div'), av = el('p', T('O navegador pode perguntar se você quer fazer upload dos arquivos. Pode aceitar: ele só está pedindo para ler, e nada sai do seu aparelho.', 'The browser may ask whether you want to upload the files. You can accept: it is only asking to read them, and nothing leaves your device.'));
    p.className = 'sub recado'; av.className = 'sub'; li.className = 'linha'; ms.className = 'sub recado'; ms.setAttribute('role', 'status');
    for (const [rot, dir] of [[T('Escolher a pasta', 'Choose the folder'), true], [T('Escolher os arquivos', 'Choose the files'), false]]) {
      const i = el('input'), b = el('button', rot);
      i.type = 'file'; i.multiple = true; i.hidden = true; if (dir) i.webkitdirectory = true;
      b.type = 'button'; if (dir) b.className = 'forte';
      b.onclick = () => i.click();
      i.onchange = () => {
        const f = t.pasta([...i.files]);
        i.value = '';
        if (f.length === tot) { ms.textContent = T(`Não achei as gravações aí. Procure a pasta que tem o arquivo ${arqDe(f[0])}.`, `The recordings are not there. Look for the folder that has the file ${arqDe(f[0])}.`); return; }
        caixa.innerHTML = '';
        pronto(f.length);
      };
      li.append(b, i);
    }
    caixa.append(p, li, av, ms);
  }
  /* a lista dos samples com a nota de cada um, para a pessoa conferir */
  function notas(caixa, t) {
    const el = (q, c, x) => { const e = document.createElement(q); if (c) e.className = c; if (x) e.textContent = x; return e; }, d = el('details'), duv = t.samples.filter((s) => !s.certa).length;
    d.style.marginTop = '12px';
    d.open = duv > 0 || t.samples.length < 7;
    d.append(el('summary', '', T('Conferir as notas', 'Check the notes')), el('p', 'sub', duv ? T(`Não tenho certeza de ${duv}: ${duv > 1 ? 'estão marcadas' : 'está marcada'} com “?”. Se a nota estiver errada, troque aqui. O dó central é C4.`, `I'm not sure about ${duv}: marked with “?”. If a note is wrong, change it here. Middle C is C4.`) : T('Se alguma nota estiver errada, troque aqui. O dó central é C4.', 'If a note is wrong, change it here. Middle C is C4.')));
    const cx = el('div'); cx.style.cssText = 'max-height:280px;overflow:auto';
    for (const s of [...t.samples].sort((a, b) => a.root - b.root)) {
      const li = el('label'), se = el('select'), nm = el('span', 'sub', (s.certa ? '' : '? ') + s.f.name);
      li.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:12px;padding:4px 8px 4px 0'; nm.style.cssText = 'margin:0;overflow-wrap:anywhere;min-width:0'; se.style.flex = 'none';
      for (let n = 21; n <= 108; n++) { const o = el('option', '', nota(n)); o.value = n; se.append(o); }
      se.value = Math.max(21, Math.min(108, s.root));
      se.onchange = () => { s.root = +se.value; s.certa = true; nm.textContent = s.f.name; t.monta(); };
      li.append(nm, se); cx.append(li);
    }
    d.append(cx); caixa.append(d);
  }
  const resta = (f) => (f ? T(` Faltaram ${f} ${f > 1 ? 'gravações' : 'gravação'}: as notas vizinhas cobrem.`, ` ${f} ${f > 1 ? 'recordings are' : 'recording is'} missing: the nearby notes will cover.`) : '');
  const api = {};
  root.Nki = api;
  Object.assign(api, { ehAudio, deAudios, notas, ouve, noNome, ehNki, escolhidos, pede, resta, abre, audio, Timbre, zonasDe, leitor, fastlz, zlib, pedacos, acha, arquivos, programa5, programasXml, hsin, caixa });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
