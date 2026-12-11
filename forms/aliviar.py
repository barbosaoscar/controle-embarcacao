"""Roda no GitHub Actions: alivia os PDFs já guardados dos tripulantes, SEM PERDA de qualidade.

O que faz (igual ao app, versão 85):
  - tira dados escondidos de edição (Illustrator/Photoshop) e objetos que nada usa;
  - comprime sem perda os fluxos (inclusive por cima dos JPEGs: [FlateDecode DCTDecode]).
Não reduz resolução, não muda cor, não transforma a página em imagem.

Segurança:
  - antes de trocar, guarda o ORIGINAL em  backup-original/<caminho>  (mesmo bucket privado);
  - só troca se a nova versão tiver as mesmas páginas e cada página ficar idêntica na renderização;
  - do Oscar, só os certificados NR (os demais ficam originais).
O repositório é público: o log mostra só contagens e tamanhos totais, nunca nomes.
"""
import os, re, subprocess, sys, tempfile, unicodedata, zlib
import requests
import pikepdf
from PIL import Image, ImageChops, ImageStat

URL = os.environ['SUPABASE_URL'].rstrip('/')
KEY = os.environ['SUPABASE_SERVICE_KEY']
H = {'apikey': KEY, 'Authorization': f'Bearer {KEY}'}
q = requests.utils.quote
OSCAR = 'oscar-barbosa-dos-santos-neto'
BACKUP = 'backup-original/'
MIN_BYTES = 300 * 1024


def aliviar(dados, tmp):
    src = os.path.join(tmp, 'a.pdf'); dst = os.path.join(tmp, 'b.pdf')
    open(src, 'wb').write(dados)
    pdf = pikepdf.open(src)
    for o in pdf.objects:
        if isinstance(o, (pikepdf.Dictionary, pikepdf.Stream)):
            for k in ('/PieceInfo', '/Thumb'):
                if k in o:
                    del o[k]
        if isinstance(o, pikepdf.Stream) and o.get('/Subtype') == '/Image' and o.get('/Filter') == '/DCTDecode':
            raw = o.read_raw_bytes()
            if len(raw) < 20000:
                continue
            z = zlib.compress(raw, 9)
            if len(z) < len(raw) * 0.9:
                parms = o.get('/DecodeParms')
                o.write(z, filter=[pikepdf.Name.FlateDecode, pikepdf.Name.DCTDecode],
                        decode_parms=[None, parms] if parms is not None else None)
    for p in pdf.pages:
        if '/PieceInfo' in p:
            del p['/PieceInfo']
    pdf.remove_unreferenced_resources()
    pdf.save(dst, compress_streams=True, recompress_flate=True,
             object_stream_mode=pikepdf.ObjectStreamMode.generate)
    pdf.close()
    return src, dst


def paginas(arq):
    with pikepdf.open(arq) as p:
        return len(p.pages)


def igual(a, b, tmp):
    """Renderiza as duas versões e compara página por página."""
    n = paginas(a)
    if n != paginas(b) or n > 60:
        return False
    for nome, arq in (('x', a), ('y', b)):
        r = subprocess.run(['pdftoppm', '-r', '60', '-png', arq, os.path.join(tmp, nome)], capture_output=True)
        if r.returncode != 0:
            return False
    xs = sorted(f for f in os.listdir(tmp) if f.startswith('x-'))
    ys = sorted(f for f in os.listdir(tmp) if f.startswith('y-'))
    if len(xs) != n or len(ys) != n:
        return False
    for fx, fy in zip(xs, ys):
        ix = Image.open(os.path.join(tmp, fx)).convert('RGB'); iy = Image.open(os.path.join(tmp, fy)).convert('RGB')
        if ix.size != iy.size:
            return False
        dif = ImageStat.Stat(ImageChops.difference(ix, iy)).mean
        if max(dif) > 0.5:
            return False
    return True


def eh_nr(l, cols):
    """Certificado NR (mesma regra da pasta do app: seção 'E) Certificados NR'). Do Oscar, só esses são aliviados."""
    if l['coluna'] != 'EXTRA':
        c = cols.get(l['coluna']) or {}
        return bool(re.search(r'academy|NR', c.get('grupo') or '', re.I) and re.match(r'\s*NR\b', c.get('certificado') or '', re.I))
    if l.get('secao_fixa') and l.get('secao'):
        return l['secao'] == 'nr'
    n = unicodedata.normalize('NFKD', l.get('nome_original') or l['caminho']).encode('ascii', 'ignore').decode().lower()
    if re.search(r'vacina|marinha|capitania|aquaviari|stcw|\bcir\b|\bcpd\b|cpf|passaporte|\bcnh\b', n):
        return False
    return bool(re.search(r'\bnr\s*-?\s*\d', n))


def existe(caminho):
    r = requests.head(f'{URL}/storage/v1/object/certificados/{q(caminho)}', headers=H, timeout=60)
    return r.status_code == 200


