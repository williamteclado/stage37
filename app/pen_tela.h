/* SPDX-License-Identifier: GPL-3.0-only */
/* Stage 37: a tela e os botoes do pendrive (modo dos timbres). Incluido pelo app.c depois da tela de ajustes.
 *   SEQ          abre e fecha a tela do pendrive (abrir faz a porta USB procurar o pendrive; o computador deixa de ver o
 *                teclado ate fechar a tela com nada tocando)
 *   < >          a musica anterior / a proxima        SEQ PLAY  toca a escolhida / para
 *   K1           o volume da musica (so nesta tela; os outros knobs seguem como sempre)
 * Fora da tela, SEQ PLAY para a musica. Ir para o controlador (PATCH) para a musica e devolve a porta ao computador. */
#if PEN
static struct {
    uint8_t aberta, desenha, estado;
    uint32_t t;
    const char *aviso;                       /* o ultimo problema (WAV recusado...), ate a proxima acao */
} pt;

/* A medicao da leitura do pendrive (so no firmware de teste: compila.py --mede; e no simulador). Com a tela do pendrive
 * aberta e nada tocando, KNOB BANK liga e desliga. A cada volta do laco principal le um pedaco direto do pendrive, como
 * faria um timbre que toca lendo dele, em 4 fases de PM_MS que se repetem: 1 lugar em pedacos de 8 KB; 6 lugares (um
 * acorde de 6 notas) em pedacos de 8, 4 e 2 KB. De cada fase mostra os KB por segundo, o tempo medio e o pior de uma
 * leitura, e a maior espera entre duas leituras (o resto do laco principal: a tela, os botoes) */
