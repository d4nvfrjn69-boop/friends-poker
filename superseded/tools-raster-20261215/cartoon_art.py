#!/usr/bin/env python3
"""Checklist #30/#31: code-drawn cartoon art for the three style sets (table scenes, felt, chips, awards, player back).
Drawn with Pillow only from the existing project art (player_back silhouette) - no external images. $0.
usage: python3 tools/cartoon_art.py client/public/styles"""
import sys, os, math, random
from PIL import Image, ImageDraw, ImageFilter, ImageOps

STYLES = {
    # felt, felt shade, rail, rail outline, background, accent dots
    'sticker-comic': dict(felt=(255, 196, 61), shade=(240, 150, 40), rail=(255, 255, 255), ink=(20, 20, 30), bg=(255, 92, 138), dots=(255, 230, 90), chip=[(255, 92, 138), (30, 30, 40), (60, 170, 255)], metal=(255, 205, 60)),
    'bubble-bounce': dict(felt=(86, 200, 190), shade=(50, 160, 160), rail=(255, 214, 236), ink=(70, 40, 110), bg=(150, 120, 230), dots=(255, 190, 230), chip=[(255, 140, 200), (120, 90, 220), (90, 210, 230)], metal=(255, 190, 90)),
    'toon-ink':      dict(felt=(235, 230, 215), shade=(200, 195, 180), rail=(40, 40, 48), ink=(10, 10, 14), bg=(60, 64, 80), dots=(230, 70, 70), chip=[(220, 60, 60), (30, 30, 36), (240, 236, 220)], metal=(200, 200, 210)),
}

