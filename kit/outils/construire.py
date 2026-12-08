#!/usr/bin/env python3
"""Construit le kit commercial : manuel PDF (fr, ar), flyer A5, dépliant A4 à deux plis, e-mails HTML, présentation PowerPoint.
Usage : python3 kit/outils/construire.py [manuel|flyer|depliant|emails|pptx|fiche|tout]
Pré-requis : captures converties (python3 kit/outils/convertir.py), playwright, python-pptx, segno."""
import sys, os, base64, io, json, html
sys.path.insert(0, os.path.dirname(__file__))
from contenu import *

RACINE = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
KIT = os.path.join(RACINE, 'kit')
POL = os.path.join(KIT, 'outils', 'polices')
esc = html.escape

def b64(p, mime): return f'data:{mime};base64,' + base64.b64encode(open(p, 'rb').read()).decode()
def img(p): return b64(p, 'image/jpeg' if p.endswith('.jpg') else 'image/png')

def polices():
    f = lambda n: b64(os.path.join(POL, n), 'font/woff2')
    return f"""
@font-face{{font-family:Jana;font-weight:400;src:url({f('cairo-arabic-400-normal.woff2')});unicode-range:U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE70-FEFF}}
@font-face{{font-family:Jana;font-weight:700;src:url({f('cairo-arabic-700-normal.woff2')});unicode-range:U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE70-FEFF}}
@font-face{{font-family:Jana;font-weight:400;src:url({f('inter-latin-400-normal.woff2')});unicode-range:U+0000-00FF,U+2000-206F,U+20AC}}
@font-face{{font-family:Jana;font-weight:700;src:url({f('inter-latin-700-normal.woff2')});unicode-range:U+0000-00FF,U+2000-206F,U+20AC}}
"""

BASE_CSS = polices() + f"""
:root{{--c:{COULEUR};--nuit:#10203a;--gris:#5b6675}}
*{{box-sizing:border-box}} body{{margin:0;font-family:Jana,sans-serif;color:#1d2530;font-size:11pt;line-height:1.5}}
h1,h2,h3{{line-height:1.2;margin:0}} .c{{color:var(--c)}}
"""

def qr_svg(url, taille=300):
    import segno
    b = io.BytesIO(); segno.make(url, error='m').save(b, kind='svg', scale=6, border=1, dark='#10203a', xmldecl=False, svgns=True)
    return b.getvalue().decode()

LOGO_C = lambda: img(os.path.join(RACINE, 'public', 'logo-jana-complet.png'))
LOGO = lambda: img(os.path.join(RACINE, 'public', 'logo-jana.png'))

def pdf(html_s, sortie, **_):
    import subprocess
    os.makedirs(os.path.dirname(sortie), exist_ok=True)
    tmp = sortie + '.html'; open(tmp, 'w', encoding='utf-8').write(html_s)
    js = "const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const p=await b.newPage();await p.goto('file://'+process.argv[1]);await p.waitForTimeout(500);await p.pdf({path:process.argv[2],printBackground:true,preferCSSPageSize:true});await b.close()})()"
    subprocess.run(['node', '-e', js, tmp, sortie], check=True, env={**os.environ, 'NODE_PATH': subprocess.run(['npm', 'root', '-g'], capture_output=True, text=True).stdout.strip()})
    os.remove(tmp)
    print('→', os.path.relpath(sortie, RACINE))