#if defined(STAGE_PEN_MEDE) || defined(PLAT_HOST)
#define PEN_MEDE 1
#define PM_MS 4000u
#define PM_F 4
static const uint8_t PM_LUG[PM_F] = {1, 6, 6, 6}, PM_BL[PM_F] = {16, 16, 8, 4};
static struct {
    uint8_t on, fase, erro, tem;             /* tem: bit f = a fase f ja tem resultado */
    uint8_t cpu;
    uint32_t t0, ult;                        /* o comeco da fase e o fim da ultima leitura (ms; ult 0: nenhuma ainda) */
    uint32_t lba[6], n, us, pior, vao;       /* da fase: leituras, a soma e o pior (us), a maior espera (ms) */
    struct { uint16_t kbs, med, pior, vao; } r[PM_F];   /* KB/s; a leitura media e a pior (0,1 ms); a maior espera (ms) */
} pm;
static void pen_mede_fase(int f)
{
    pm.fase = (uint8_t)f;
    pm.n = pm.us = pm.pior = pm.vao = 0;
    pm.t0 = plat_ms();
    pm.ult = 0;
}
static void pen_mede_liga(int on)
{
    uint32_t i, s = pen_blocos();
    pm.on = 0;
    if (!on)
        return;
    pm.erro = pm.tem = 0;
    if (s < 4096u) {
        pm.erro = 1;
        return;
    }
    for (i = 0; i < 6u; i++)                 /* 6 lugares espalhados pelo pendrive */
        pm.lba[i] = ((i + 1u) * (s / 8u)) & ~63u;
    pm.on = 1;
    pen_mede_fase(0);
}
static void pen_mede_passo(void)             /* laco principal: uma leitura por volta */
{
    uint32_t now = plat_ms(), k = PM_BL[pm.fase], i = pm.n % PM_LUG[pm.fase], s = pen_blocos();
    int32_t us;
    if (pm.ult && now - pm.ult > pm.vao)
        pm.vao = now - pm.ult;
    if (pm.lba[i] + k > s)
        pm.lba[i] = 64u;
    us = pen_bruto(pm.lba[i], pen_anel, k);
    if (us < 0) {
        pm.on = 0, pm.erro = 1, pt.desenha = 1;
        return;
    }
    pm.lba[i] += k;
    pm.n++;
    pm.us += (uint32_t)us;
    if ((uint32_t)us > pm.pior)
        pm.pior = (uint32_t)us;
    now = plat_ms();
    pm.ult = nz_time(now);
    if (now - pm.t0 >= PM_MS) {
        uint32_t el = now - pm.t0, f = pm.fase;
        pm.r[f].kbs = (uint16_t)clamp((int)(pm.n * k * 500u / el), 0, 9999);       /* (k * 512 / 1024 KB) * 1000 / ms */
        pm.r[f].med = (uint16_t)clamp((int)(pm.us / pm.n / 100u), 0, 9999);
        pm.r[f].pior = (uint16_t)clamp((int)(pm.pior / 100u), 0, 9999);
        pm.r[f].vao = (uint16_t)clamp((int)pm.vao, 0, 9999);
        pm.tem |= (uint8_t)(1u << f);
        pm.cpu = (uint8_t)clamp((int)plat_cpu_pct(), 0, 100);
        pen_mede_fase((int)((f + 1u) % PM_F));
        pt.desenha = 1;
    }
}
static void pm_dec(char *t, uint32_t v)      /* 0,1 ms como "12,3" */
{
    num_(t, (int)(v / 10u));
    cat_(t, ",");
    num_(t, (int)(v % 10u));
}
static void pm_dir(int32_t x, int32_t y, const char *t, uint32_t cor)   /* alinhado a direita em x */
{
    cv_text(x - text_w(&F_TXT, t), y, &F_TXT, t, cor);
}
static void draw_mede(void)
{
    static const char *const LIN[PM_F] = {"1 x 8 KB", "6 x 8 KB", "6 x 4 KB", "6 x 2 KB"};
    char t[40] = "";
    int f;
    cv_begin(240, 92, K_FUNDO);
    carta(6, 0, 228, 90, K_CARTA);
    cv_text(18, 10, &F_CAMADA, "LEITURA", K_BRANCO);
    if (pm.erro) {
        cv_text(19, 46, &F_TXT, "N\xC3O CONSEGUI LER O PENDRIVE", RGB(235, 120, 90));
    } else if (pm.on) {
        cat_(t, "MEDINDO: FASE ");
        num_(t, pm.fase + 1);
        cat_(t, " DE 4");
        cv_text(19, 46, &F_TXT, t, K_VERDE);
        t[0] = 0;
        cat_(t, "CPU ");
        num_(t, pm.cpu);
        cat_(t, "%  \xB7  toque e veja os n\xFAmeros");
        cv_text(19, 64, &F_TXT, t, K_FRACO);
    } else {
        cv_text(19, 46, &F_TXT, "MEDI\xC7\xC3O PARADA", K_TEXTO);
    }
    cv_blit(0, 26);
    cv_begin(240, 92, K_FUNDO);
    carta(6, 0, 228, 90, K_CARTA);
    pm_dir(118, 6, "KB/s", K_FRACO);
    pm_dir(152, 6, "m\xE9" "d", K_FRACO);
    pm_dir(188, 6, "pior", K_FRACO);
    pm_dir(224, 6, "volta", K_FRACO);
    for (f = 0; f < PM_F; f++) {
        int y = 22 + f * 16;
        uint32_t cor = pm.on && f == pm.fase ? K_VERDE : K_TEXTO;
        cv_text(17, y, &F_TXT, LIN[f], cor);
        if (!(pm.tem >> f & 1u))
            continue;
        t[0] = 0, num_(t, pm.r[f].kbs), pm_dir(118, y, t, K_BRANCO);
        t[0] = 0, pm_dec(t, pm.r[f].med), pm_dir(152, y, t, K_TEXTO);
        t[0] = 0, pm_dec(t, pm.r[f].pior), pm_dir(188, y, t, K_TEXTO);
        t[0] = 0, num_(t, pm.r[f].vao), pm_dir(224, y, t, K_TEXTO);
    }
    cv_blit(0, 120);
    cv_begin(240, 28, K_FUNDO);
    cv_text(12, 6, &F_TXT, "tempos em ms  \xB7  KNOB BANK liga e para", K_FRACO);
    cv_blit(0, 212);
}
#else
#define PEN_MEDE 0
#endif