def halftone(img, color, step=28, r=5):
    d = ImageDraw.Draw(img, 'RGBA')
    W, H = img.size
    for y in range(step // 2, H, step):
        off = (step // 2) if (y // step) % 2 else 0
        for x in range(step // 2 + off, W, step):
            d.ellipse([x - r, y - r, x + r, y + r], fill=color + (70,))

def table_scene(style, W, H, galaxy):
    p = STYLES[style]
    img = Image.new('RGB', (W, H), p['bg'])
    if style == 'sticker-comic': halftone(img, p['dots'], 34, 6)
    elif style == 'bubble-bounce':
        d = ImageDraw.Draw(img, 'RGBA'); rnd = random.Random(7)
        for _ in range(60):
            x, y, r = rnd.randrange(W), rnd.randrange(H), rnd.randrange(10, 40)
            d.ellipse([x - r, y - r, x + r, y + r], outline=p['dots'] + (150,), width=4)
    else:
        d = ImageDraw.Draw(img, 'RGBA')
        for k in range(0, W + H, 46): d.line([(k, 0), (k - H, H)], fill=p['dots'] + (60,), width=8)
    S = 3  # supersample the table
    lay = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
    cx, cy = W * S / 2, H * S * 0.50
    ow, oh = W * S * 0.44, H * S * 0.33
    ink = p['ink'] + (255,)
    d.ellipse([cx - ow - 10*S, cy - oh + 14*S, cx + ow + 10*S, cy + oh + 30*S], fill=(0, 0, 0, 90))  # drop shadow
    d.ellipse([cx - ow - 6*S, cy - oh - 6*S, cx + ow + 6*S, cy + oh + 18*S], fill=ink)  # outline
    rail = tuple(max(0, c - 50) for c in p['rail'])
    d.ellipse([cx - ow, cy - oh + 12*S, cx + ow, cy + oh + 12*S], fill=rail + (255,))
    d.ellipse([cx - ow, cy - oh, cx + ow, cy + oh], fill=p['rail'] + (255,), outline=ink, width=4*S)
    iw, ih = ow * 0.86, oh * 0.80
    d.ellipse([cx - iw, cy - ih, cx + iw, cy + ih], fill=p['shade'] + (255,), outline=ink, width=4*S)
    d.ellipse([cx - iw, cy - ih - 3*S, cx + iw, cy + ih - 6*S], fill=p['felt'] + (255,), outline=ink, width=3*S)
    if galaxy:  # galaxy felt: a bold cartoon swirl
        for t in range(0, 720, 6):
            a = math.radians(t); rr = t / 720
            x = cx + math.cos(a) * iw * 0.55 * rr; y = cy + math.sin(a) * ih * 0.55 * rr
            s = (3 + 9 * rr) * S
            d.ellipse([x - s, y - s, x + s, y + s], fill=p['dots'] + (200,))
    lay = lay.resize((W, H), Image.LANCZOS)
    img = img.convert('RGBA'); img.alpha_composite(lay)
    return img.convert('RGB')

def felt_only(style, W, H):
    p = STYLES[style]
    img = Image.new('RGB', (W, H), p['felt'])
    halftone(img, p['shade'], 30, 5)
    return img

def chip(style, base, S=128):
    p = STYLES[style]; k = 4; n = S * k
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    ink = p['ink'] + (255,)
    top = int(n * 0.10); hgt = int(n * 0.62)
    # side of the stack
    d.rounded_rectangle([n*0.06, top + hgt*0.25, n*0.94, top + hgt + n*0.16], radius=n*0.12, fill=tuple(max(0, c - 60) for c in base) + (255,), outline=ink, width=3*k)
    for yy in (0.45, 0.62):
        d.line([n*0.08, top + hgt*yy + n*0.08, n*0.92, top + hgt*yy + n*0.08], fill=ink, width=2*k)
    d.ellipse([n*0.06, top, n*0.94, top + hgt], fill=base + (255,), outline=ink, width=4*k)
    # edge spots
    for i in range(8):
        a = math.radians(i * 45)
        x = n/2 + math.cos(a) * n*0.37; y = top + hgt/2 + math.sin(a) * hgt*0.37
        d.ellipse([x - n*0.055, y - n*0.04, x + n*0.055, y + n*0.04], fill=p['rail'] + (255,), outline=ink, width=2*k)
    d.ellipse([n*0.27, top + hgt*0.22, n*0.73, top + hgt*0.78], fill=tuple(min(255, c + 50) for c in base) + (255,), outline=ink, width=3*k)
    d.ellipse([n*0.36, top + hgt*0.30, n*0.50, top + hgt*0.44], fill=(255, 255, 255, 170))  # gloss
    return im.resize((S, S), Image.LANCZOS)

def chips_stack(style, W=384, H=139):
    p = STYLES[style]
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    for i, (col, x) in enumerate(zip(p['chip'], (10, 135, 260))):
        c = chip(style, col, 118)
        im.alpha_composite(c, (x, H - 118 - (6 if i == 1 else 0)))
    return im

def award(style, kind, S=128):
    p = STYLES[style]; k = 4; n = S * k
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    ink = p['ink'] + (255,)
    rank = {'first': 1, 'second': 2, 'third': 3}[kind.split('_')[1]]
    medal = {1: p['metal'], 2: (205, 210, 220), 3: (205, 140, 90)}[rank]
    if 'trophy' in kind:
        d.polygon([(n*0.30, n*0.12), (n*0.70, n*0.12), (n*0.66, n*0.52), (n*0.50, n*0.64), (n*0.34, n*0.52)], fill=medal + (255,), outline=ink)
        d.line([(n*0.30, n*0.12), (n*0.70, n*0.12), (n*0.66, n*0.52), (n*0.50, n*0.64), (n*0.34, n*0.52), (n*0.30, n*0.12)], fill=ink, width=4*k, joint='curve')
        for sx in (-1, 1):
            x0 = n*0.5 + sx*n*0.20
            d.arc([x0 - n*0.14, n*0.16, x0 + n*0.14, n*0.44], 0, 360, fill=ink, width=4*k)
        d.rectangle([n*0.45, n*0.62, n*0.55, n*0.76], fill=medal + (255,), outline=ink, width=3*k)
        d.rounded_rectangle([n*0.30, n*0.76, n*0.70, n*0.90], radius=n*0.03, fill=p['chip'][0] + (255,), outline=ink, width=4*k)
        star(d, n*0.5, n*0.34, n*0.11, ink)
    else:
        rib = p['chip'][0] + (255,)
        d.polygon([(n*0.32, n*0.50), (n*0.26, n*0.94), (n*0.42, n*0.84), (n*0.48, n*0.56)], fill=rib, outline=ink)
        d.polygon([(n*0.68, n*0.50), (n*0.74, n*0.94), (n*0.58, n*0.84), (n*0.52, n*0.56)], fill=rib, outline=ink)
        d.ellipse([n*0.18, n*0.06, n*0.82, n*0.70], fill=medal + (255,), outline=ink, width=5*k)
        d.ellipse([n*0.27, n*0.15, n*0.73, n*0.61], outline=ink, width=3*k)
        star(d, n*0.5, n*0.38, n*0.15, ink)
    return im.resize((S, S), Image.LANCZOS)

def star(d, cx, cy, r, fill):
    pts = []
    for i in range(10):
        a = math.radians(-90 + i * 36); rr = r if i % 2 == 0 else r * 0.45
        pts.append((cx + math.cos(a) * rr, cy + math.sin(a) * rr))
    d.polygon(pts, fill=fill)

def player_back(style, src):
    """Cartoon version of the hero's back-view figure: same silhouette (alpha kept), posterised colours, ink outlines."""
    p = STYLES[style]
    im = src.convert('RGBA')
    a = im.getchannel('A')
    rgb = im.convert('RGB').filter(ImageFilter.MedianFilter(5))
    q = rgb.quantize(colors=7 if style != 'toon-ink' else 4, method=Image.Quantize.MEDIANCUT).convert('RGB')
    if style == 'bubble-bounce':
        q = Image.blend(q, Image.new('RGB', q.size, (255, 200, 230)), 0.12)
    g = ImageOps.grayscale(rgb).filter(ImageFilter.GaussianBlur(1))
    edges = g.filter(ImageFilter.FIND_EDGES).point(lambda v: 255 if v > 28 else 0)
    sil = a.point(lambda v: 255 if v > 40 else 0)
    inner = sil.filter(ImageFilter.MinFilter(7))
    outline = Image.fromarray(__import__('numpy').maximum(
        __import__('numpy').array(sil) - __import__('numpy').array(inner),
        __import__('numpy').minimum(__import__('numpy').array(edges), __import__('numpy').array(inner))).astype('uint8'))
    q.paste(Image.new('RGB', q.size, p['ink']), mask=outline)
    q.putalpha(a)
    return q

def main(root):
    src_back = Image.open(os.path.join(root, 'sticker-comic', 'player_back.webp'))
    # keep the original source if a previous run already replaced it
    orig = os.path.join(root, '..', '..', '..', 'tools', 'art-src-player_back.webp')
    if os.path.exists(orig): src_back = Image.open(orig)
    else: src_back.save(orig, 'WEBP', lossless=True)
    for style in STYLES:
        out = os.path.join(root, style)
        table_scene(style, 1600, 1118, False).save(os.path.join(out, 'bg_felt_neon.webp'), 'WEBP', quality=88)
        table_scene(style, 1600, 1118, True).save(os.path.join(out, 'bg_felt_galaxy.webp'), 'WEBP', quality=88)
        felt_only(style, 1024, 576).save(os.path.join(out, 'felt_galaxy.webp'), 'WEBP', quality=88)
        for name, col in zip(['chip_pink', 'chip_black', 'chip_blue'], STYLES[style]['chip']):
            chip(style, col).save(os.path.join(out, name + '.webp'), 'WEBP', lossless=True)
        chips_stack(style).save(os.path.join(out, 'chips_stack.webp'), 'WEBP', lossless=True)
        for kind in ['award_first_small', 'award_first_trophy', 'award_second_badge', 'award_second_small', 'award_third_badge', 'award_third_small']:
            award(style, kind).save(os.path.join(out, kind + '.webp'), 'WEBP', lossless=True)
        player_back(style, src_back).save(os.path.join(out, 'player_back.webp'), 'WEBP', quality=90)
        print('wrote', style)

if __name__ == '__main__':
    main(sys.argv[1])
