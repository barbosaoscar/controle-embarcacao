"""Roda no GitHub Actions: atende pedidos do app e gera os formulários de sexta automaticamente.

  python forms/worker.py --check   -> só verifica se há trabalho (não precisa do LibreOffice)
  python forms/worker.py           -> gera e envia para o Supabase
"""
import datetime as dt, json, os, sys, tempfile
from zoneinfo import ZoneInfo
import requests

URL = os.environ['SUPABASE_URL'].rstrip('/')
KEY = os.environ['SUPABASE_SERVICE_KEY']
H = {'apikey': KEY, 'Authorization': f'Bearer {KEY}', 'Content-Type': 'application/json'}
TZ = ZoneInfo('America/Sao_Paulo')


def get(tabela, params=''):
    r = requests.get(f'{URL}/rest/v1/{tabela}?{params}', headers=H, timeout=30)
    r.raise_for_status()
    return r.json()


def post(tabela, dados, prefer='return=representation'):
    if isinstance(dados, list):   # PostgREST exige as mesmas colunas em todas as linhas
        chaves = sorted({k for d in dados for k in d})
        dados = [{k: d.get(k) for k in chaves} for d in dados]
    r = requests.post(f'{URL}/rest/v1/{tabela}', headers={**H, 'Prefer': prefer}, json=dados, timeout=30)
    if not r.ok:
        raise RuntimeError(f'{tabela}: {r.status_code} {r.text[:200]}')
    return r.json() if r.text else None


def patch(tabela, filtro, dados):
    r = requests.patch(f'{URL}/rest/v1/{tabela}?{filtro}', headers=H, json=dados, timeout=30)
    if not r.ok:
        raise RuntimeError(f'{tabela}: {r.status_code} {r.text[:200]}')


def delete(tabela, filtro):
    requests.delete(f'{URL}/rest/v1/{tabela}?{filtro}', headers=H, timeout=30).raise_for_status()


def baixar(bucket, caminho, destino):
    r = requests.get(f'{URL}/storage/v1/object/{bucket}/{caminho}', headers=H, timeout=60)
    r.raise_for_status()
    os.makedirs(os.path.dirname(destino), exist_ok=True)
    open(destino, 'wb').write(r.content)


def nome_seguro(nome):
    """O Storage do Supabase recusa acentos no caminho (ex.: Aluízio): tira os acentos."""
    import unicodedata
    return unicodedata.normalize('NFKD', nome).encode('ascii', 'ignore').decode()


def enviar(bucket, caminho, arquivo, tipo='application/pdf'):
    with open(arquivo, 'rb') as f:
        r = requests.post(f'{URL}/storage/v1/object/{bucket}/{requests.utils.quote(caminho)}',
                          headers={'apikey': KEY, 'Authorization': f'Bearer {KEY}', 'Content-Type': tipo, 'x-upsert': 'true'},
                          data=f, timeout=120)
    if not r.ok:
        raise RuntimeError(f'upload {caminho}: {r.status_code} {r.text[:200]}')


# ---------- escala ----------
def embarque_atual(hoje):
    cfg = {c['chave']: c['valor'] for c in get('config', 'select=chave,valor')}
    esc = cfg.get('escala', {'ancora_embarque': '2026-11-18', 'dias_bordo': 28, 'dias_folga': 28})
    ancora = dt.date.fromisoformat(esc['ancora_embarque'])
    ciclo = esc['dias_bordo'] + esc['dias_folga']
    k = (hoje - ancora).days // ciclo
    lista = []
    for i in (k - 1, k, k + 1):
        ini = ancora + dt.timedelta(days=i * ciclo)
        lista.append([ini, ini + dt.timedelta(days=esc['dias_bordo'])])
    for a in get('embarques', 'select=inicio,fim'):
        ai, af = dt.date.fromisoformat(a['inicio']), dt.date.fromisoformat(a['fim'])
        for e in lista:
            if abs((e[0] - ai).days) <= 7:
                e[0], e[1] = ai, af
    atual = next((e for e in lista if e[0] - dt.timedelta(days=1) <= hoje <= e[1]), None)
    return atual, cfg


def sextas(ini, fim):
    return [ini + dt.timedelta(days=i) for i in range((fim - ini).days + 1) if (ini + dt.timedelta(days=i)).weekday() == 4]


def trabalhos(hoje):
    """Lista de (sexta, data_doc, id_pedido)."""
    jobs = []
    for p in get('formularios', 'select=id,data_ref,pedido&status=in.(pedido,gerando)&codigo=eq.semana&order=id'):
        ped = p.get('pedido') or {}
        dd = ped.get('data_documento')
        jobs.append((dt.date.fromisoformat(p['data_ref']), dt.date.fromisoformat(dd) if dd else None, p['id'], ped))
    atual, _ = embarque_atual(hoje)
    agora = dt.datetime.now(TZ)
    if atual and hoje.weekday() == 4 and atual[0] <= hoje <= atual[1] and agora.hour >= 5:
        ja = get('formularios', f'select=id&data_ref=eq.{hoje.isoformat()}&limit=1')
        if not ja and not any(j[0] == hoje for j in jobs):
            jobs.append((hoje, None, None, {}))
    return jobs


