"""Listas de tripulantes para a DUV: Crew List padrão ANVISA e Crew List modelo NORMAM (Marinha).

Os modelos (forms/modelos/lista_*.docx) não têm dados pessoais: só marcadores {ASSIM}.
Quem preenche é o worker (GitHub Actions) com os dados do Supabase; nada pessoal vai para o repositório nem para o log.
"""
import copy, re
import docx

MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']


def _trocar_par(p, mapa):
    """Troca marcadores num parágrafo mantendo a formatação do primeiro trecho."""
    txt = p.text
    novo = txt
    for k, v in mapa.items():
        novo = novo.replace('{' + k + '}', v)
    if novo == txt:
        return
    runs = p.runs
    if not runs:
        p.add_run(novo)
        return
    runs[0].text = novo
    for r in runs[1:]:
        r.text = ''


def _celulas(row):
    """Células únicas da linha (células mescladas aparecem repetidas no python-docx)."""
    out = []
    for c in row.cells:
        if not any(c._tc is x._tc for x in out):
            out.append(c)
    return out


def _trocar_tudo(doc, mapa):
    for p in doc.paragraphs:
        _trocar_par(p, mapa)
    for t in doc.tables:
        for row in t.rows:
            for c in _celulas(row):
                for p in c.paragraphs:
                    _trocar_par(p, mapa)


def _data_ext(d):
    return f'{d.day:02d} de {MESES[d.month - 1]} de {d.year}'


def anvisa(modelo, saida, cab, pessoas):
    """cab: porto, data (date), procedencia, local, data_doc (date). pessoas: nome, funcao, nacionalidade, embarque, desembarque (texto pronto)."""
    doc = docx.Document(modelo)
    t = doc.tables[0]
    modelo_tr = None
    for row in t.rows:
        if '{NOME}' in row.cells[0].text:
            modelo_tr = row._tr
            break
    pai = modelo_tr.getparent()
    ancora, linhas = modelo_tr, []
    for _ in pessoas:
        tr = copy.deepcopy(modelo_tr)
        ancora.addnext(tr)
        ancora = tr
        linhas.append(docx.table._Row(tr, t))
    pai.remove(modelo_tr)
    for row, p in zip(linhas, pessoas):
        mapa = {'NOME': p['nome'], 'FUNCAO': p['funcao'], 'NAC': p['nacionalidade'], 'EMB': p['embarque'], 'DES': p['desembarque']}
        for c in _celulas(row):
            for par in c.paragraphs:
                _trocar_par(par, mapa)
    _trocar_tudo(doc, {'PORTO': cab['porto'], 'DATA': cab['data'].strftime('%d/%m/%Y'), 'PROCEDENCIA': cab['procedencia'],
                       'LOCAL': cab['local'], 'DATA_EXT': _data_ext(cab['data_doc'])})
    doc.save(saida)


def normam(modelo, saida, cab, pessoas):
    """pessoas: nome, funcao, nacionalidade, nascimento (dd/mm/aaaa), documento ('CIR – validade')."""
    doc = docx.Document(modelo)
    t = doc.tables[0]
    campos = {'{N_NOME}': 'nome', '{N_FUNCAO}': 'funcao', '{N_NAC}': 'nacionalidade', '{N_NASC}': 'nascimento', '{N_DOC}': 'documento'}
    for row in t.rows:
        for c in _celulas(row):
            for marca, chave in campos.items():
                pars = [p for p in c.paragraphs if marca in p.text]
                if not pars:
                    continue
                mod = pars[0]._p
                idx = list(c._tc).index(mod)
                branco = c._tc[idx + 1] if idx + 1 < len(c._tc) else None   # parágrafo vazio entre as linhas
                ancora = mod
                for i, p in enumerate(pessoas):
                    np_ = copy.deepcopy(mod)
                    ancora.addnext(np_)
                    ancora = np_
                    par = docx.text.paragraph.Paragraph(np_, c)
                    _trocar_par(par, {marca[1:-1]: p[chave]})
                    if branco is not None and i < len(pessoas) - 1:
                        nb = copy.deepcopy(branco)
                        ancora.addnext(nb)
                        ancora = nb
                c._tc.remove(mod)
                if branco is not None:
                    c._tc.remove(branco)
    d = cab['data_doc']
    _trocar_tudo(doc, {'QTD': str(len(pessoas)), 'CMT': cab['comandante'], 'LOCAL': cab['local'],
                       'DIA': f'{d.day:02d}', 'MES': MESES[d.month - 1], 'ANO': str(d.year)})
    doc.save(saida)


def _rep_runs(p, old, new):
    """Troca texto num parágrafo mexendo só nos trechos (runs) atingidos, preservando negrito/itálico do resto."""
    from docx.oxml.ns import qn
    ts = list(p.iter(qn('w:t')))
    full = ''.join(t.text or '' for t in ts)
    i = full.find(old)
    if i < 0:
        return False
    pos, first, fim = 0, True, i + len(old)
    for t in ts:
        s = t.text or ''
        a, b = pos, pos + len(s)
        pos = b
        if b <= i or a >= fim:
            continue
        lo, hi = max(i, a) - a, min(fim, b) - a
        t.text = s[:lo] + (new if first else '') + s[hi:]
        first = False
        t.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
    return True


def preencher(modelo, saida, mapa):
    """DMS e Declaração: troca os marcadores {CHAVE} em todo o documento."""
    from docx.oxml.ns import qn
    doc = docx.Document(modelo)
    for p in doc.element.body.iter(qn('w:p')):
        for k, v in mapa.items():
            while _rep_runs(p, '{' + k + '}', v):
                pass
    doc.save(saida)


def data_ext(d):
    return _data_ext(d)