static void pen_corta(char *t, int32_t max)  /* encurta com ... ate caber */
{
    uint32_t n = 0;
    if (text_w(&F_TXT, t) <= max)
        return;
    while (t[n]) n++;
    while (n > 3u && text_w(&F_TXT, t) > max) {
        t[--n] = 0;
        if (n >= 3u) t[n - 1] = t[n - 2] = t[n - 3] = '.';
    }
}
static void pen_tempo(char *t, uint32_t s)
{
    num_(t, (int)(s / 60u));
    cat_(t, s % 60u < 10u ? ":0" : ":");
    num_(t, (int)(s % 60u));
}
static void draw_pen(void)
{
    char t[48] = "";
    int st = pen_estado(), i, top;
#if PEN_MEDE
    if (pm.on || pm.tem || pm.erro) {        /* a medicao no lugar da lista, ate fechar a tela */
        draw_mede();
        return;
    }
#endif
    cv_begin(240, 92, K_FUNDO);
    carta(6, 0, 228, 90, K_CARTA);
    cv_text(18, 10, &F_CAMADA, "PENDRIVE", K_BRANCO);
    if (pt.aviso) {
        cv_text(19, 46, &F_TXT, pt.aviso, RGB(235, 120, 90));
        cv_text(19, 64, &F_TXT, "converta no site (MP3 para WAV)", K_FRACO);
    } else if (st == PEN_ESPERA) {
        cv_text(19, 46, &F_TXT, "CONECTE O PENDRIVE", K_TEXTO);
        cv_text(19, 64, &F_TXT, "cabo Y com ponta USB-A", K_FRACO);
    } else if (st == PEN_LENDO) {
        cv_text(19, 46, &F_TXT, "LENDO O PENDRIVE...", K_TEXTO);
    } else if (st == PEN_SEM_FAT) {
        cv_text(19, 46, &F_TXT, "PENDRIVE SEM FAT32", RGB(235, 120, 90));
        cv_text(19, 64, &F_TXT, "formate em FAT32 no computador", K_FRACO);
    } else if (st == PEN_ERRO) {
        cv_text(19, 46, &F_TXT, "N\xC3O CONSEGUI LER O PENDRIVE", RGB(235, 120, 90));
    } else if (pen.atual >= 0) {
        cat_(t, "\xBB ");
        cat_(t, pen_nomes[pen.atual]);
        pen_corta(t, 196);
        cv_text(19, 46, &F_TXT, t, K_VERDE);
        t[0] = 0;
        pen_tempo(t, pen_seg(pen.total - pen.resta - (pa_w - pa_r)));
        cat_(t, " / ");
        pen_tempo(t, pen_seg(pen.total));
        cv_text(19, 64, &F_TXT, t, K_TEXTO);
    } else {
        num_(t, pen.n);
        cat_(t, pen.n == 1 ? " m\xFAsica" : " m\xFAsicas");
        if (pen.n >= PEN_N) cat_(t, " (as primeiras)");
        cv_text(19, 46, &F_TXT, pen.n ? t : "NENHUM .WAV NO PENDRIVE", pen.n ? K_TEXTO : K_FRACO);
        if (!pen.n) cv_text(19, 64, &F_TXT, "ponha os .wav fora de pastas", K_FRACO);
    }
    cv_blit(0, 26);
    cv_begin(240, 92, K_FUNDO);
    carta(6, 0, 228, 90, K_CARTA);
    top = pen.sel < 2 ? 0 : pen.sel - 2;
    if (top > (int)pen.n - 5) top = (int)pen.n - 5 < 0 ? 0 : (int)pen.n - 5;
    for (i = 0; i < 5 && top + i < (int)pen.n; i++) {
        int k = top + i, y = 6 + i * 16;
        t[0] = 0;
        cat_(t, pen_nomes[k]);
        pen_corta(t, 190);
        if (k == pen.sel)
            cv_rect(12, y - 1, 216, 15, K_VERDE2);
        if (k == pen.atual)
            cv_text(17, y, &F_TXT, "\xBB", K_VERDE);
        cv_text(29, y, &F_TXT, t, k == pen.sel ? K_BRANCO : K_TEXTO);
    }
    cv_blit(0, 120);
    cv_begin(240, 28, K_FUNDO);
    t[0] = 0;
    cat_(t, "< > escolhe  \xB7  PLAY toca  \xB7  K1 vol ");
    num_(t, pen.vol);
    cv_text(12, 6, &F_TXT, t, K_FRACO);
    cv_blit(0, 212);
}
static void pen_fecha_tela(void)
{
#if PEN_MEDE
    pm.on = pm.tem = pm.erro = 0;
#endif
    pt.aberta = 0;
    pt.aviso = 0;
    ui.full = 1;
    if (pen.atual < 0)
        pen_liga(0);                         /* nada tocando: a porta USB volta ao computador */
}
/* laco principal, a cada volta (app_loop; no simulador, a cada quadro): o pendrive e a musica */
static void pen_fundo(void)
{
    int st;
    pen_tarefa();
    st = pen_estado();
    if (st != pt.estado) {
        pt.estado = (uint8_t)st;
        if (st != PEN_PRONTO) {
#if PEN_MEDE
            pm.on = 0;
#endif
            pen.lido = 0;
            if (pen.atual >= 0) {
                pen_para(), ui.head = 1;
                if (!pt.aberta)
                    pen_liga(0);                 /* pendrive tirado tocando: a porta USB volta ao computador */
            }
        }
        pt.desenha = 1;
    }
    if (st == PEN_PRONTO && !pen.lido) {
        pen.lido = 1;
        pen_lista();
        if (pen.sel >= pen.n) pen.sel = 0;
        pt.desenha = 1;
    }
#if PEN_MEDE
    if (pm.on && st == PEN_PRONTO && pen.atual < 0)
        pen_mede_passo();
#endif
    if (pen.atual >= 0) {
        pen_enche();
        if (pen_acabou()) {                  /* chegou ao fim */
            pen_para();
            pt.desenha = ui.head = 1;
            if (!pt.aberta)
                pen_liga(0);
        }
    }
}
/* app_frame: a tela, quando aberta (a cada meio segundo enquanto toca, pelo tempo) */
static void pen_desenha(void)
{
    if (pt.desenha || (pen.atual >= 0 && plat_ms() - pt.t >= 500u)) {
        pt.desenha = 0;
        pt.t = plat_ms();
        draw_pen();
    }
}
/* os botoes; devolve 1 se a tela do pendrive esta aberta (os outros controles do modo dos timbres ficam de fora,
 * menos as teclas, os pads, os faders e os knobs K5 a K8) */
