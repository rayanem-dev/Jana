import { useState } from 'react';
import { createPortal } from 'react-dom';
import { appel } from '../api';
import { useLangue, useT } from '../i18n';
import { Champ, Erreur, Modal, msg, qfmt, useCharge } from '../ui';
import { exporterCsv } from '../rapports';

type S = { id: number; code: string; designation_fr: string; unite: string; qte: number };
type Bon = { date: string; source_nom: string; dest_nom: string; lignes: { article_id: number; code: string; designation_fr: string; unite: string; qte: number }[] };

/**
 * Transfert de stock entre deux dépôts : plusieurs articles d'un coup, un seul bon.
 * La quantité de chaque ligne est préremplie avec le stock disponible du dépôt source ; le bouton reste grisé
 * tant qu'une ligne cochée est invalide, avec le message sous la ligne concernée.
 */
export default function Transfert() {
  const t = useT();
  const { langue } = useLangue();
  const [depots] = useCharge<{ id: number; nom_fr: string }[]>(() => appel('depots_liste'), [], []);
  const [source, setSource] = useState<number | ''>('');
  const [dest, setDest] = useState<number | ''>('');
  const [rech, setRech] = useState('');
  const [coches, setCoches] = useState<Record<number, boolean>>({});
  const [qtes, setQtes] = useState<Record<number, number>>({});
  const [e, setE] = useState('');
  const [bon, setBon] = useState<Bon | null>(null);
  const src = Number(source || depots[0]?.id || 0);

  const [liste, recharger, err] = useCharge<S[]>(
    async () => (src ? (await appel<S[]>('stock_etat', { depot_id: src, recherche: rech })).filter((s) => s.qte > 0) : []),
    [src, rech], [],
  );

  const quantite = (s: S) => qtes[s.id] ?? s.qte; // préremplie avec le stock disponible
  const probleme = (s: S) => {
    const q = quantite(s);
    if (!(q > 0)) return t('tr_invalide');
    if (q > s.qte + 1e-9) return t('tr_insuffisant').replace('{n}', qfmt(s.qte));
    return '';
  };
  const choisies = liste.filter((s) => coches[s.id]);
  const messageGlobal = !src || !dest || src === dest ? t('tr_choisir_depots') : !choisies.length ? t('tr_aucune_selection') : '';
  const bloque = !!messageGlobal || choisies.some((s) => probleme(s));

  const changerSource = (v: number | '') => { setSource(v); setCoches({}); setQtes({}); setE(''); };
  const toutCocher = (oui: boolean) => setCoches(oui ? Object.fromEntries(liste.map((s) => [s.id, true])) : {});

  const valider = async () => {
    try {
      const r = await appel<Bon>('stock_transferer_lot', { depot_source: src, depot_dest: dest, lignes: choisies.map((s) => ({ article_id: s.id, qte: quantite(s) })) });
      setBon(r); setE(''); setCoches({}); setQtes({}); recharger();
    } catch (x) { setE(msg(x)); }
  };
  const exporter = (b: Bon) => exporterCsv(`${t('tr_bon')} ${b.date}`, [t('code'), t('designation'), t('qte')], b.lignes.map((l) => [l.code, l.designation_fr, l.qte]));
  const imprimer = () => (window.gc ? window.gc.imprimer('a4') : window.print());

  return (
    <>
      <div className="entete">
        <Champ label={t('tr_source')}>
          <select value={src || ''} onChange={(ev) => changerSource(ev.target.value ? Number(ev.target.value) : '')}>
            {depots.map((d) => <option key={d.id} value={d.id}>{d.nom_fr}</option>)}
          </select>
        </Champ>
        <Champ label={t('tr_dest')}>
          <select value={dest} onChange={(ev) => setDest(ev.target.value ? Number(ev.target.value) : '')}>
            <option value="">{t('tr_choisir')}</option>
            {depots.filter((d) => d.id !== src).map((d) => <option key={d.id} value={d.id}>{d.nom_fr}</option>)}
          </select>
        </Champ>
        <input className="recherche" placeholder={t('rechercher')} value={rech} onChange={(ev) => setRech(ev.target.value)} aria-label={t('rechercher')} />
        <div className="fin">
          <button onClick={() => toutCocher(true)}>{t('tr_tout_cocher')}</button>
          <button onClick={() => toutCocher(false)} disabled={!choisies.length}>{t('tr_tout_decocher')}</button>
        </div>
      </div>
      <Erreur texte={err || e} />
      <div className="tableau-wrap">
        <table className="tableau">
          <thead><tr><th /><th>{t('code')}</th><th>{t('designation')}</th><th className="num">{t('tr_dispo')}</th><th className="num">{t('tr_a_transferer')}</th></tr></thead>
          <tbody>
            {liste.map((s) => {
              const coche = !!coches[s.id]; const pb = coche ? probleme(s) : '';
              return (
                <tr key={s.id}>
                  <td><input type="checkbox" checked={coche} onChange={(ev) => setCoches({ ...coches, [s.id]: ev.target.checked })} aria-label={s.designation_fr} /></td>
                  <td>{s.code}</td>
                  <td>{s.designation_fr}{pb && <div className="neg" role="alert">{pb}</div>}</td>
                  <td className="num">{qfmt(s.qte)} {s.unite}</td>
                  <td className="num"><input type="number" step="any" min="0" style={{ width: 90, textAlign: 'end' }} value={quantite(s)} disabled={!coche} onChange={(ev) => setQtes({ ...qtes, [s.id]: Number(ev.target.value) })} aria-label={t('tr_a_transferer')} /></td>
                </tr>
              );
            })}
            {!liste.length && <tr><td colSpan={5} className="vide">{t('tr_aucun_stock')}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="pied" style={{ marginTop: 10, justifyContent: 'space-between' }}>
        <span>{choisies.length ? t('tr_resume').replace('{n}', String(choisies.length)) : messageGlobal}</span>
        <button className="primaire gros" disabled={bloque} onClick={valider}>{t('tr_valider')}</button>
      </div>

      {bon && (
        <Modal large titre={`${t('tr_fait')} — ${t('tr_bon')}`} onClose={() => setBon(null)}>
          <p>{t('tr_de')} : <strong>{bon.source_nom}</strong> → {t('tr_vers')} : <strong>{bon.dest_nom}</strong> · {bon.date}</p>
          <div className="tableau-wrap">
            <table className="tableau">
              <thead><tr><th>{t('code')}</th><th>{t('designation')}</th><th className="num">{t('qte')}</th></tr></thead>
              <tbody>{bon.lignes.map((l) => <tr key={l.article_id}><td>{l.code}</td><td>{l.designation_fr}</td><td className="num">{qfmt(l.qte)} {l.unite}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="pied">
            <button onClick={() => exporter(bon)}>{t('ta_exporter')}</button>
            <button onClick={imprimer}>{t('ta_imprimer')}</button>
            <button className="primaire" onClick={() => setBon(null)}>{t('fermer')}</button>
          </div>
        </Modal>
      )}
      {bon && createPortal(
        <div className="impression modele3" dir={langue === 'ar' ? 'rtl' : 'ltr'}>
          <h1>{t('tr_bon')}</h1>
          <p>{t('date')} : {bon.date}<br />{t('tr_de')} : {bon.source_nom} — {t('tr_vers')} : {bon.dest_nom}</p>
          <table>
            <thead><tr><th>{t('code')}</th><th>{t('designation')}</th><th className="num">{t('qte')}</th></tr></thead>
            <tbody>{bon.lignes.map((l) => <tr key={l.article_id}><td>{l.code}</td><td>{l.designation_fr}</td><td className="num">{qfmt(l.qte)} {l.unite}</td></tr>)}</tbody>
          </table>
          <div className="signatures"><div>{t('tr_signature_envoi')}</div><div>{t('tr_signature_reception')}</div></div>
        </div>, document.body)}
    </>
  );
}