# ---------- listas de tripulantes (DUV) ----------
DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'


def listas_pendentes():
    return get('listas_tripulantes', 'select=id,pedido&status=in.(pedido,gerando)&order=id')


def fazer_lista(item):
    """Gera as listas ANVISA e NORMAM (Word + PDF) com os dados do Supabase. Nada pessoal vai para o log."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import listas
    from gerar import soffice_pdf
    lid, ped = item['id'], item['pedido']
    patch('listas_tripulantes', f'id=eq.{lid}', {'status': 'gerando'})
    ids = [p['id'] for p in ped['pessoas']]
    trips = {t['id']: t for t in get('tripulantes', f"select=id,nome,cargo,nacionalidade,cir_numero,nascimento&id=in.({','.join(ids)})")}
    cirs = {c['tripulante_id']: c for c in get('certificados', f"select=tripulante_id,validade,valor&coluna=eq.V&tripulante_id=in.({','.join(ids)})")}
    br = lambda iso: dt.date.fromisoformat(iso).strftime('%d/%m/%Y') if iso else ''
    pessoas = []
    for p in ped['pessoas']:
        t = trips.get(p['id'])
        if not t:
            continue
        cir = cirs.get(p['id']) or {}
        val = br(cir.get('validade')) or (cir.get('valor') or '').strip()
        pessoas.append({'nome': t['nome'], 'funcao': p.get('funcao') or t['cargo'], 'nacionalidade': (t.get('nacionalidade') or 'BRASILEIRO').upper(),
                        'nascimento': br(t.get('nascimento')), 'documento': ' – '.join(x for x in [t.get('cir_numero') or '', val] if x),
                        'embarque': p['embarque'], 'desembarque': p['desembarque']})
    cab = ped['cab']
    d = lambda k: dt.date.fromisoformat(cab[k])
    cmt = next((x['nome'] for x in pessoas if x['funcao'] == 'CMT'), '')
    base = os.path.dirname(os.path.abspath(__file__))
    tmp = tempfile.mkdtemp()
    dia = d('data_doc').strftime('%d.%m.%Y')
    saidas = {}
    for tipo, func, nome, extra in [('anvisa', listas.anvisa, f'{dia} Crew List - Padrao Anvisa', {}),
                                    ('normam', listas.normam, f'{dia} Crew List - Modelo NORMAM', {'local': cab.get('local_normam') or cab['local']})]:
        arq = os.path.join(tmp, nome + '.docx')
        func(os.path.join(base, 'modelos', f'lista_{tipo}.docx'), arq,
             {'porto': cab['porto'], 'data': d('data'), 'procedencia': cab['procedencia'], 'local': cab['local'], 'data_doc': d('data_doc'), 'comandante': cmt, **extra},
             pessoas)
        pdf = soffice_pdf(arq, tmp)
        cam = f'listas/{lid}/{nome_seguro(nome)}'
        enviar('formularios', cam + '.docx', arq, DOCX)
        enviar('formularios', cam + '.pdf', pdf)
        saidas[tipo] = {'docx': cam + '.docx', 'pdf': cam + '.pdf'}
    dms = ped.get('dms')
    if dms:   # Declaração Marítima de Saúde e Declaração (ANVISA)
        br_ = lambda iso: dt.date.fromisoformat(iso).strftime('%d/%m/%Y') if iso else ''
        dd = d('data_doc')
        for tipo, nome, mapa in [
            ('dms', f'{dia} DMS', {'PORTO': cab['porto'], 'DATA': dd.strftime('%d/%m/%Y'), 'CMT': cmt, 'DE': dms.get('de') or cab['procedencia'],
                                   'PARA': dms.get('para') or cab['porto'], 'CCS_LOCAL': dms.get('ccs_local') or '', 'CCS_DATA': br_(dms.get('ccs_data')),
                                   'ESCALAS': dms.get('escalas') or 'N/A'}),
            ('declaracao', f'{dia} Declaracao', {'ULT_ATEND': br_(dms.get('ult_atend')), 'CMT': cmt, 'DATA_EXT': listas.data_ext(dd)})]:
            arq = os.path.join(tmp, nome + '.docx')
            listas.preencher(os.path.join(base, 'modelos', f'{tipo}.docx'), arq, mapa)
            pdf = soffice_pdf(arq, tmp)
            cam = f'listas/{lid}/{nome_seguro(nome)}'
            enviar('formularios', cam + '.docx', arq, DOCX)
            enviar('formularios', cam + '.pdf', pdf)
            saidas['dms' if tipo == 'dms' else 'decl'] = {'docx': cam + '.docx', 'pdf': cam + '.pdf'}
    patch('listas_tripulantes', f'id=eq.{lid}', {'status': 'pronto', 'arquivos': saidas, 'erro': None})
    print('lista', lid, 'pronta com', len(pessoas), 'tripulantes')


def limpar_entrada():
    """Apaga da pasta temporária entrada/ os arquivos com mais de 1 dia (leituras que ninguém salvou nem descartou)."""
    try:
        r = requests.post(f'{URL}/storage/v1/object/list/certificados', headers=H,
                          json={'prefix': 'entrada/', 'limit': 1000}, timeout=30)
        r.raise_for_status()
        limite = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=1)).isoformat()
        velhos = [f"entrada/{o['name']}" for o in r.json() if o.get('id') and (o.get('created_at') or '') < limite]
        if velhos:
            requests.delete(f'{URL}/storage/v1/object/certificados', headers=H, json={'prefixes': velhos}, timeout=30).raise_for_status()
        print('entrada/ limpa:', len(velhos))
    except Exception as e:
        print('limpeza da entrada falhou:', e)


def main():
    hoje = dt.datetime.now(TZ).date()
    jobs = trabalhos(hoje)
    lst = listas_pendentes()
    if '--check' in sys.argv:
        limpar_entrada()
        out = os.environ.get('GITHUB_OUTPUT')
        if out:
            open(out, 'a').write(f"need={'true' if jobs or lst else 'false'}\n")
        print('trabalhos:', [(str(j[0]), str(j[1]), j[2]) for j in jobs], 'listas:', len(lst))
        return
    for item in lst:   # listas de tripulantes primeiro: são rápidas e costumam ser urgentes (DUV)
        try:
            fazer_lista(item)
        except Exception as e:
            import traceback; traceback.print_exc()
            patch('listas_tripulantes', f"id=eq.{item['id']}", {'status': 'erro', 'erro': f'{type(e).__name__}: {e}'[:500]})
    if not jobs:
        print('nada a fazer')
        return
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from gerar import gerar
    tripulantes = get('tripulantes', 'select=id,nome,cargo,a_bordo,ativo&ativo=eq.true')
    assinaturas = get('assinaturas', 'select=tripulante_id,tipo,caminho')
    pasta = tempfile.mkdtemp()
    for a in assinaturas:
        try:
            baixar('assinaturas', a['caminho'], os.path.join(pasta, a['caminho']))
        except Exception as e:
            print('assinatura não baixou', a['caminho'], e)
    for sexta, data_doc, pid, ped in jobs:
        try:
            fazer(sexta, data_doc, pid, ped, tripulantes, assinaturas, pasta)
        except Exception as e:  # um pedido com problema não trava os outros nem fica "Gerando…" para sempre
            import traceback; traceback.print_exc()
            if pid:
                patch('formularios', f'id=eq.{pid}', {'status': 'erro', 'erro': f'{type(e).__name__}: {e}'[:500]})


def fazer(sexta, data_doc, pid, ped, tripulantes, assinaturas, pasta):
    from gerar import gerar
    atual, cfg = embarque_atual(sexta)
    if not atual:
        print('sexta fora de embarque', sexta)
        if pid:
            patch('formularios', f'id=eq.{pid}', {'status': 'erro', 'erro': 'Data fora de um embarque'})
        return
    if pid:
        patch('formularios', f'id=eq.{pid}', {'status': 'gerando'})
    sx = sextas(*atual)
    saida = tempfile.mkdtemp()
    feitos, erros = gerar(sexta, atual[0], sx, tripulantes, assinaturas, pasta, cfg.get('mnc_rotacao', []), saida, data_doc,
                          codigos=ped.get('codigos') or None, ajustes=ped.get('ajustes') or None,
                          pragas=cfg.get('pragas_cert'))
    semana = [s.isoformat() for s in sx].index(sexta.isoformat()) + 1
    linhas = []
    for cod, titulo, arq in feitos:   # primeiro sobe os PDFs novos; só depois apaga os antigos
        caminho = f"{sexta.isoformat()}/{nome_seguro(os.path.basename(arq))}"
        enviar('formularios', caminho, arq)
        linhas.append({'codigo': cod, 'titulo': titulo, 'data_ref': sexta.isoformat(), 'semana': semana, 'arquivo': caminho, 'status': 'pronto'})
    if feitos:
        cods = sorted({f[0] for f in feitos})
        delete('formularios', f"data_ref=eq.{sexta.isoformat()}&arquivo=not.is.null&codigo=in.({','.join(cods)})")
    todos = sorted({f[0] for f in feitos} | {e[0] for e in erros})
    if todos:  # erro antigo do mesmo formulário sai da tela
        delete('formularios', f"data_ref=eq.{sexta.isoformat()}&status=eq.erro&codigo=in.({','.join(todos)})")
    for cod, msg in erros:
        linhas.append({'codigo': cod, 'titulo': cod, 'data_ref': sexta.isoformat(), 'semana': semana, 'status': 'erro', 'erro': msg[:500]})
    if linhas:
        post('formularios', linhas, prefer='return=minimal')
    if pid:
        delete('formularios', f'id=eq.{pid}')
    print(sexta, 'gerados:', len(feitos), 'erros:', erros)


if __name__ == '__main__':
    main()