# ---------------------------------------------------------------- Manuel
def manuel(lang):
    rtl = lang == 'ar'; d = 'rtl' if rtl else 'ltr'; T = TITRES[lang]
    chap = MANUEL[lang]
    cap = os.path.join(KIT, 'captures', lang)
    css = BASE_CSS + """
@page{size:A4;margin:16mm 15mm 18mm}@page :first{margin:0}
.couv{height:297mm;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;background:linear-gradient(160deg,#0f2038,#10304a);color:#fff;padding:20mm;page-break-after:always}
.couv img{width:70mm;margin-bottom:12mm}.couv h1{font-size:30pt}.couv p{font-size:13pt;opacity:.9;max-width:140mm}.couv .v{margin-top:14mm;font-size:10pt;opacity:.7}
.toc{page-break-after:always}.toc h2{font-size:22pt;color:var(--c);margin-bottom:8mm}.toc li{margin:3mm 0;font-size:13pt}
.chap{page-break-before:always}.chap h2{font-size:21pt;color:var(--c);border-bottom:3px solid var(--c);padding-bottom:3mm;margin-bottom:5mm}.chap>p{font-size:11.5pt;color:var(--gris)}
.step{break-inside:avoid;margin:7mm 0}.step h3{font-size:13pt;margin-bottom:2mm}.step h3 b{display:inline-block;background:var(--c);color:#fff;border-radius:50%;width:7mm;height:7mm;line-height:7mm;text-align:center;font-size:10pt;margin-inline-end:2.5mm}
.step p{margin:0 0 3mm}.step img{width:100%;border:1px solid #d8dee6;border-radius:3px}
.note{font-size:9.5pt;color:var(--gris);margin-top:10mm}
"""
    toc = ''.join(f'<li>{i+1}. {esc(c[0])}</li>' for i, c in enumerate(chap))
    body = f'<section class="couv"><img src="{LOGO_C()}"><h1>{T["manuel"]}</h1><p>{esc(ACCROCHE[lang])}</p><div class="v">{SITE} · {MAIL}</div></section>'
    body += f'<section class="toc"><h2>{T["sommaire"]}</h2><ol style="list-style:none;padding:0">{toc}</ol><p class="note">{esc(T["demo"])}</p><p class="note">{esc(INTRO[lang])}</p></section>'
    for i, (titre, intro, steps) in enumerate(chap):
        body += f'<section class="chap"><h2>{i+1}. {esc(titre)}</h2><p>{esc(intro)}</p>'
        for j, (im, t, tx) in enumerate(steps):
            body += f'<div class="step"><h3><b>{j+1}</b>{esc(t)}</h3><p>{esc(tx)}</p><img src="{img(os.path.join(cap, im + ".jpg"))}"></div>'
        body += '</section>'
    body += f'<section class="chap"><h2>{T["contact"]}</h2><p>{MAIL} · {SITE}</p><p>{esc(EVAL[lang])}</p></section>'
    pdf(f'<!doctype html><html lang="{lang}" dir="{d}"><meta charset="utf-8"><style>{css}</style><body>{body}</body></html>',
        os.path.join(KIT, 'manuel', f'jana-manuel-{lang}.pdf'))

# ---------------------------------------------------------------- Flyer A5 (recto fr, verso ar) et dépliant A4
def face_flyer(lang):
    d = 'rtl' if lang == 'ar' else 'ltr'
    pts = [t for t, _ in THEMES[lang]][:5]
    shot = img(os.path.join(KIT, 'vitrine', f'jana-tableau-{lang}.jpg'))
    return f"""<section class="f" dir="{d}" lang="{lang}"><div class="top"><img src="{LOGO_C()}" class="lg"><h1>{esc(ACCROCHE[lang])}</h1></div>
<img class="shot" src="{shot}"><ul>{''.join(f'<li>{esc(p)}</li>' for p in pts)}</ul>
<div class="bas"><div><b>{esc(EVAL[lang])}</b><br>{SITE}<br><small>{esc(TARIFS[lang])}</small></div><div class="qr">{qr_svg(SITE)}</div></div></section>"""

CSS_FLYER = BASE_CSS + """
@page{size:148mm 210mm;margin:0}
.f{width:148mm;height:210mm;page-break-after:always;display:flex;flex-direction:column;overflow:hidden;background:#fff}
.top{background:linear-gradient(160deg,#0f2038,#10304a);color:#fff;padding:7mm 10mm 5mm;text-align:center}.top .lg{width:30mm;margin-bottom:3mm}.top h1{font-size:13pt;font-weight:700}
.shot{width:104mm;margin:3mm auto 2mm;border:1px solid #d8dee6;border-radius:3px;box-shadow:0 2px 8px #0002}
ul{margin:0 10mm;padding-inline-start:5mm;font-size:10.5pt;flex:1}li{margin:1mm 0}li::marker{color:var(--c)}
.bas{display:flex;justify-content:space-between;align-items:center;background:#eef6f5;padding:4mm 10mm;font-size:11pt;border-top:3px solid var(--c)}.bas small{color:var(--gris)}.qr svg{width:24mm;height:24mm}
"""

