"""Gera os ícones PNG do PWA sem dependências externas (só zlib/struct).

Desenho: fundo azul-escuro com uma "nota" branca e um círculo central.
Uso: python3 scripts/gerar_icones.py
"""
import os
import struct
import zlib

FUNDO = (30, 58, 138)     # azul-escuro do app (#1e3a8a)
BRANCO = (255, 255, 255)
AMBAR = (251, 191, 36)    # moedas (#fbbf24)
ESCALA = 0.82             # o desenho ocupa 82% do ícone (margem segura para máscaras)


def _dentro_casa(x: float, y: float) -> bool:
    # Telhado: triângulo com ápice em (0.5, 0.18) e base de y=0.44 a 0.32 de meia largura.
    if 0.18 <= y <= 0.44:
        meia = (y - 0.18) / 0.26 * 0.32
        if abs(x - 0.5) <= meia:
            return True
    # Corpo da casa.
    return 0.26 <= x <= 0.74 and 0.44 <= y <= 0.80


def _dentro_porta(x: float, y: float) -> bool:
    return 0.44 <= x <= 0.56 and 0.60 <= y <= 0.80


def _moeda(x: float, y: float) -> bool:
    # Três moedas empilhadas à direita da casa.
    for cy in (0.64, 0.72, 0.80):
        if (x - 0.86) ** 2 + (y - cy) ** 2 <= 0.065 ** 2:
            return True
    return False


def pixel(x: float, y: float) -> tuple:
    # Coordenadas normalizadas 0..1 do ícone; o desenho é reduzido pela ESCALA.
    x = 0.5 + (x - 0.5) / ESCALA
    y = 0.5 + (y - 0.5) / ESCALA
    if _moeda(x, y):
        return AMBAR
    if _dentro_porta(x, y):
        return FUNDO
    if _dentro_casa(x, y):
        return BRANCO
    return FUNDO


def png(tamanho: int, caminho: str) -> None:
    linhas = bytearray()
    for j in range(tamanho):
        linhas.append(0)
        for i in range(tamanho):
            r = g = b = 0
            for dj in (0.25, 0.5, 0.75):
                for di in (0.25, 0.5, 0.75):
                    cor = pixel((i + di) / tamanho, (j + dj) / tamanho)
                    r += cor[0]; g += cor[1]; b += cor[2]
            linhas.extend(bytes((round(r / 9), round(g / 9), round(b / 9))))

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