def main():
    linhas, ini = [], 0
    while True:
        r = requests.get(f'{URL}/rest/v1/cert_arquivos?select=id,caminho,tripulante_id,coluna,nome_original,secao,secao_fixa&order=id&offset={ini}&limit=1000',
                         headers=H, timeout=60).json()
        linhas += r; ini += 1000
        if len(r) < 1000:
            break
    cols = {c['coluna']: c for c in requests.get(f'{URL}/rest/v1/planilha_colunas?select=coluna,grupo,certificado', headers=H, timeout=60).json()}
    alvo = [l for l in linhas if (l['caminho'] or '').lower().endswith('.pdf') and (l['tripulante_id'] != OSCAR or eh_nr(l, cols))]
    vistos = set(); antes = depois = trocados = iguais_ja = recusados = falhas = pequenos = 0
    for l in alvo:
        caminho = l['caminho']
        if caminho in vistos:
            continue
        vistos.add(caminho)
        try:
            r = requests.get(f'{URL}/storage/v1/object/certificados/{q(caminho)}', headers=H, timeout=180)
            if r.status_code != 200:
                raise RuntimeError(r.status_code)
            dados = r.content
            if len(dados) < MIN_BYTES:
                pequenos += 1; continue
            with tempfile.TemporaryDirectory() as tmp:
                src, dst = aliviar(dados, tmp)
                novo = open(dst, 'rb').read()
                if len(novo) > len(dados) * 0.85:
                    iguais_ja += 1; continue
                if not igual(src, dst, tmp):
                    recusados += 1; continue
            # 1º guarda o original; só depois troca
            bk = BACKUP + caminho
            if not existe(bk):
                up = requests.post(f'{URL}/storage/v1/object/certificados/{q(bk)}',
                                   headers={**H, 'Content-Type': 'application/pdf'}, data=dados, timeout=180)
                if not up.ok:
                    raise RuntimeError('backup ' + str(up.status_code))
            up = requests.post(f'{URL}/storage/v1/object/certificados/{q(caminho)}',
                               headers={**H, 'Content-Type': 'application/pdf', 'x-upsert': 'true'}, data=novo, timeout=180)
            if not up.ok:
                raise RuntimeError(up.status_code)
            antes += len(dados); depois += len(novo); trocados += 1
        except Exception as e:
            falhas += 1
            print('falha em um arquivo:', type(e).__name__)
    mb = lambda b: f'{b / 1048576:.1f} MB'
    print(f'PDFs analisados: {len(vistos)} · aliviados: {trocados} ({mb(antes)} -> {mb(depois)}) · '
          f'já leves: {pequenos + iguais_ja} · recusados na conferência: {recusados} · falhas: {falhas}')


def backup():
    """Só copia, não altera nada: todos os arquivos guardados vão para backup-original/ (cópia feita dentro do servidor)."""
    linhas, ini = [], 0
    while True:
        r = requests.get(f'{URL}/rest/v1/cert_arquivos?select=caminho&order=id&offset={ini}&limit=1000', headers=H, timeout=60).json()
        linhas += r; ini += 1000
        if len(r) < 1000:
            break
    feitos = ja = falhas = 0
    for caminho in sorted({l['caminho'] for l in linhas if l['caminho']}):
        bk = BACKUP + caminho
        try:
            if existe(bk):
                ja += 1; continue
            r = requests.post(f'{URL}/storage/v1/object/copy', headers={**H, 'Content-Type': 'application/json'},
                              json={'bucketId': 'certificados', 'sourceKey': caminho, 'destinationKey': bk}, timeout=120)
            if not r.ok:
                raise RuntimeError(r.status_code)
            feitos += 1
        except Exception as e:
            falhas += 1
            print('falha em um arquivo:', type(e).__name__)
    print(f'backup: {feitos} copiados agora · {ja} já tinham cópia · falhas: {falhas}')


def apagar_backup():
    """Apaga a pasta backup-original/ (o Oscar guarda o backup no notebook)."""
    linhas, ini = [], 0
    while True:
        r = requests.get(f'{URL}/rest/v1/cert_arquivos?select=caminho&order=id&offset={ini}&limit=1000', headers=H, timeout=60).json()
        linhas += r; ini += 1000
        if len(r) < 1000:
            break
    nomes = sorted({BACKUP + l['caminho'] for l in linhas if l['caminho']})
    apagados = 0
    for i in range(0, len(nomes), 100):
        r = requests.delete(f'{URL}/storage/v1/object/certificados', headers={**H, 'Content-Type': 'application/json'},
                            json={'prefixes': nomes[i:i + 100]}, timeout=120)
        if r.ok:
            apagados += len(r.json())
        else:
            print('falha num lote:', r.status_code)
    print(f'backup apagado: {apagados} arquivo(s)')


if __name__ == '__main__':
    if 'apagar-backup' in sys.argv:
        apagar_backup(); sys.exit()
    backup() if 'backup' in sys.argv else main()
