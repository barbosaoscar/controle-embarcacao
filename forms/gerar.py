"""Gera os formulários semanais (4425, 6302, 1791, 2085) a partir dos modelos da empresa.

Uso local:  python forms/gerar.py --sexta 2026-11-27 --dados dados.json --assinaturas pasta/ --saida out/
No GitHub Actions é chamado por forms/worker.py, que busca os dados no Supabase.
"""
import argparse, datetime as dt, io, json, os, re, shutil, subprocess, tempfile, unicodedata

import docx
import openpyxl
import pdfplumber
from openpyxl.worksheet.properties import PageSetupProperties
from openpyxl.utils import get_column_letter
from PIL import Image
from pypdf import PdfReader, PdfWriter
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

AQUI = os.path.dirname(os.path.abspath(__file__))
MODELOS = os.path.join(AQUI, 'templates')
MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']


def norm(s):
    return unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower().strip()


def curto(nome):
    p = (nome or '').split()
    return f'{p[0]} {p[-1]}' if len(p) > 1 else (nome or '')


def br(d, sep='/'):
    return d.strftime(f'%d{sep}%m{sep}%Y')


# ---------------- LibreOffice ----------------
def soffice_pdf(arquivo, saida_dir):
    subprocess.run(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', saida_dir, arquivo],
                   check=True, capture_output=True, timeout=240)
    return os.path.join(saida_dir, os.path.splitext(os.path.basename(arquivo))[0] + '.pdf')


def preparar_folha(wb, folha, paginas=None, c_maiusculo=False, datas_seriais=False):
    """Deixa só a folha visível, ajusta impressão e formatos de data."""
    for ws in wb.worksheets:
        ws.sheet_state = 'visible' if ws.title == folha else 'hidden'
    wb.active = wb.sheetnames.index(folha)
    ws = wb[folha]
    for row in ws.iter_rows():
        for c in row:
            if c.number_format in ('mm-dd-yy', 'm/d/yyyy', 'd/m/yyyy'):
                c.number_format = 'DD/MM/YYYY'
            elif c.number_format == 'mmm-yy':
                c.number_format = '[$-416]mmm/yyyy'
            if c_maiusculo and c.value == 'c':
                c.value = 'C'
            if datas_seriais and isinstance(c.value, (int, float)) and 40000 < c.value < 60000 and c.number_format == 'General':
                c.number_format = 'DD/MM/YYYY'
    cheias = [c for r in ws.iter_rows() for c in r if c.value not in (None, '')]
    ultima_l = max(c.row for c in cheias)
    ultima_c = max(c.column for c in cheias)
    ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = paginas or 0
    ws.page_setup.scale = None
    ws.page_setup.paperSize = 9
    ws.page_margins.left = ws.page_margins.right = 0.4
    ws.page_margins.top = ws.page_margins.bottom = 0.5
    ws.print_options.horizontalCentered = True
    ws.print_area = f'A1:{get_column_letter(ultima_c)}{ultima_l + 1}'
    if paginas:
        ws.row_breaks.brk = []


def folha_para_pdf(wb, folha, destino, tmp, **kw):
    preparar_folha(wb, folha, **kw)
    nome = os.path.join(tmp, re.sub(r'\W+', '_', folha) + '.xlsx')
    wb.save(nome)
    pdf = soffice_pdf(nome, tmp)
    shutil.move(pdf, destino)
    return destino


# ---------------- assinaturas ----------------
def achar(pdf, texto, pagina=None):
    res = []
    with pdfplumber.open(pdf) as p:
        for i, pg in enumerate(p.pages):
            if pagina is not None and i != pagina:
                continue
            for w in pg.search(texto):
                res.append((i, w['x0'], w['top'], w['x1'], w['bottom']))
    return res


def carimbar(pdf_in, pdf_out, itens):
    """itens: (pagina, cx, cy, altura, caminho_png) com origem no topo-esquerdo."""
    r = PdfReader(pdf_in)
    w = PdfWriter()
    for i, pg0 in enumerate(r.pages):
        pg = w.add_page(pg0)   # pypdf 7: a página precisa estar no writer antes de mesclar
        meus = [x for x in itens if x[0] == i and x[4] and os.path.exists(x[4])]
        if meus:
            W, H = float(pg.mediabox.width), float(pg.mediabox.height)
            buf = io.BytesIO()
            c = canvas.Canvas(buf, pagesize=(W, H))
            for _, cx, cy, h, png in meus:
                im = Image.open(png)
                ww = h * im.width / im.height
                c.drawImage(ImageReader(im), cx - ww / 2, H - cy - h / 2, ww, h, mask='auto')
            c.save()
            buf.seek(0)
            pg.merge_page(PdfReader(buf).pages[0])
    w.write(pdf_out)


