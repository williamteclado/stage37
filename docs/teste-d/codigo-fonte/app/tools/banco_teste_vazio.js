// SPDX-License-Identifier: GPL-3.0-only
// um banco so com o timbre mudo VAZIO em todos os pads (tudo do pendrive), para o roteiro sim/t80.txt; com MISTO, o pad 2 leva o
// DX PIANO. node app/tools/banco_teste_vazio.js SITE SAIDA.plb [MISTO]
const fs = require('fs'), path = require('path'), B = require(path.resolve(process.argv[2], 'banco.js'));
const sl = Array.from({ length: 16 }, B.vazio);
if (process.argv[4]) sl[1] = B.library(null, [], null).find((t) => t.name === 'DX PIANO');
const b = B.buildBank(sl, B.ctlPadrao(), Array(16).fill(0));
fs.writeFileSync(process.argv[3], Buffer.from(b)); console.log(b.length, 'bytes');
