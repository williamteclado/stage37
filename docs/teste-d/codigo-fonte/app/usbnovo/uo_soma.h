/* o som do computador ou celular somado ao do teclado, sem degrau e sem passar do maximo (William, 01/01/2027: engasgo ao girar o K7).
 * uo_ga: o ganho no fim do bloco anterior; o de agora chega nele em rampa. uo_lim: o limitador da soma (1: nao mexe em nada) */
#define UO_TETO 8300000.0f                  /* o maximo que o teclado sozinho alcanca (app.c): sem o USB, o limitador nunca age */
#define UO_SUB 32u                           /* pedacos de 0,7 ms */
static float uo_ga, uo_lim = 1.0f;
static __attribute__((noinline)) void uo_limita(int32_t *o, uint32_t n)
{
    uint32_t k, i, nk = n / UO_SUB;
    float e[HALF_FRAMES / UO_SUB + 1u], l = uo_lim, g = uo_lim;
    int32_t pico = 0;
    for (k = 0; k < nk; k++) {
        int32_t p = 0;
        const int32_t *q = o + 2u * UO_SUB * k;
        for (i = 0; i < 2u * UO_SUB; i++) {
            int32_t a = q[i] < 0 ? -q[i] : q[i];
            p = a > p ? a : p;
        }
        pico = p > pico ? p : pico;
        l += (1.0f - l) * 0.0024f;           /* volta em ~0,3 s */
        if ((float)p * l > UO_TETO)
            l = UO_TETO / (float)p;
        e[k] = l;
    }
    if (uo_lim >= 1.0f && pico <= (int32_t)UO_TETO)
        return;
    e[nk] = e[nk - 1u];
    for (k = 0; k < nk; k++) {               /* de um pedaco para o outro em linha reta, ja baixo quando o pico chega */
        float d = ((e[k] < e[k + 1u] ? e[k] : e[k + 1u]) - g) * (1.0f / (float)UO_SUB);
        int32_t *q = o + 2u * UO_SUB * k;
        for (i = 0; i < 2u * UO_SUB; i++) {
            float y;
            if (!(i & 1u))
                g += d;
            y = (float)q[i] * g;
            q[i] = y > 8388607.0f ? 8388607 : y < -8388607.0f ? -8388607 : (int32_t)y;
        }
    }
    uo_lim = g > 0.9995f ? 1.0f : g;
}