# ---------------- formulários ----------------
def f4425(ctx, tmp):
    wb = openpyxl.load_workbook(os.path.join(MODELOS, '4425.xlsx'))
    ws = wb['4425']
    ws['I15'] = dt.datetime.combine(ctx['inicio'], dt.time())
    for col, d in zip('DEFG', ctx['datas']):
        ws[f'{col}18'] = f'Data: {br(d)}\nDate:'
    k = ctx['semana']
    folha = '4425' if k == 1 else f'4425 ({k})'
    troca = {'Aluizio': ctx['taa_refeitorio'], 'Joallyson': ctx['taa_camarotes']}
    for row in wb[folha].iter_rows():
        for c in row:
            if isinstance(c.value, str) and 'O TAA ' in c.value:
                c.value = re.sub(r'TAA (Aluizio|Joallyson)',
                                 lambda m: 'TAA ' + (troca[m.group(1)]['nome'].split()[0] if troca[m.group(1)] else m.group(1)), c.value)
    base = os.path.join(tmp, '4425.pdf')
    folha_para_pdf(wb, folha, base, tmp)
    nome = f"Checklist de inspecao Semanal dos Camarotes e Compartimentos Habitaveis {br(ctx['data_doc'], '.')}.pdf"
    out = os.path.join(ctx['saida'], nome)
    carimbar(base, out, [(0, 120, 147, 32, ctx['sig'](ctx['imt'], 'assinatura_carimbo'))])
    return [('4425', 'Camarotes e Compartimentos', out)]


def f6302(ctx, tmp):
    k = ctx['semana']
    d = ctx['datas'][k - 1]
    pdfs = []
    for parte in ('Frente', 'Verso'):
        wb = openpyxl.load_workbook(os.path.join(MODELOS, '6302.xlsx'))
        ws1 = wb['Frente']
        ws1['D13'] = dt.datetime.combine(ctx['datas'][0], dt.time())
        for col, dd in zip('EFG', ctx['datas'][1:]):
            ws1[f'{col}13'] = dt.datetime.combine(dd, dt.time())
        folha = parte if k == 1 else f'{parte} ({k})'
        if parte == 'Frente':
            wf = wb[folha]
            wf['F7'] = MESES[d.month - 1]
            wf['G7'] = str(d.year)
        p = os.path.join(tmp, f'6302_{parte}.pdf')
        folha_para_pdf(wb, folha, p, tmp, c_maiusculo=True)
        pdfs.append(p)
    w = PdfWriter()
    for p in pdfs:
        w.append(p)
    base = os.path.join(tmp, '6302.pdf')
    w.write(base)
    out = os.path.join(ctx['saida'], f"Checklist de Rotinas Operacionais para Servico de Alimentacao - {br(ctx['data_doc'], '.')}.pdf")
    carimbar(base, out, [(0, 420, 146, 34, ctx['sig'](ctx['imt'], 'assinatura_carimbo'))])
    return [('6302', 'Rotinas do Serviço de Alimentação', out)]


def f1791(ctx, tmp):
    k = ctx['semana']
    wb = openpyxl.load_workbook(os.path.join(MODELOS, '1791.xlsx'))
    wb['1791']['F10'] = dt.datetime.combine(ctx['datas'][0], dt.time())
    folha = '1791' if k == 1 else f'1791 ({k})'
    wf = wb[folha]
    if k > 1:
        wf['F10'] = dt.datetime.combine(ctx['datas'][k - 1], dt.time())
    if ctx.get('mnc_trip'):
        mnc_nome = curto(ctx['mnc_trip']['nome'])
    else:
        mnc_nome = ctx['mnc'][k - 1] if len(ctx['mnc']) >= k and ctx['mnc'][k - 1] else wf['C71'].value
    wf['C71'] = mnc_nome
    if ctx.get('cmt'):
        wf['C69'] = curto(ctx['cmt']['nome'])
        if not str(wf['F9'].value or '').startswith('='):
            wf['F9'] = curto(ctx['cmt']['nome'])
    base = os.path.join(tmp, '1791.pdf')
    folha_para_pdf(wb, folha, base, tmp, paginas=3, datas_seriais=True)
    s = achar(base, 'Signatiure')
    itens = []
    if len(s) >= 3:
        pg = s[0][0]
        itens = [
            (pg, 470, s[0][2] - 2, 28, ctx['sig'](ctx['cmt'], 'assinatura_carimbo')),
            (pg, 470, s[1][2] - 2, 28, ctx['sig'](ctx['imt'], 'assinatura_carimbo')),
            (pg, 470, s[2][2] - 2, 22, ctx['sig'](ctx['por_nome'](mnc_nome), 'assinatura')),
        ]
    out = os.path.join(ctx['saida'], f"Checklist de Equipamentos de Peacao e Elevacao de Carga - {br(ctx['data_doc'], '.')}.pdf")
    carimbar(base, out, itens)
    return [('1791', 'Peação e Elevação de Carga', out)]


