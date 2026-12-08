// Démonstration simulée de Jana de bout en bout + captures (kit commercial).
// Usage : node kit/outils/captures.cjs <fr|ar> <dossier de sortie>   (Electron en mode évaluation déjà lancé, débogage sur le port 9402)
// Données entièrement fictives (magasin « Supérette Le Palmier », produits et clients de démonstration, aucun téléphone).
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'fr';
const SORTIE = process.argv[3];
fs.mkdirSync(SORTIE, { recursive: true });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const journal = []; let P;

const CSS_PROPRE = '.bandeau.essai { display: none !important; } .connexion .doux.petit { display: none !important; } *::-webkit-scrollbar { display: none !important; } * { scrollbar-width: none !important; }';   // pas de compte à rebours sur les captures
async function brut(nom) { await pause(500); await P.screenshot({ path: path.join(SORTIE, `${nom}.png`), type: 'png' }); journal.push(nom); }
async function essayer(nom, f) { try { await f(); } catch (e) { console.log(`✗ ${nom} : ${String(e.message).split('\n')[0].slice(0, 160)}`); } }
const A = (m, a) => P.evaluate(async ([m, a]) => { const r = await window.gc.appel(m, a); if (r && r.erreur) throw new Error(`${m} : ${r.erreur}`); return r && r.ok; }, [m, a]);
const menu = async (i) => { await P.locator('.lateral button').nth(i).click(); await pause(900); };
const onglet = async (i) => { await P.locator('.onglets button').nth(i).click(); await pause(900); };
async function connecter(login) {
  await P.evaluate(() => { try { window.gc.appel('logout'); } catch { /* ignoré */ } });
  await P.reload(); await pause(2200);
  await P.locator('input').first().fill(login); await P.locator('input[type=password]').fill('demo'); await P.locator('button.primaire').click();
  await P.locator('.lateral').waitFor({ timeout: 15000 }); await pause(1200);
}
async function langue(l, theme = 'clair') {
  await P.evaluate(([l, t]) => { localStorage.setItem('gc_langue', l); localStorage.setItem('gc_theme', t); }, [l, theme]);
  await P.reload(); await pause(2200); await P.addStyleTag({ content: CSS_PROPRE });
}

