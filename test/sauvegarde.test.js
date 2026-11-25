import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { sauvegarder, listerSauvegardes, sauvegardeDuJourManquante } from '../core/sauvegarde.js';

test('sauvegarde quotidienne : copie lisible, 30 conservées, une seule par jour, manuelle en plus', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jana-sv-'));
  const fichierBase = path.join(dir, 'gestion.db');
  const db = ouvrirBase(fichierBase);
  const api = creerApi(db);
  const admin = api.login({ login: 'admin', mdp: 'admin' });
  api.tiers_enregistrer({ code: 'C1', type: 'C', nom_fr: 'Client sauvegardé' }, admin);
  const sv = path.join(dir, 'sauvegardes');
  assert.equal(sauvegardeDuJourManquante(sv, new Date(2026, 10, 25)), true);
  sauvegarder(db, sv, { maintenant: new Date(2026, 10, 25, 9, 0) });
  sauvegarder(db, sv, { maintenant: new Date(2026, 10, 25, 18, 0) });      // même jour : écrase
  assert.equal(listerSauvegardes(sv).length, 1);
  assert.equal(sauvegardeDuJourManquante(sv, new Date(2026, 10, 25)), false);
  sauvegarder(db, sv, { maintenant: new Date(2026, 10, 25, 18, 5, 7), manuelle: true });
  assert.equal(listerSauvegardes(sv).length, 2);
  // la copie contient les données et s'ouvre indépendamment
  const copie = new DatabaseSync(path.join(sv, 'jana-2026-11-25.db'));
  assert.equal(copie.prepare("SELECT nom_fr FROM tiers WHERE code = 'C1'").get().nom_fr, 'Client sauvegardé');
  assert.equal(copie.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  copie.close();
  // rotation : 35 jours → 30 conservés, les plus récents
  for (let i = 1; i <= 35; i++) sauvegarder(db, sv, { maintenant: new Date(2026, 11, i), garder: 30 });
  const l = listerSauvegardes(sv);
  assert.equal(l.length, 30);
  assert.equal(l[0].date, '2027-01-04', 'la plus récente (le 35 décembre = 4 janvier)');
  assert.ok(l.every((x) => !x.fichier.endsWith('.tmp')));
});