def f2085(ctx, tmp):
    if not ctx['manipuladores']:
        raise ValueError('Nenhum CZA ou TAA marcado como a bordo. Confira a Tripulação ou marque os manipuladores em "Ajustar nomes ou data".')
    res = []
    for t in ctx['manipuladores']:
        d = docx.Document(os.path.join(MODELOS, '2085.docx'))
        tb = d.tables[0]

        def setcel(cel, txt):
            runs = [r for p in cel.paragraphs for r in p.runs]
            runs[0].text = txt
            for r in runs[1:]:
                r.text = ''
        setcel(tb.rows[1].cells[1], t['nome'])
        setcel(tb.rows[1].cells[3], t['cargo'])
        setcel(tb.rows[3].cells[3], br(ctx['data_doc'], '.'))
        p = os.path.join(tmp, 'doc2085.docx')
        d.save(p)
        base = soffice_pdf(p, tmp)
        s = achar(base, 'Signature:')
        out = os.path.join(ctx['saida'], f"{br(ctx['data_doc'], '.')} - Checklist Avaliador de Saude Manipulador de Alimentos {t['cargo']} {t['nome']}.pdf")
        itens = [(0, 300, (s[0][2] + s[0][4]) / 2, 34, ctx['sig'](ctx['imt'], 'assinatura_carimbo'))] if s else []
        carimbar(base, out, itens)
        res.append(('2085', f"Saúde do Manipulador – {t['cargo']} {t['nome'].split()[0]}", out))
    return res


PRAGAS_PADRAO = dict(acompanhou='Oscar Barbosa', funcao='IMT', empresa='Rachadel Group',
                     produtos='Blatum Gel F / Cymperator 25 CE / Tenopa 6 SC (BASF) / Rodilon', locais='Conforme abaixo',
                     aplicacao='2026-12-01', proxima='2027-06-01', aplicador='Adler Gomes de Menezes')
_PRAGAS_MODELO = dict(acompanhou='Vivian Valença', funcao='IMT', empresa='Rachadel Group',
                      produtos='Devetion / Blatum Gel F / Tenopa 6SC(BASF) / Rodilon', locais='Conforme abaixo',
                      aplicacao='05/02/26', proxima='05/08/26', aplicador='Adler Gomes de Menezes')


def trocar_runs(par, antigo, novo):
    """Troca um texto que pode estar quebrado em vários runs, mantendo a formatação do primeiro."""
    runs = par.runs
    for i in range(len(runs)):
        if not runs[i].text or not antigo.startswith(runs[i].text):
            continue
        acc, j = '', i
        while j < len(runs) and len(acc) < len(antigo):
            acc += runs[j].text
            j += 1
        if acc == antigo:
            runs[i].text = novo
            for r in runs[i + 1:j]:
                r.text = ''
            return True
    return False


def f2231(ctx, tmp):
    info = {**PRAGAS_PADRAO, **(ctx.get('pragas') or {})}
    d = docx.Document(os.path.join(MODELOS, '2231.docx'))
    dd = br(ctx['data_doc'])
    for row in d.tables[0].rows[3:]:
        cel = row.cells[1]
        for par in cel.paragraphs:
            rs = [r for r in par.runs if r.text]
            if rs:
                rs[0].text = dd
                for r in rs[1:]:
                    r.text = ''
    curta = lambda iso: dt.date.fromisoformat(iso).strftime('%d/%m/%y') if iso and len(iso) == 10 and iso[4] == '-' else (iso or '')
    vals = {**info, 'aplicacao': curta(info['aplicacao']), 'proxima': curta(info['proxima'])}
    pars = d.tables[1].rows[1].cells[0].paragraphs
    for k, antigo in _PRAGAS_MODELO.items():
        if not any(trocar_runs(p, antigo, vals[k]) for p in pars):
            raise ValueError(f'campo {k} não encontrado no modelo 2231')
    p = os.path.join(tmp, 'doc2231.docx')
    d.save(p)
    base = soffice_pdf(p, tmp)
    out = os.path.join(ctx['saida'], f"Planilha de Controle e Monitoramento de Pragas e Vetores {br(ctx['data_doc'], '.')}.pdf")
    ultima = achar(base, 'Cozinha')
    oscar = ctx['por_nome']('Oscar Barbosa') or ctx['imt']
    itens = [(ultima[-1][0], 380, ultima[-1][4] + 60, 46, ctx['sig'](oscar, 'assinatura_carimbo'))] if ultima else []
    carimbar(base, out, itens)
    return [('2231', 'Pragas e Vetores (quinzenal)', out)]