def flyer():
    pdf(f'<!doctype html><html><meta charset="utf-8"><style>{CSS_FLYER}</style><body>{face_flyer("fr")}{face_flyer("ar")}</body></html>',
        os.path.join(KIT, 'flyer', 'jana-flyer-A5-recto-fr-verso-ar.pdf'))

def depliant():
    # A4 paysage, trois volets de 99 mm. Recto : couverture | à l'intérieur gauche (retour) | 4e de couverture... Convention : page 1 = extérieur, page 2 = intérieur.
    def volet(contenu, cls=''): return f'<div class="v {cls}">{contenu}</div>'
    def th(lang, i):
        t, pts = THEMES[lang][i]; return f'<h3>{esc(t)}</h3><ul>{"".join(f"<li>{esc(p)}</li>" for p in pts[:3])}</ul>'
    def inter(lang):
        d = 'rtl' if lang == 'ar' else 'ltr'
        return ''.join(volet(f'<div dir="{d}" lang="{lang}">{th(lang, i)}{th(lang, i+1)}{th(lang, i+2)}</div>') for i in (0, 3, 6)) if lang == 'fr' else ''.join(volet(f'<div dir="rtl" lang="ar">{th("ar", i)}{th("ar", i+1)}{th("ar", i+2)}</div>') for i in (6, 3, 0))
    sf = img(os.path.join(KIT, 'vitrine', 'jana-caisse-fr.jpg')); sa = img(os.path.join(KIT, 'vitrine', 'jana-caisse-ar.jpg'))
    ext = (volet(f'<div dir="rtl" lang="ar"><h3>{esc(NOM["ar"])}</h3><p>{esc(INTRO["ar"])}</p><img class="s" src="{sa}"></div>') +
           volet(f'<div class="cv"><img src="{LOGO_C()}" class="lg"><p>{esc(ACCROCHE["fr"])}</p><p dir="rtl">{esc(ACCROCHE["ar"])}</p></div>', 'nuit') +
           volet(f'<div dir="ltr" lang="fr"><h3>{NOM["fr"]}</h3><p>{esc(INTRO["fr"])}</p><img class="s" src="{sf}"></div>'))
    # Volet de contact au dos (3e volet de la face extérieure remplacé : on garde le QR dans l'intérieur)
    contact = f'<div class="ct"><div class="qr">{qr_svg(SITE)}</div><b>{esc(EVAL["fr"])}</b><br><b dir="rtl">{esc(EVAL["ar"])}</b><br>{SITE}<br><small>{esc(TARIFS["fr"])} · {esc(TARIFS["ar"])}</small></div>'
    ext = (volet(f'<div dir="ltr" lang="fr">{contact}</div>') +
           volet(f'<div class="cv"><img src="{LOGO_C()}" class="lg"><p>{esc(ACCROCHE["fr"])}</p><p dir="rtl">{esc(ACCROCHE["ar"])}</p></div>', 'nuit') +
           volet(f'<div dir="ltr" lang="fr"><h3>{NOM["fr"]}</h3><p>{esc(INTRO["fr"])}</p><img class="s" src="{sf}"></div>'))
    css = BASE_CSS + """
@page{size:297mm 210mm;margin:0}
.p{width:297mm;height:210mm;display:flex;page-break-after:always;overflow:hidden}
.v{width:99mm;height:210mm;padding:10mm 8mm;font-size:9.5pt;overflow:hidden}.v h3{font-size:12pt;color:var(--c);margin:3mm 0 1.5mm}.v ul{margin:0;padding-inline-start:4.5mm}.v li{margin:.8mm 0}.v li::marker{color:var(--c)}
.nuit{background:linear-gradient(160deg,#0f2038,#10304a);color:#fff;display:flex;align-items:center;text-align:center}.cv{width:100%}.cv .lg{width:56mm;margin-bottom:8mm}.cv p{font-size:12pt}
.s{width:100%;border:1px solid #d8dee6;border-radius:3px;margin-top:5mm}.ct{text-align:center;margin-top:30mm;font-size:11pt}.ct .qr svg{width:42mm;height:42mm;margin-bottom:6mm}.ct small{color:var(--gris)}
"""
    inter_html = (volet(f'<div dir="ltr" lang="fr">{th("fr",0)}{th("fr",1)}{th("fr",2)}</div>') + volet(f'<div dir="ltr" lang="fr">{th("fr",3)}{th("fr",4)}{th("fr",5)}</div>') + volet(f'<div dir="ltr" lang="fr">{th("fr",6)}{th("fr",7)}{th("fr",8)}</div>'))
    inter_ar = (volet(f'<div dir="rtl" lang="ar">{th("ar",6)}{th("ar",7)}{th("ar",8)}</div>') + volet(f'<div dir="rtl" lang="ar">{th("ar",3)}{th("ar",4)}{th("ar",5)}</div>') + volet(f'<div dir="rtl" lang="ar">{th("ar",0)}{th("ar",1)}{th("ar",2)}</div>'))
    # Page 1 (extérieur) : 4e de couverture ar | contact | couverture ; page 2 (intérieur) : français ; page 3 : arabe
    ext = (volet(f'<div dir="rtl" lang="ar"><h3>{NOM["ar"]}</h3><p>{esc(INTRO["ar"])}</p><img class="s" src="{sa}"></div>') +
           volet(contact) + volet(f'<div class="cv"><img src="{LOGO_C()}" class="lg"><p>{esc(ACCROCHE["fr"])}</p><p dir="rtl" lang="ar">{esc(ACCROCHE["ar"])}</p></div>', 'nuit'))
    pdf(f'<!doctype html><html><meta charset="utf-8"><style>{css}</style><body><div class="p">{ext}</div><div class="p">{inter_html}</div><div class="p">{inter_ar}</div></body></html>',
        os.path.join(KIT, 'depliant', 'jana-depliant-A4-deux-plis.pdf'))