(async () => {
  let b; for (let i = 0; i < 40; i++) { try { b = await chromium.connectOverCDP('http://localhost:9402'); break; } catch { await pause(1000); } }
  P = b.contexts()[0].pages()[0];
  P.on('pageerror', (e) => journal.push(`ERREUR JS : ${e.message}`));
  P.on('console', (m) => { if (m.type() === 'error') journal.push(`ERREUR console : ${m.text().slice(0, 160)}`); });
  // 1366 × 900 à densité 2 : la mise en page de la caisse est celle d'un vrai poste ; réduit ensuite à 1100 px de large (kit/outils/convertir.py)
  const cdp = await P.context().newCDPSession(P);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 2, mobile: false });
  await langue(LANG);
  await essayer('connexion', () => brut('00-connexion'));
  await P.locator('input').first().fill('demo'); await P.locator('input[type=password]').fill('demo'); await P.locator('button.primaire').click();
  await P.locator('.lateral').waitFor({ timeout: 15000 }); await pause(1500); await P.addStyleTag({ content: CSS_PROPRE });

  // ---- Magasin fictif et profils (administrateur) ----
  await A('parametres_ecrire', { societe_nom: 'Supérette Le Palmier', societe_adresse: '12 rue des Oliviers, Ville-Exemple', societe_tel: '', ticket_pied: 'Merci de votre visite — شكرا لزيارتكم' });
  const comptes = [['vente', 'Amel — ventes', 'ventes'], ['achat', 'Nabil — achats', 'achats'], ['tresor', 'Lina — trésorerie', 'tresorerie'], ['stock', 'Sami — stock', 'stock'], ['caisse', 'Yara — caisse', 'caissier']];
  const ids = {};
  for (const [login, nom, role] of comptes) ids[login] = await A('users_enregistrer', { login, mdp: 'demo', nom, role, actif: 1 });
  const profils = await A('profils_liste');
  const modules = profils.profils.find((p) => p.id === 'role:caissier').modules;
  await A('acces_ecrire', { id: ids.caisse, modules, droits: {}, plafonds: { remise_max: 5, annulation_max: 500, ecart_max: 50 }, depots: [] });   // la caisse ne dépasse pas 5 % de remise seule
  // Activité : chèques, charge, perte, ajustement
  const clients = await A('tiers_liste', { type: 'C' }); const fourn = await A('tiers_liste', { type: 'F' });
  const arts = (await A('articles_liste', {})).filter((x) => x.code !== 'DIVERS');
  const chq = async (o) => A('reglements_enregistrer', { compte_id: 1, mode: 'C', ...o });
  const c1 = await chq({ tiers_id: clients[2].id, sens: 'E', montant: 18500, num_piece: '0142587', cheque_echeance: '2026-11-20', cheque_banque: 'Banque Exemple' });
  const c2 = await chq({ tiers_id: clients[3].id, sens: 'E', montant: 32000, num_piece: '0142611', cheque_echeance: '2027-01-15', cheque_banque: 'Banque Exemple' });
  const c3 = await chq({ tiers_id: clients[1].id, sens: 'E', montant: 7400, num_piece: '0098310', cheque_banque: 'Caisse Exemple' });
  await chq({ tiers_id: fourn[0].id, sens: 'S', montant: 24000, num_piece: '0560021' });
  await A('cheque_statut', { id: c3.id, statut: 'remis', banque: 'Caisse Exemple' }); await A('cheque_statut', { id: c3.id, statut: 'encaisse' });
  await A('cheque_statut', { id: c1.id, statut: 'remis', banque: 'Banque Exemple' });
  await A('charge_ajouter', { designation: 'Loyer du magasin', montant: 35000, type: 'loyer' });
  await A('perte_declarer', { article_id: arts[17].id, qte: 3, type: 'perime', note: 'Date dépassée' });
  await A('stock_ajuster', { article_id: arts[4].id, depot_id: 1, qte_reelle: 6, note: 'Inventaire' });
  // Ventes de la caissière (dont une remise validée par un responsable et une annulation) + échecs de connexion
  await P.evaluate(() => window.gc.appel('logout'));
  for (let i = 0; i < 3; i++) await P.evaluate(() => window.gc.appel('login', { login: 'caisse', mdp: 'faux' }));
  await P.evaluate(() => window.gc.appel('login', { login: 'caisse', mdp: 'demo' }));
  await A('pos_ouvrir', { fond: 5000 });
  const vendre = (lignes, extra = {}) => A('pos_valider_ticket', { lignes, paiements: [{ mode: 'E', montant: 20000 }], ...extra });
  await vendre([{ article_id: arts[30].id, qte: 4 }, { article_id: arts[16].id, qte: 2 }, { article_id: arts[4].id, qte: 1 }]);
  await vendre([{ article_id: arts[10].id, qte: 6 }, { article_id: arts[12].id, qte: 2 }]);
  await vendre([{ article_id: arts[2].id, qte: 1 }, { article_id: arts[33].id, qte: 2 }], { remise_pct: 10, superviseur: { login: 'vente', mdp: 'demo' } });
  const t4 = await vendre([{ article_id: arts[7].id, qte: 3 }]);
  await A('pos_annuler_ticket', { id: t4.document.id, superviseur: { login: 'vente', mdp: 'demo' } });
  await vendre([{ article_id: arts[20].id, qte: 3 }, { article_id: arts[26].id, qte: 1 }]);
  await P.evaluate(() => window.gc.appel('logout'));

  // ---- Administrateur : tout parcourir ----
  await connecter('demo'); await P.addStyleTag({ content: CSS_PROPRE });
  await essayer('accueil', async () => { await brut('01-tableau'); });
  await essayer('caisse', async () => {
    await menu(1); await brut('02-caisse-ouverture');
    await P.locator('input[type=number]').first().fill('5000'); await P.locator('button.primaire').first().click(); await pause(1500);
    const tuiles = P.locator('.grille-articles .carte-article');
    for (const i of [0, 3, 6, 9]) await tuiles.nth(i).click().catch(() => {});
    await pause(500); await brut('03-caisse-vente');
    await P.locator('button.payer').first().click(); await pause(900); await brut('04-caisse-paiement');
    await P.locator('.rapides button').first().click(); await pause(400);
    await P.locator('.paiement-droite button.primaire.payer').click(); await pause(1200); await brut('05-caisse-ticket');
    await P.locator('.succes').first().locator('xpath=ancestor::*[contains(@class,"modal") or @role="dialog"][1]').locator('button.primaire').click().catch(() => P.keyboard.press('Escape')); await pause(700);
  });
  await essayer('ventes', async () => { await menu(2); await brut('06-ventes'); await P.locator('tbody tr.cliquable').first().click(); await pause(1000); await brut('07-facture'); await P.keyboard.press('Escape'); await pause(500); });
  await essayer('achats', async () => { await menu(3); await brut('08-achats'); await onglet(1); await pause(1200); await brut('09-a-commander'); });
  await essayer('clients', async () => { await menu(4); await brut('10-clients'); await P.locator('tbody tr.cliquable').first().click(); await pause(900); await brut('11-fiche-client'); await P.keyboard.press('Escape'); });
  await essayer('fournisseurs', async () => { await menu(5); await brut('12-fournisseurs'); });
  await essayer('articles', async () => { await menu(7); await brut('13-articles'); await P.locator('tbody tr.cliquable').first().click(); await pause(1000); await brut('14-fiche-article'); await P.keyboard.press('Escape'); });
  await essayer('stock', async () => { await menu(8); await brut('15-stock'); await onglet(1); await pause(900); await brut('16-inventaire'); await onglet(2); await pause(900); await brut('17-transfert'); });
  await essayer('tresorerie', async () => { await menu(9); await brut('18-tresorerie'); await P.locator('.onglets button').nth(1).click(); await pause(1100); await brut('19-cheques'); });
  await essayer('rapports', async () => {
    await menu(10); await pause(900);
    await P.locator('.periodes button').first().click(); await pause(1000); await brut('20-rapports-ventes');
    const groupe = async (txt) => { await P.locator('.periodes button', { hasText: txt }).first().click(); await pause(1100); };
    await groupe(LANG === 'fr' ? 'Caisse par vendeur' : 'الصندوق حسب البائع'); await brut('21-rapport-caisse');
    await groupe(LANG === 'fr' ? 'Analyse ABC' : 'تحليل ABC'); await brut('22-rapport-abc');
    await groupe(LANG === 'fr' ? 'Flux de trésorerie' : 'التدفق النقدي'); await brut('23-rapport-flux');
    await P.locator('.onglets button').nth(1).click(); await pause(1500); await brut('24-controle');
  });
  await essayer('parametres', async () => {
    await menu(11); await pause(700);
    await P.locator('.onglets button', { hasText: LANG === 'fr' ? 'Utilisateurs' : 'المستخدمون' }).first().click(); await pause(900); await brut('25-utilisateurs');
    await P.locator('tbody tr.cliquable').nth(5).click(); await pause(1200); await brut('26-droits'); await P.keyboard.press('Escape'); await pause(400);
    await P.locator('.onglets button', { hasText: LANG === 'fr' ? 'Profils' : 'الملفات' }).first().click(); await pause(900); await brut('27-profils');
    await P.locator('.onglets button', { hasText: LANG === 'fr' ? 'Sauvegarde' : 'النسخ' }).first().click(); await pause(1000); await brut('28-sauvegarde');
    await P.locator('.onglets button', { hasText: LANG === 'fr' ? 'Plusieurs caisses' : 'عدة' }).first().click(); await pause(1000); await brut('29-reseau');
  });
  // thème sombre
  await essayer('sombre', async () => { await langue(LANG, 'sombre'); await menu(0); await pause(1200); await brut('30-tableau-sombre'); await menu(1); await pause(1200); await brut('31-caisse-sombre'); });
  await langue(LANG, 'clair');

  // ---- Chaque profil : écran d'accueil et ses menus ----
  const PROFILS = [['vente', '40', 'Ventes', 'المبيعات'], ['achat', '41', 'Achats', 'المشتريات'], ['tresor', '42', 'Trésorerie', 'الخزينة'], ['stock', '43', 'Stock', 'المخزون'], ['caisse', '44', 'Caisse', 'نقطة البيع']];
  for (const [login, n, fr, ar] of PROFILS) {
    await essayer(`profil ${login}`, async () => {
      await connecter(login); await P.addStyleTag({ content: CSS_PROPRE }); await brut(`${n}-profil-${login}`);
      await P.locator('.lateral button', { hasText: LANG === 'fr' ? fr : ar }).first().click(); await pause(1200);
      if (login === 'achat') { await P.locator('.onglets button').nth(1).click(); await pause(1200); }
      if (login === 'caisse') { await P.getByRole('button', { name: LANG === 'fr' ? /Bilan de caisse/ : /كشف/ }).first().click(); await pause(1200); }
      await brut(`${n}b-profil-${login}-tache`);
    });
  }
  fs.writeFileSync(path.join(SORTIE, '_journal.txt'), journal.join('\n'));
  console.log(`${LANG} : ${journal.filter((x) => !x.startsWith('ERREUR')).length} captures ; ${journal.filter((x) => x.startsWith('ERREUR')).length} erreur(s)`);
  process.exit(0);
})().catch((e) => { console.log('ÉCHEC', e.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