static int pen_botoes(uint32_t hit, uint32_t sh)
{
    int e;
    if (hit >> B_SEQ & 1u) {
        if (pt.aberta) {
            pen_fecha_tela();
            return 0;
        }
        pt.aberta = pt.desenha = 1;
        pt.aviso = 0;
        pen_liga(1);
        return 1;
    }
    if (!pt.aberta) {
        if ((hit >> B_PLAY & 1u) && pen.atual >= 0) {   /* fora da tela: PLAY so para */
            pen_para();
            ui.head = 1;
            pen_liga(0);
        }
        return 0;
    }
    if ((sh >> SB_LEFT & 1u) && pen.n)
        pen.sel = (uint8_t)(pen.sel ? pen.sel - 1 : pen.n - 1), pt.desenha = 1, pt.aviso = 0;
    if ((sh >> SB_RIGHT & 1u) && pen.n)
        pen.sel = (uint8_t)(pen.sel + 1 < pen.n ? pen.sel + 1 : 0), pt.desenha = 1, pt.aviso = 0;
#if PEN_MEDE
    if (sh >> SB_KNOB_BANK & 1u) {           /* a medicao da leitura: liga e para (com musica tocando, nao) */
        if (pm.on)
            pm.on = 0;
        else if (pen_estado() == PEN_PRONTO && pen.atual < 0)
            pen_mede_liga(1);
        pt.desenha = 1;
    }
    if (pm.on)                               /* medindo: < > e PLAY ficam de fora (o anel da musica e o da medicao) */
        hit &= ~(1u << B_PLAY), sh &= ~(1u << SB_LEFT | 1u << SB_RIGHT);
    else if ((hit >> B_PLAY & 1u) || (sh & (1u << SB_LEFT | 1u << SB_RIGHT)))
        pm.tem = pm.erro = 0, pt.desenha = 1;   /* a lista de volta */
#endif
    if (hit >> B_PLAY & 1u) {
        if (pen.atual >= 0 && pen.atual == pen.sel)
            pen_para();
        else if (pen.n && pen_estado() == PEN_PRONTO)
            pt.aviso = pen_toca(pen.sel);
        pt.desenha = ui.head = 1;
    }
    if ((e = plat_enc(EN_K1))) {
        pen.vol = (uint8_t)clamp(pen.vol + (e > 0 ? 2 : -2), 0, 100);
        pt.desenha = 1;
    }
    plat_enc(EN_K2), plat_enc(EN_K3), plat_enc(EN_K4);
    return 1;
}
#endif