# ---------------------------------------------------------------- E-mails HTML
EMAILS = {
 'fr': [
  ('premier-contact', 'Jana : la gestion de votre magasin, en français et en arabe', [
    'Bonjour,', 'Je me permets de vous présenter <b>Jana</b>, un logiciel de gestion commerciale pour Windows, pensé pour les magasins et commerces de proximité.',
    'LISTE:Une caisse tactile rapide, avec lecteur de codes-barres, tickets en attente et clôture de caisse|Ventes, factures, achats et stock dans un seul outil, y compris les chèques et les règlements|Un tableau de bord clair : chiffre d\'affaires, marge, créances, stock à commander|Chaque employé ne voit que ce que son rôle permet ; vos prix d\'achat restent confidentiels|Français et arabe (de droite à gauche), plusieurs caisses en réseau, sauvegarde automatique',
    'Je vous propose une <b>évaluation gratuite</b>, sans engagement : vous découvrez Jana sur un magasin fictif, puis nous regardons ensemble ce qui correspond à votre activité.',
    'CTA:Demander mon évaluation gratuite']),
  ('direction', 'Jana : garder la main sur votre magasin, même absent', [
    'Bonjour,', 'Vous dirigez un magasin et vous voulez savoir, sans être derrière chaque caisse, ce qui se vend, ce qui manque et où va l\'argent. C\'est ce que fait <b>Jana</b>.',
    'LISTE:Chiffre d\'affaires, panier moyen et marge de la journée, comparés à la période précédente|Clients à relancer, dettes fournisseurs et chèques à encaisser en un coup d\'œil|Contrôle des opérations sensibles : remises, annulations, connexions refusées, écarts de caisse|Droits par personne : plafond de remise, recours à un responsable, prix d\'achat masqués|Sauvegarde automatique chaque jour',
    'Je vous propose une <b>évaluation gratuite</b>, sans engagement, et une démonstration adaptée à votre activité.',
    'CTA:Demander mon évaluation gratuite']),
  ('relance', 'Jana : avez-vous pu regarder ?', [
    'Bonjour,', 'Je reviens vers vous au sujet de <b>Jana</b>, le logiciel de gestion commerciale que je vous ai présenté.',
    'LISTE:Évaluation gratuite, sans engagement, sur un magasin fictif|Une réponse à vos questions et une démonstration sur vos propres cas|Tarifs sur demande, adaptés à la taille de votre magasin',
    'Si le moment n\'est pas le bon, dites-le-moi simplement ; sinon, répondez à ce message et je prépare votre évaluation.',
    'CTA:Demander mon évaluation gratuite']),
 ],
 'ar': [
  ('premier-contact', 'جنى: تسيير متجرك بالعربية والفرنسية', [
    'السلام عليكم،', 'أودّ أن أعرض عليكم <b>جنى</b>، برنامج للتسيير التجاري على ويندوز، مصمَّم للمتاجر والمحلات التجارية.',
    'LISTE:صندوق باللمس سريع مع قارئ الباركود وتعليق التذاكر وإغلاق الصندوق|المبيعات والفواتير والمشتريات والمخزون في أداة واحدة، بما فيها الشيكات والتسديدات|لوحة قيادة واضحة: رقم الأعمال، الهامش، الديون، المخزون المطلوب طلبه|كل موظف يرى فقط ما يسمح به دوره، وأسعار الشراء تبقى سرية|العربية والفرنسية، عدة صناديق في شبكة، نسخ احتياطي تلقائي',
    'أقترح عليكم <b>تقييمًا مجانيًا</b> دون أي التزام: تكتشفون جنى على متجر وهمي، ثم نرى معًا ما يناسب نشاطكم.',
    'CTA:اطلب تقييمي المجاني']),
  ('direction', 'جنى: ابقَ متحكّمًا في متجرك حتى وأنت غائب', [
    'السلام عليكم،', 'تدير متجرًا وتريد أن تعرف، دون أن تقف عند كل صندوق، ما يُباع وما ينقص وأين تذهب الأموال. هذا ما يقوم به <b>جنى</b>.',
    'LISTE:رقم أعمال اليوم ومتوسط السلة والهامش، مقارنة بالفترة السابقة|الزبائن الواجب تذكيرهم وديون الموردين والشيكات للتحصيل في لمحة|مراقبة العمليات الحساسة: التخفيضات والإلغاءات ومحاولات الدخول المرفوضة وفوارق الصندوق|صلاحيات لكل شخص: سقف التخفيض، اللجوء إلى مسؤول، إخفاء أسعار الشراء|نسخ احتياطي تلقائي كل يوم',
    'أقترح عليكم <b>تقييمًا مجانيًا</b> دون التزام، وعرضًا يناسب نشاطكم.',
    'CTA:اطلب تقييمي المجاني']),
  ('relance', 'جنى: هل تسنّى لكم الاطلاع؟', [
    'السلام عليكم،', 'أعود إليكم بخصوص <b>جنى</b>، برنامج التسيير التجاري الذي عرضته عليكم.',
    'LISTE:تقييم مجاني دون التزام على متجر وهمي|إجابة عن أسئلتكم وعرض على حالاتكم الخاصة|الأسعار عند الطلب، حسب حجم متجركم',
    'إن لم يكن الوقت مناسبًا فأخبروني بذلك ببساطة؛ وإلا فردّوا على هذه الرسالة وأُعدّ تقييمكم.',
    'CTA:اطلب تقييمي المجاني']),
 ],
}

