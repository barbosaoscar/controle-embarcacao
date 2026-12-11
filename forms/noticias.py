"""Coletor diário de notícias offshore (roda no GitHub Actions).

Fontes: IMCA Safety Flashes, IMO (press briefings e resumos de reuniões: SOLAS, MSC…),
Marinha do Brasil / DPC (portarias que aprovam ou alteram NORMAM) e The Nautical Institute (MARS).
Guarda só o que é novo na tabela `noticias`; a classificação (relevância para o navio, resumo em
português e ação sugerida) é feita pela Edge Function `classificar-noticias`, onde fica a chave da IA.
São notícias públicas: o log pode mostrar títulos.
"""
import hashlib, html, os, re, sys, time
from urllib.parse import urljoin
import requests

URL = os.environ['SUPABASE_URL'].rstrip('/')
KEY = os.environ['SUPABASE_SERVICE_KEY']
H = {'apikey': KEY, 'Authorization': f'Bearer {KEY}'}
NAV = {'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
       'Accept-Language': 'en,pt-BR;q=0.8'}

FONTES = [
    # nome, página de listagem, padrão do link de cada item, filtro opcional do título
    ('IMCA', 'https://www.imca-int.com/safety-events', r'/safety-events/[a-z0-9][a-z0-9-]+/?$', None),
    ('IMCA', 'https://www.imca-int.com/resources/safety/safety-flashes/', r'/resources/safety/safety-flashes/[a-z0-9][a-z0-9-]+/?$', None),
    ('IMO', 'https://www.imo.org/en/mediacentre/pressbriefings/', r'/mediacentre/pressbriefings/pages/[^"#?]+\.aspx$', None),
    ('IMO', 'https://www.imo.org/en/mediacentre/meetingsummaries/', r'/mediacentre/meetingsummaries/pages/[^"#?]+\.aspx$', None),
    ('Nautical Institute', 'https://www.nautinst.org/resource-library/mars/mars-reports.html', r'/resources-page/[^"#?]+\.html$', None),
    ('Nautical Institute', 'https://www.nautinst.org/resource-library.html', r'/resources-page/[^"#?]+\.html$', r'IMO Update|Alert|MARS'),
    ('Marinha do Brasil (CIAGA)', 'https://www.marinha.mil.br/ciaga/noticiasdociaga', r'/ciaga/node/\d+$', None),
    ('Marinha do Brasil (CIABA)', 'https://www.marinha.mil.br/ciaba/node/199', r'/ciaba/node/\d+$', None),
]
RSS = [('Jornal Pelicano', 'https://www.jornalpelicano.com.br/feed/')]
DPC = 'https://www.marinha.mil.br/dpc/portarias-administrativas'
MESES = {m: i + 1 for i, m in enumerate(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'])}
MESES.update({'fev': 2, 'abr': 4, 'mai': 5, 'ago': 8, 'set': 9, 'out': 10, 'dez': 12})


def texto_de(pagina):
    s = re.sub(r'(?is)<(script|style|noscript|svg|nav|header|footer|form)\b.*?</\1>', ' ', pagina)
    s = re.sub(r'(?i)<br\s*/?>|</(p|div|li|h\d|tr|td)>', '\n', s)
    s = html.unescape(re.sub(r'<[^>]+>', ' ', s))
    s = re.sub(r'[ \t\r\f\v]+', ' ', s)
    return re.sub(r'\n\s*\n+', '\n', s).strip()


def resumo_de(pagina):
    """Resumo que a própria página já traz (meta description / og:description)."""
    for pad in (r'<meta[^>]+property="og:description"[^>]+content="([^"]*)"', r'<meta[^>]+name="description"[^>]+content="([^"]*)"',
                r'<meta[^>]+content="([^"]*)"[^>]+(?:property="og:description"|name="description")'):
        m = re.search(pad, pagina, re.I)
        if m and len(m.group(1).strip()) > 30:
            return html.unescape(m.group(1)).strip()
    return ''


ECONOMIA = 900   # caracteres mandados à IA: título + resumo/começo da notícia (bem mais barato que o texto inteiro)


def data_de(txt):
    m = re.search(r'\b(\d{1,2})\s+(jan|feb|fev|mar|apr|abr|may|mai|jun|jul|aug|ago|sep|set|oct|out|nov|dec|dez)[a-zç]*\.?\s+(20\d\d)\b', txt, re.I)
    if m:
        return f'{m.group(3)}-{MESES[m.group(2).lower()[:3]]:02d}-{int(m.group(1)):02d}'
    m = re.search(r'\b(\d{2})/(\d{2})/(20\d\d)\b', txt)
    if m:
        return f'{m.group(3)}-{m.group(2)}-{m.group(1)}'
    return None


def get(url):
    r = requests.get(url, headers=NAV, timeout=60)
    r.raise_for_status()
    r.encoding = r.encoding or r.apparent_encoding
    return r.text


def ja_tem(urls):
    if not urls:
        return set()
    tem = set()
    for i in range(0, len(urls), 40):
        lote = ','.join('"' + u.replace('"', '') + '"' for u in urls[i:i + 40])
        r = requests.get(f'{URL}/rest/v1/noticias?select=url&url=in.({requests.utils.quote(lote, safe=",")})', headers=H, timeout=60)
        tem |= {x['url'] for x in r.json()} if r.ok else set()
    return tem


def conta_fonte(fonte):
    r = requests.get(f'{URL}/rest/v1/noticias?select=id&fonte=eq.{requests.utils.quote(fonte)}&limit=1', headers=H, timeout=60)
    return len(r.json()) if r.ok else 0


def inserir(linhas):
    if linhas:
        r = requests.post(f'{URL}/rest/v1/noticias', headers={**H, 'Content-Type': 'application/json', 'Prefer': 'resolution=ignore-duplicates'}, json=linhas, timeout=60)
        if not r.ok:
            print('  erro ao gravar:', r.status_code, r.text[:200])


def links(fonte, lista, padrao, filtro):
    pag = get(lista)
    vistos, itens = set(), []
    for href, corpo in re.findall(r'(?is)<a\b[^>]*href="([^"]+)"[^>]*>(.*?)</a>', pag):
        u = urljoin(lista, html.unescape(href)).split('#')[0]
        if not re.search(padrao, u, re.I) or u in vistos:
            continue
        t = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', corpo))).strip()
        if len(t) < 12:
            continue
        if filtro and not re.search(filtro, t, re.I):
            continue
        # páginas de índice (ex.: "Press Briefings", "Maritime Safety Committee (MSC)") não são notícia
        if re.match(r'(?i)^(press briefings|meeting summaries.*|[^0-9]*committee[^0-9]*\([A-Z]+\))$', t):
            continue
        vistos.add(u); itens.append((u, t[:300]))
    return itens


def coletar_links():
    novos = 0
    primeira = {}
    for fonte, lista, padrao, filtro in FONTES:
        try:
            itens = links(fonte, lista, padrao, filtro)
        except Exception as e:
            print(f'{fonte}: página indisponível ({type(e).__name__})'); continue
        if fonte not in primeira:
            primeira[fonte] = conta_fonte(fonte) == 0
        tem = ja_tem([u for u, _ in itens])
        itens = [x for x in itens if x[0] not in tem][: (6 if primeira[fonte] else 15)]
        linhas = []
        for u, t in itens:
            try:
                pag = get(u)
                txt = texto_de(pag)
                i = txt.find(t[:40])
                corpo = txt[i + len(t):] if i >= 0 else txt
                res = resumo_de(pag)
                curto = (res + '\n' if res else '') + corpo.strip()
                linhas.append({'fonte': fonte, 'url': u, 'titulo': t, 'publicado': data_de(corpo[:1500]) or data_de(txt), 'texto': curto[:ECONOMIA]})
                time.sleep(1)
            except Exception as e:
                print(f'  {fonte}: falhou ao abrir um item ({type(e).__name__})')
        inserir(linhas); novos += len(linhas)
        print(f'{fonte} ({lista.split("/")[2]}): {len(linhas)} nova(s)' + ''.join(f'\n   · {l["titulo"][:90]}' for l in linhas))
    return novos


def coletar_dpc():
    """Portarias da DPC: só as que aprovam/alteram NORMAM (credenciamento de escola fica de fora)."""
    try:
        pag = get(DPC)
    except Exception as e:
        print(f'DPC: página indisponível ({type(e).__name__})'); return 0
    linhas_pag = re.findall(r'(?is)<tr\b.*?</tr>', pag)
    itens = []
    for tr in linhas_pag:
        t = texto_de(tr).replace('\n', ' | ')
        if not re.search(r'NORMAM', t, re.I) or re.search(r'credenci', t, re.I):
            continue
        m = re.search(r'(?i)portaria\s*(n[ºo°.]*)?\s*\d+\s*/\s*20\d\d', t)
        chave = m.group(0) if m else hashlib.sha1(t.encode()).hexdigest()[:12]
        href = re.search(r'href="([^"]+)"', tr)
        u = urljoin(DPC, html.unescape(href.group(1))) if href else DPC + '#' + re.sub(r'\W+', '-', chave).strip('-').lower()
        if u in [x['url'] for x in itens]:
            u = DPC + '#' + re.sub(r'\W+', '-', chave).strip('-').lower()
        itens.append({'fonte': 'Marinha do Brasil (DPC)', 'url': u, 'titulo': t[:300], 'publicado': data_de(t), 'texto': t[:3000]})
    primeira = conta_fonte('Marinha do Brasil (DPC)') == 0
    tem = ja_tem([x['url'] for x in itens])
    novos = [x for x in itens if x['url'] not in tem][: (6 if primeira else 20)]
    inserir(novos)
    print(f'DPC: {len(novos)} nova(s)' + ''.join(f'\n   · {l["titulo"][:90]}' for l in novos))
    return len(novos)


def coletar_rss():
    novos = 0
    for fonte, feed in RSS:
        try:
            x = get(feed)
        except Exception as e:
            print(f'{fonte}: feed indisponível ({type(e).__name__})'); continue
        itens = []
        for it in re.findall(r'(?is)<item\b.*?</item>', x):
            tag = lambda n: (re.search(rf'(?is)<{n}\b[^>]*>(.*?)</{n}>', it) or [None, ''])[1]
            limpa = lambda v: html.unescape(re.sub(r'<!\[CDATA\[|\]\]>', '', v)).strip()
            u, t = limpa(tag('link')), re.sub(r'\s+', ' ', limpa(tag('title')))
            corpo = texto_de(limpa(tag('content:encoded')) or limpa(tag('description')))
            pub = limpa(tag('pubDate'))
            if u and t:
                desc = texto_de(limpa(tag('description')))
                itens.append({'fonte': fonte, 'url': u, 'titulo': t[:300], 'publicado': data_de(pub), 'texto': (desc if len(desc) > 80 else corpo)[:ECONOMIA]})
        primeira = conta_fonte(fonte) == 0
        tem = ja_tem([i['url'] for i in itens])
        novas = [i for i in itens if i['url'] not in tem][: (6 if primeira else 15)]
        inserir(novas); novos += len(novas)
        print(f'{fonte}: {len(novas)} nova(s)' + ''.join(f'\n   · {l["titulo"][:90]}' for l in novas))
    return novos


def classificar():
    for _ in range(8):
        r = requests.post(f'{URL}/functions/v1/classificar-noticias', headers={**H, 'Content-Type': 'application/json'}, json={}, timeout=180)
        try:
            j = r.json()
        except Exception:
            j = {'erro': r.status_code}
        print('classificação:', j)
        if j.get('erro') or not j.get('faltam'):
            break


if __name__ == '__main__':
    n = coletar_links() + coletar_rss() + coletar_dpc()
    print(f'total de novas: {n}')
    classificar()
