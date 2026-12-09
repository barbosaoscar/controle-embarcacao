"""Roda no GitHub Actions. Dois modos:
  detectar: lê o nome escrito em cada certificado guardado e grava em cert_arquivos.dono_detectado
            o tripulante encontrado (ou '?' se não achar ninguém).
  mover:    para as linhas com cert_arquivos.mover_para preenchido, move o arquivo para a pasta do
            tripulante certo e atualiza o banco.
O repositório é público: o log mostra só contagens.
"""
import os, re, subprocess, sys, tempfile, unicodedata
import requests

URL = os.environ['SUPABASE_URL'].rstrip('/')
KEY = os.environ['SUPABASE_SERVICE_KEY']
H = {'apikey': KEY, 'Authorization': f'Bearer {KEY}'}
HJ = {**H, 'Content-Type': 'application/json'}
q = requests.utils.quote
PARTICULAS = {'de', 'da', 'do', 'das', 'dos', 'e'}


def sa(s):
    return re.sub(r'\s+', ' ', unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower())


def texto(caminho, dados, tmp):
    ext = caminho.rsplit('.', 1)[-1].lower()
    arq = os.path.join(tmp, 'a.' + ext); open(arq, 'wb').write(dados)
    t = ''
    if ext == 'pdf':
        t = subprocess.run(['pdftotext', '-l', '2', arq, '-'], capture_output=True, text=True).stdout
        if len(t.strip()) < 60:
            subprocess.run(['pdftoppm', '-r', '170', '-png', '-singlefile', '-f', '1', '-l', '1', arq, os.path.join(tmp, 'p')], capture_output=True)
            img = os.path.join(tmp, 'p.png')
            if os.path.exists(img):
                t = subprocess.run(['tesseract', img, '-', '-l', 'por'], capture_output=True, text=True).stdout
    elif ext in ('jpg', 'jpeg', 'png'):
        t = subprocess.run(['tesseract', arq, '-', '-l', 'por'], capture_output=True, text=True).stdout
    # junta letras espaçadas ("J O S E") e tira espaços dentro de palavras quebradas pelo PDF
    t = sa(t)
    return t, re.sub(r'\s', '', t)


def quem(t, compacto, trips):
    """Tripulante cujo nome aparece no texto: precisa do primeiro nome e de um sobrenome."""
    achou = []
    for tr in trips:
        partes = [p for p in sa(tr['nome']).split() if p not in PARTICULAS]
        if len(partes) < 2:
            continue
        primeiro, sobrenomes = partes[0], partes[1:]
        def tem(p):
            return re.search(r'\b' + re.escape(p) + r'\b', t) or (len(p) >= 5 and p in compacto)
        if tem(primeiro):
            n = sum(1 for p in sobrenomes if tem(p))
            if n:
                achou.append((n, tr['id']))
    if not achou:
        return '?'
    achou.sort(reverse=True)
    if len(achou) > 1 and achou[0][0] == achou[1][0]:
        return '?'   # empate: não arrisca
    return achou[0][1]


def detectar():
    trips = requests.get(f'{URL}/rest/v1/tripulantes?select=id,nome', headers=H, timeout=60).json()
    linhas = requests.get(f'{URL}/rest/v1/cert_arquivos?select=id,tripulante_id,caminho&dono_detectado=is.null&order=id&limit=3000',
                          headers=H, timeout=60).json()
    certo = outro = nada = falha = 0
    for l in linhas:
        try:
            r = requests.get(f"{URL}/storage/v1/object/certificados/{q(l['caminho'])}", headers=H, timeout=120)
            r.raise_for_status()
            with tempfile.TemporaryDirectory() as tmp:
                t, c = texto(l['caminho'], r.content, tmp)
            d = quem(t, c, trips)
            if d == '?': nada += 1
            elif d == l['tripulante_id']: certo += 1
            else: outro += 1
        except Exception as e:
            falha += 1; print('falha:', type(e).__name__); continue
        requests.patch(f"{URL}/rest/v1/cert_arquivos?id=eq.{l['id']}", headers=HJ, json={'dono_detectado': d}, timeout=30)
    print(f'lidos {len(linhas)} · no dono certo {certo} · em outra pasta {outro} · sem nome legível {nada} · falhas {falha}')


def mover():
    linhas = requests.get(f'{URL}/rest/v1/cert_arquivos?select=*&mover_para=not.is.null', headers=H, timeout=60).json()
    ok = 0
    for l in linhas:
        novo_trip = l['mover_para']
        resto = l['caminho'].split('/', 1)[1]
        novo = f'{novo_trip}/{resto}'
        r = requests.post(f'{URL}/storage/v1/object/move', headers=HJ,
                          json={'bucketId': 'certificados', 'sourceKey': l['caminho'], 'destinationKey': novo}, timeout=60)
        if not r.ok:
            print('falha ao mover:', r.status_code); continue
        # se o arquivo estava ligado à planilha do tripulante errado, desliga
        requests.patch(f"{URL}/rest/v1/certificados?arquivo=eq.{q(l['caminho'])}", headers=HJ, json={'arquivo': None}, timeout=30)
        requests.patch(f"{URL}/rest/v1/cert_arquivos?id=eq.{l['id']}", headers=HJ,
                       json={'tripulante_id': novo_trip, 'caminho': novo, 'mover_para': None, 'dono_detectado': novo_trip}, timeout=30)
        # no tripulante certo: liga à planilha se a coluna estiver sem PDF
        if l['coluna'] != 'EXTRA' and l.get('atual'):
            requests.patch(f"{URL}/rest/v1/certificados?tripulante_id=eq.{novo_trip}&coluna=eq.{l['coluna']}&arquivo=is.null",
                           headers=HJ, json={'arquivo': novo}, timeout=30)
        ok += 1
    print(f'movidos {ok} de {len(linhas)}')


if __name__ == '__main__':
    mover() if 'mover' in sys.argv else detectar()