def emails():
    sig = SIGNATURE['fr']
    for lang, liste in EMAILS.items():
        d = 'rtl' if lang == 'ar' else 'ltr'
        for slug, objet, blocs in liste:
            corps = ''
            for b in blocs:
                if b.startswith('LISTE:'):
                    corps += '<ul style="margin:12px 0;padding-%s:22px">%s</ul>' % ('right' if lang == 'ar' else 'left', ''.join(f'<li style="margin:6px 0">{esc(x)}</li>' for x in b[6:].split('|')))
                elif b.startswith('CTA:'):
                    corps += f'<p style="margin:22px 0"><a href="mailto:{MAIL}?subject={esc(b[4:])}" style="background:{COULEUR};color:#fff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:bold;display:inline-block">{esc(b[4:])}</a></p>'
                else: corps += f'<p style="margin:12px 0">{b}</p>'
            page = f"""<!doctype html><html lang="{lang}" dir="{d}"><head><meta charset="utf-8"><title>{esc(objet)}</title></head>
<body style="margin:0;background:#f2f5f8;font-family:Segoe UI,Tahoma,Arial,sans-serif;color:#1d2530"><div style="max-width:620px;margin:0 auto;background:#fff">
<div style="background:#10203a;padding:22px;text-align:center"><span style="color:#fff;font-size:26px;font-weight:bold">Jana · جنى</span></div>
<div style="padding:26px 28px;font-size:15px;line-height:1.65">{corps}
<p style="margin:26px 0 0;color:#5b6675;font-size:13px">{esc(TARIFS[lang])}</p>
<p style="margin:22px 0 0">{'مع أطيب التحيات' if lang == 'ar' else 'Cordialement,'}<br><b>{sig[0]}</b> — {sig[1]}<br><a href="mailto:{sig[2]}" style="color:{COULEUR}">{sig[2]}</a><br><a href="{SITE}" style="color:{COULEUR}">{SITE}</a></p></div></div>
<!-- Objet : {esc(objet)} --></body></html>"""
            p = os.path.join(KIT, 'emails', f'{slug}-{lang}.html'); os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'w', encoding='utf-8').write(page); print('→', os.path.relpath(p, RACINE))

