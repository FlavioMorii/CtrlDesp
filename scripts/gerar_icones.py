"""Gera os ícones PNG do PWA sem dependências externas (só zlib/struct).

Desenho: fundo azul-escuro com uma "nota" branca e um círculo central.
Uso: python3 scripts/gerar_icones.py
"""
import os
import struct
import zlib

FUNDO = (30, 58, 138)
BRANCO = (255, 255, 255)


def pixel(x: float, y: float) -> tuple:
    # Coordenadas normalizadas 0..1. Nota retangular com cantos arredondados.
    nx0, nx1, ny0, ny1, r = 0.18, 0.82, 0.30, 0.70, 0.05
    dentro_nota = nx0 <= x <= nx1 and ny0 <= y <= ny1
    if dentro_nota:
        cx = min(max(x, nx0 + r), nx1 - r)
        cy = min(max(y, ny0 + r), ny1 - r)
        if (x - cx) ** 2 + (y - cy) ** 2 > r * r:
            dentro_nota = False
    if not dentro_nota:
        return FUNDO
    d = ((x - 0.5) ** 2 + (y - 0.5) ** 2) ** 0.5
    if 0.08 <= d <= 0.12:
        return FUNDO
    if (abs(x - nx0 - 0.07) < 0.025 or abs(x - nx1 + 0.07) < 0.025) and abs(y - 0.5) < 0.025:
        return FUNDO
    return BRANCO


def png(tamanho: int, caminho: str) -> None:
    linhas = bytearray()
    for j in range(tamanho):
        linhas.append(0)
        for i in range(tamanho):
            linhas.extend(pixel((i + 0.5) / tamanho, (j + 0.5) / tamanho))

    def chunk(tipo: bytes, dados: bytes) -> bytes:
        return struct.pack('>I', len(dados)) + tipo + dados + struct.pack('>I', zlib.crc32(tipo + dados) & 0xFFFFFFFF)

    ihdr = struct.pack('>IIBBBBB', tamanho, tamanho, 8, 2, 0, 0, 0)
    conteudo = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(bytes(linhas), 9)) + chunk(b'IEND', b'')
    with open(caminho, 'wb') as f:
        f.write(conteudo)


if __name__ == '__main__':
    base = os.path.join(os.path.dirname(__file__), '..', 'public')
    png(192, os.path.join(base, 'pwa-192x192.png'))
    png(512, os.path.join(base, 'pwa-512x512.png'))
    png(180, os.path.join(base, 'apple-touch-icon.png'))
    print('Ícones gerados em public/')
