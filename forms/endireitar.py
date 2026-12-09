"""Roda no GitHub Actions: endireita PDFs e fotos de certificados que estão de lado ou de cabeça para baixo
e marca documentos avulsos da Marinha (Capitania dos Portos etc.) e de vacina.

Gira só o "ponteiro" de rotação da página (/Rotate) — não recomprime nem perde qualidade.
Processa os arquivos ainda não verificados (cert_arquivos.verificado = false).
O repositório é público: o log mostra só contagens, nunca nomes de arquivo ou de pessoas.
"""
import io, os, re, subprocess, tempfile, unicodedata
import requests
from pypdf import PdfReader, PdfWriter
from PIL import Image

URL = os.environ['SUPABASE_URL'].rstrip('/')
KEY = os.environ['SUPABASE_SERVICE_KEY']
H = {'apikey': KEY, 'Authorization': f'Bearer {KEY}'}
q = requests.utils.quote
MARINHA = re.compile(r'capitania dos portos|capitania fluvial|delegacia da capitania|marinha do brasil|diretoria de portos|graca aranha|bras de aguiar|ciaga|ciaba|caderneta de inscricao e registro|\bcfaq\b|aquaviari')
VACINA = re.compile(r'vacina|imuniza|febre amarela|antitetan|covid')


def sem_acento(s):
    return unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()


def osd(png):
    """Graus para girar no sentido horário (0, 90, 180, 270) ou 0 se a leitura não for confiável."""
    r = subprocess.run(['tesseract', png, '-', '--psm', '0'], capture_output=True, text=True)
    m, c = re.search(r'Rotate: (\d+)', r.stdout), re.search(r'Orientation confidence: ([\d.]+)', r.stdout)
    if not m or not c or float(c.group(1)) < 2.5:
        return 0
    return int(m.group(1)) % 360


def osd_ok(png):
    """A leitura de orientação deu certo e a página já está em pé."""
    r = subprocess.run(['tesseract', png, '-', '--psm', '0'], capture_output=True, text=True)
    c = re.search(r'Orientation confidence: ([\d.]+)', r.stdout)
    return bool(c and float(c.group(1)) >= 2.5)


def texto_ocr(png):
    return subprocess.run(['tesseract', png, '-', '-l', 'por', '--psm', '3'], capture_output=True, text=True).stdout


def tratar_pdf(dados, tmp, quer_texto):
    arq = os.path.join(tmp, 'doc.pdf'); open(arq, 'wb').write(dados)
    rd = PdfReader(io.BytesIO(dados))
    w = PdfWriter(clone_from=rd)
    mudou, texto = 0, ''
    for i, pg in enumerate(w.pages[:8]):
        rot, png = 0, None
        for dpi in (150, 220):   # se não der para ler a orientação em 150 dpi, tenta com mais detalhe
            base = os.path.join(tmp, f'p{i}_{dpi}')
            subprocess.run(['pdftoppm', '-r', str(dpi), '-png', '-singlefile', '-f', str(i + 1), '-l', str(i + 1), arq, base],
                           capture_output=True)
            if os.path.exists(base + '.png'):
                png = base + '.png'; rot = osd(png)
                if rot or osd_ok(png):
                    break
        if not png:
            continue
        if rot:
            pg.rotate(rot); mudou += 1
        if quer_texto and i == 0:
            try:
                texto = (pg.extract_text() or '')
            except Exception:
                texto = ''
            if len(texto.strip()) < 40:
                if rot:
                    Image.open(png).rotate(-rot, expand=True).save(png)
                texto = texto_ocr(png)
    if not mudou:
        return None, texto
    out = io.BytesIO(); w.write(out)
    return out.getvalue(), texto


def tratar_img(dados, tmp, quer_texto, ext):
    im = Image.open(io.BytesIO(dados))
    png = os.path.join(tmp, 'img.png'); im.convert('RGB').save(png)
    rot = osd(png)
    texto = ''
    if rot:
        im = im.rotate(-rot, expand=True)
    if quer_texto:
        im.convert('RGB').save(png); texto = texto_ocr(png)
    if not rot:
        return None, texto
    out = io.BytesIO(); im.convert('RGB').save(out, 'PNG' if ext == 'png' else 'JPEG', quality=92)
    return out.getvalue(), texto


def main():
    linhas = requests.get(f'{URL}/rest/v1/cert_arquivos?select=id,caminho,coluna&verificado=eq.false&order=id&limit=2000',
                          headers=H, timeout=60).json()
    gir = marc = erro = 0
    for l in linhas:
        caminho = l['caminho']; ext = caminho.rsplit('.', 1)[-1].lower()
        upd = {'verificado': True}
        try:
            r = requests.get(f'{URL}/storage/v1/object/certificados/{q(caminho)}', headers=H, timeout=120)
            if r.status_code != 200:
                raise RuntimeError(r.status_code)
            avulso = l['coluna'] == 'EXTRA'
            with tempfile.TemporaryDirectory() as tmp:
                if ext == 'pdf':
                    novo, texto = tratar_pdf(r.content, tmp, avulso)
                    tipo = 'application/pdf'
                elif ext in ('jpg', 'jpeg', 'png'):
                    novo, texto = tratar_img(r.content, tmp, avulso, ext)
                    tipo = 'image/png' if ext == 'png' else 'image/jpeg'
                else:
                    novo, texto = None, ''
            if novo:
                up = requests.post(f'{URL}/storage/v1/object/certificados/{q(caminho)}',
                                   headers={**H, 'Content-Type': tipo, 'x-upsert': 'true'}, data=novo, timeout=120)
                if not up.ok:
                    raise RuntimeError(up.status_code)
                gir += 1
            if avulso:
                t = sem_acento(texto + ' ' + caminho)
                if VACINA.search(sem_acento(caminho)):   # o nome manda: "vacinas" é vacina mesmo que o texto cite a Marinha
                    upd['secao'] = 'vac'; marc += 1
                elif MARINHA.search(t):
                    upd['secao'] = 'mar'; marc += 1
                elif VACINA.search(t):
                    upd['secao'] = 'vac'; marc += 1
        except Exception as e:
            erro += 1
            upd = {'verificado': False}   # tenta de novo na próxima rodada
            print('falha em um arquivo:', type(e).__name__)
        requests.patch(f"{URL}/rest/v1/cert_arquivos?id=eq.{l['id']}", headers={**H, 'Content-Type': 'application/json'},
                       json=upd, timeout=30)
    print(f'verificados: {len(linhas)} · endireitados: {gir} · avulsos classificados: {marc} · falhas: {erro}')


if __name__ == '__main__':
    main()