# ---------------------------------------------------------------- PowerPoint
def pptx_(lang):
    from pptx import Presentation
    from pptx.util import Mm, Pt
    from pptx.dml.color import RGBColor
    from pptx.enum.text import PP_ALIGN
    from pptx.oxml.ns import qn
    rtl = lang == 'ar'
    P = Presentation(); P.slide_width = Mm(338.67); P.slide_height = Mm(190.5)
    police = 'Cairo' if rtl else 'Inter'
    vert = RGBColor(0x1f, 0x8a, 0x7d); nuit = RGBColor(0x10, 0x20, 0x3a); blanc = RGBColor(255, 255, 255)

    def texte(sl, x, y, w, h, txt, taille, couleur=nuit, gras=False, centre=False, puces=False):
        tb = sl.shapes.add_textbox(Mm(x), Mm(y), Mm(w), Mm(h)); tf = tb.text_frame; tf.word_wrap = True
        lignes = txt if isinstance(txt, list) else [txt]
        for i, l in enumerate(lignes):
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            r = p.add_run(); r.text = ('• ' if puces else '') + l; f = r.font
            f.size = Pt(taille); f.bold = gras; f.color.rgb = couleur; f.name = police
            rpr = r._r.get_or_add_rPr(); rpr.set('lang', 'ar-SA' if rtl else 'fr-FR')
            if rtl:
                cs = rpr.makeelement(qn('a:cs'), {'typeface': 'Cairo'}); rpr.append(cs)
                p._p.get_or_add_pPr().set('rtl', '1')
            p.alignment = PP_ALIGN.CENTER if centre else (PP_ALIGN.RIGHT if rtl else PP_ALIGN.LEFT)
            p.space_after = Pt(6)
        return tb

    def fond(sl, c):
        sl.background.fill.solid(); sl.background.fill.fore_color.rgb = c
    vide = P.slide_layouts[6]
    # Couverture
    s = P.slides.add_slide(vide); fond(s, nuit)
    s.shapes.add_picture(os.path.join(RACINE, 'public', 'logo-jana-complet.png'), Mm(139), Mm(22), height=Mm(60))
    texte(s, 30, 92, 278, 40, ACCROCHE[lang], 28, blanc, True, True)
    texte(s, 30, 150, 278, 20, f'{EVAL[lang]}  ·  {SITE}', 16, RGBColor(0x8f, 0xd6, 0xcb), False, True)
    # Pourquoi
    s = P.slides.add_slide(vide); fond(s, blanc)
    texte(s, 20, 14, 298, 20, NOM[lang] + ' — ' + ('en un coup d\'œil' if not rtl else 'في لمحة'), 30, vert, True)
    texte(s, 20, 42, 298, 120, INTRO[lang], 20)
    # Un thème par diapositive avec capture
    caps = ['caisse', 'ventes', 'achats', 'tresorerie', 'rapports', 'profils', 'controle', 'tableau', 'sombre']
    for (titre, pts), cap in zip(THEMES[lang], caps):
        s = P.slides.add_slide(vide); fond(s, blanc)
        texte(s, 15, 10, 308, 18, titre, 28, vert, True)
        im = os.path.join(KIT, 'vitrine', f'jana-{cap}-{lang}.jpg')
        w_txt = 138
        if rtl:
            s.shapes.add_picture(im, Mm(15), Mm(36), width=Mm(165)); texte(s, 188, 40, w_txt, 130, pts, 17, puces=True)
        else:
            s.shapes.add_picture(im, Mm(158), Mm(36), width=Mm(165)); texte(s, 15, 40, w_txt, 130, pts, 17, puces=True)
    # Honnêteté + contact
    s = P.slides.add_slide(vide); fond(s, blanc)
    texte(s, 20, 14, 298, 20, 'Ce qui n\'est pas encore repris' if not rtl else 'ما لم يُنقل بعد', 28, vert, True)
    texte(s, 20, 42, 298, 100, HONNETE[lang], 18)
    s = P.slides.add_slide(vide); fond(s, nuit)
    texte(s, 30, 50, 278, 30, EVAL[lang], 30, blanc, True, True)
    texte(s, 30, 95, 278, 20, SITE, 22, RGBColor(0x8f, 0xd6, 0xcb), False, True)
    texte(s, 30, 120, 278, 20, TARIFS[lang], 16, blanc, False, True)
    texte(s, 30, 150, 278, 20, ' — '.join(SIGNATURE[lang]), 14, blanc, False, True)
    p = os.path.join(KIT, 'presentation', f'jana-presentation-{lang}.pptx'); os.makedirs(os.path.dirname(p), exist_ok=True); P.save(p); print('→', os.path.relpath(p, RACINE))

