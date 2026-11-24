// Lance le serveur en ligne de commande : npm run serveur
// Variables : PORT (5174), HOST (127.0.0.1 ; 0.0.0.0 pour ouvrir le réseau local), GC_DB (fichier de la base).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ouvrirBase } from '../core/db.js';
import { creerApi } from '../core/api.js';
import { demarrerServeur } from './serveur.js';

const racine = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.GC_DB || path.join(racine, 'donnees', 'gestion.db');
if (DB !== ':memory:') fs.mkdirSync(path.dirname(DB), { recursive: true });
const s = await demarrerServeur({ api: creerApi(ouvrirBase(DB)), port: Number(process.env.PORT || 5174), host: process.env.HOST || '127.0.0.1', racine: path.join(racine, 'dist') });
console.log(`GestionCommerciale : http://${s.host === '0.0.0.0' ? 'localhost' : s.host}:${s.port}`);