FORMS = {'4425': f4425, '6302': f6302, '1791': f1791, '2085': f2085, '2231': f2231}
QUINZENAIS = {'2231': (1, 3)}  # semanas do embarque em que o formulário sai


def gerar(sexta, inicio, datas, tripulantes, assinaturas, pasta_assinaturas, mnc, saida, data_doc=None, codigos=None, ajustes=None, pragas=None):
    """sexta: date da semana; datas: as sextas do embarque (date); tripulantes: lista de dicts a bordo."""
    os.makedirs(saida, exist_ok=True)
    k = [x.isoformat() for x in datas].index(sexta.isoformat()) + 1
    datas = list(datas)
    if data_doc and data_doc != sexta:
        datas[k - 1] = data_doc
    by_id = {t['id']: t for t in tripulantes}

    def sig(trip, tipo):
        if not trip:
            return None
        cands = [a for a in assinaturas if a['tripulante_id'] == trip['id']]
        ordem = [tipo, 'assinatura_carimbo', 'assinatura', 'rubrica_carimbo', 'rubrica']
        for tp in ordem:
            for a in cands:
                if a['tipo'] == tp:
                    return os.path.join(pasta_assinaturas, a['caminho'])
        return None

    def por_nome(nome):
        n = norm(nome).split()
        for t in tripulantes:
            tn = norm(t['nome']).split()
            if n and tn and n[0] == tn[0] and (len(n) == 1 or n[-1] in tn):
                return t
        return None

    a_bordo = [t for t in tripulantes if t.get('a_bordo', True)]
    aj = ajustes or {}
    pid = lambda k: by_id.get(aj.get(k)) if aj.get(k) else None
    taas = [t for t in a_bordo if t['cargo'] == 'TAA']
    def taa_padrao(chave):
        for t in taas:
            if norm(t['nome']).startswith(chave):
                return t
        return None
    ctx = dict(
        semana=k, pragas=pragas, datas=datas, inicio=inicio, data_doc=data_doc or sexta, saida=saida, mnc=mnc, sig=sig, por_nome=por_nome,
        imt=next((t for t in a_bordo if t['cargo'] == 'IMT'), None),
        cmt=pid('cmt_id') or next((t for t in a_bordo if t['cargo'] == 'CMT'), None),
        mnc_trip=pid('mnc_id'),
        taa_refeitorio=pid('taa_refeitorio_id') or taa_padrao('aluizio') or (taas[0] if taas else None),
        taa_camarotes=pid('taa_camarotes_id') or taa_padrao('joallyson') or (taas[1] if len(taas) > 1 else None),
        manipuladores=[by_id[i] for i in aj['manipuladores'] if i in by_id] if aj.get('manipuladores') else [t for t in a_bordo if t['cargo'] in ('CZA', 'TAA')],
    )
    feitos, erros = [], []
    lista = codigos or [c for c in FORMS if k in QUINZENAIS.get(c, (k,))]
    for cod in lista:
        with tempfile.TemporaryDirectory() as tmp:
            try:
                feitos += FORMS[cod](ctx, tmp)
            except Exception as e:  # segue com os outros
                erros.append((cod, f'{type(e).__name__}: {e}'))
    # nada some calado: código pedido que não gerou PDF nem erro vira erro
    for cod in lista:
        if not any(f[0] == cod for f in feitos) and not any(e[0] == cod for e in erros):
            erros.append((cod, 'Não gerou nenhum PDF'))
    return feitos, erros


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--sexta', required=True)
    ap.add_argument('--inicio', required=True)
    ap.add_argument('--dados', required=True, help='json com tripulantes, assinaturas e mnc')
    ap.add_argument('--assinaturas', required=True)
    ap.add_argument('--saida', required=True)
    ap.add_argument('--data-doc')
    a = ap.parse_args()
    D = json.load(open(a.dados))
    ini = dt.date.fromisoformat(a.inicio)
    fim = ini + dt.timedelta(days=28)
    sextas = [ini + dt.timedelta(days=i) for i in range(29) if (ini + dt.timedelta(days=i)).weekday() == 4]
    f, e = gerar(dt.date.fromisoformat(a.sexta), ini, sextas, D['tripulantes'], D['assinaturas'], a.assinaturas, D['mnc'], a.saida,
                 dt.date.fromisoformat(a.data_doc) if a.data_doc else None)
    print(json.dumps({'feitos': f, 'erros': e}, ensure_ascii=False, indent=1))