# ---------------------------------------------------------------- Fiche vitrine
def fiche():
    nouv = json.load(open(os.path.join(RACINE, 'service', 'public', 'nouveautes.json'), encoding='utf-8'))['versions']
    EN_TH = [
     ('Checkout and point of sale', ['Touch screen: item grid by family, barcode reader, quick search', 'Tickets put on hold and resumed, discounts, exchanges and returns', 'Cash, card, cheque or transfer, change due, sales on credit', 'Printed receipt, cash drawer opening, till report and cash difference at closing']),
     ('Sales and documents', ['Quotes, orders, delivery notes, invoices, credit notes and receipts', 'Turn one document into another in one click', 'Customer files with credit limit and statement', 'Printing and PDF export']),
     ('Purchases and stock', ['Supplier orders, goods receipts, invoices and credit notes', '“To order” screen: items below their threshold, one draft order per supplier', 'Several warehouses, transfers, stocktake with a barcode reader', 'Expiry dates, serial numbers, stock alerts']),
     ('Cash and payments', ['Customer and supplier payments, partial or in full', 'Cheques tracked: to collect, paid into the bank, cleared, bounced', 'Expenses, safe and cash flow', 'Customer balances, supplier debts and ageing']),
     ('Reports and exports', ['Dashboard: turnover, average basket, margin, comparison with the previous period', 'Sales, till-by-seller, stock, ABC and cash-flow reports', 'Excel and PDF export from every screen', 'Ready-made periods: today, 7 days, month, year']),
     ('Users and permissions', ['Ready-made roles: administrator, sales, purchasing, treasury, stock, cashier', 'Menus and rights adjustable per person, custom profiles', 'Discount and cancellation limits, manager approval', 'Purchase prices hidden from unauthorised profiles; control of sensitive operations']),
     ('Several tills on a network', ['Store computers find the main one by themselves', 'One shared database, encrypted exchanges', 'Number of workstations according to your licence', 'Log of connected workstations']),
     ('Backup and updates', ['Automatic backup every day, several copies kept', 'Online safety copy', 'Updates distributed to workstations from the main one', 'Guided restore']),
     ('French and Arabic', ['Whole interface in French and Arabic, right to left', 'Documents and receipts in the chosen language', 'Light or dark theme', 'Switch language at any time']),
    ]
    th = {'fr': THEMES['fr'], 'en': EN_TH, 'ar': THEMES['ar']}
    ACC = {'fr': ACCROCHE['fr'], 'ar': ACCROCHE['ar'], 'en': 'Your store\'s commercial management, from the till to the accounts, in French and Arabic.'}
    INT = {'fr': INTRO['fr'], 'ar': INTRO['ar'], 'en': 'Jana is a Windows commercial-management package: touch checkout, sales and invoices, purchases, stock, cash and reports. It works without Internet, is shared between several tills in the store and reads in French or Arabic (right to left). Each employee sees only what their role allows.'}
    H = {'fr': ('Fiche de contenu pour la vitrine', 'Accroche', 'Introduction', 'Fonctionnalités', 'Ce qui n\'est pas encore repris', 'Versions', 'Contact et adresses'),
         'en': ('Showcase content sheet', 'Tagline', 'Introduction', 'Features', 'Not yet carried over', 'Versions', 'Contact and addresses'),
         'ar': ('ورقة محتوى الواجهة', 'جملة التعريف', 'مقدمة', 'الميزات', 'ما لم يُنقل بعد', 'الإصدارات', 'الاتصال والعناوين')}
    CT = {'fr': f'Évaluation gratuite sur demande : {MAIL} · Adresse : {SITE} · Tarifs sur demande. Installateur : fourni après la demande d\'évaluation (pas de lien public).',
          'en': f'Free evaluation on request: {MAIL} · Address: {SITE} · Prices on request. Installer: provided after the evaluation request (no public link).',
          'ar': f'تقييم مجاني عند الطلب: {MAIL} · العنوان: {SITE} · الأسعار عند الطلب. المثبّت: يُرسل بعد طلب التقييم (دون رابط عام).'}
    out = ['# Jana / جنى : fiche de contenu pour la vitrine', '',
           'Nom affiché : **Jana / جنى** · couleur principale : **#1f8a7d** (vert sarcelle) · version actuelle : **' + nouv[0]['version'] + '** · adresse : ' + SITE + ' · boîte : ' + MAIL, '',
           'Captures : `kit/vitrine/jana-<écran>-<fr|ar>.jpg` (1100 px) : tableau, caisse, ventes, achats, stock, tresorerie, rapports, vendeurs, profils, controle, sombre. Données entièrement fictives.', '']
    for lang in ('fr', 'en', 'ar'):
        h = H[lang]; out += [f'## {h[0]} ({lang})', '', f'### {h[1]}', '', ACC[lang], '', f'### {h[2]}', '', INT[lang], '', f'### {h[3]}', '']
        for t, pts in th[lang]:
            out += [f'**{t}**', ''] + [f'- {p}' for p in pts] + ['']
        out += [f'### {h[4]}', '', HONNETE[lang], '', f'### {h[5]}', '']
        out += [f'- **{v["version"]}** ({v["date"]}) : {v[lang][0]}' for v in nouv]
        out += ['', f'### {h[6]}', '', CT[lang], '']
    p = os.path.join(KIT, 'vitrine', 'fiche.md'); open(p, 'w', encoding='utf-8').write('\n'.join(out)); print('→', os.path.relpath(p, RACINE))

if __name__ == '__main__':
    quoi = sys.argv[1] if len(sys.argv) > 1 else 'tout'
    if quoi in ('manuel', 'tout'): [manuel(l) for l in ('fr', 'ar')]
    if quoi in ('flyer', 'tout'): flyer()
    if quoi in ('depliant', 'tout'): depliant()
    if quoi in ('emails', 'tout'): emails()
    if quoi in ('pptx', 'tout'): [pptx_(l) for l in ('fr', 'ar')]
    if quoi in ('fiche', 'tout'): fiche()
