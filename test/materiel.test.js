import test from 'node:test';
import assert from 'node:assert/strict';
import { trameDepuisBGRA, commandeTrame, ticketEscpos, impulsionTiroir } from '../core/escpos.js';
import { ligneAfficheur, commandeAfficheur, asciiSimple } from '../core/afficheur.js';
import { analyserPoids } from '../core/balance.js';

test('ESC/POS : trame 1 bit, tiroir, coupe', () => {
  // image 10 x 2 : première ligne noire, seconde blanche (BGRA)
  const bgra = Buffer.alloc(10 * 2 * 4, 255);
  for (let x = 0; x < 10; x++) { const i = x * 4; bgra[i] = bgra[i + 1] = bgra[i + 2] = 0; }
  const t = trameDepuisBGRA(10, 2, bgra);
  assert.equal(t.oct, 2);
  assert.deepEqual([...t.bits], [0xff, 0xc0, 0x00, 0x00], '10 points noirs puis ligne blanche');
  const cmd = commandeTrame(t);
  assert.deepEqual([...cmd.subarray(0, 8)], [0x1d, 0x76, 0x30, 0, 2, 0, 2, 0]);
  assert.equal(cmd.length, 8 + 4);
  const ticket = ticketEscpos({ trame: t, tiroir: true });
  assert.deepEqual([...ticket.subarray(0, 2)], [0x1b, 0x40], 'initialisation');
  assert.ok(ticket.includes(Buffer.from([0x1d, 0x56, 66, 3])), 'coupe');
  assert.deepEqual([...ticket.subarray(-5)], [...impulsionTiroir()], 'tiroir en dernier');
  assert.deepEqual([...impulsionTiroir()], [0x1b, 0x70, 0, 50, 250]);
  // transparent = blanc
  const transp = Buffer.alloc(8 * 4, 0);
  assert.deepEqual([...trameDepuisBGRA(8, 1, transp).bits], [0]);
  // bandes : 300 lignes = 3 commandes GS v 0
  const grande = trameDepuisBGRA(8, 300, Buffer.alloc(8 * 300 * 4, 0));
  assert.equal(commandeTrame(grande).length, 3 * 8 + 300);
});

test('afficheur client : lignes de 20 caractères, ASCII, protocoles', () => {
  assert.equal(ligneAfficheur('TOTAL', '1 250,00').length, 20);
  assert.equal(ligneAfficheur('TOTAL', '1250.00'), 'TOTAL        1250.00');
  assert.equal(ligneAfficheur('Lait demi-écrémé 1L très long nom', '95.00').length, 20);
  assert.equal(asciiSimple('Crème fraîche جنى'), 'Creme fraiche ???');
  const c = commandeAfficheur({ ligne1: 'BIENVENUE', ligne2: 'JANA' });
  assert.deepEqual([...c.subarray(0, 5)], [0x1b, 0x40, 0x1b, 0x51, 0x41]);
  assert.ok(c.includes(Buffer.from([0x1b, 0x51, 0x42])));
  assert.equal(commandeAfficheur({ ligne1: 'A', ligne2: 'B' }, 'simple')[0], 0x0c);
});

test('balance : formats de trames courants', () => {
  assert.deepEqual(analyserPoids('ST,GS,   1.250 kg\r\n'), { poids_kg: 1.25, stable: true });
  assert.deepEqual(analyserPoids('US,GS,   1.250 kg'), { poids_kg: 1.25, stable: false });
  assert.deepEqual(analyserPoids('wn00.250kg\r\n'), { poids_kg: 0.25, stable: true });
  assert.deepEqual(analyserPoids('1250 g'), { poids_kg: 1.25, stable: true });
  assert.deepEqual(analyserPoids('  0,500 kg\r\n  0,505 kg\r\n'), { poids_kg: 0.505, stable: true }, 'dernière trame');
  assert.equal(analyserPoids('bruit'), null);
});
