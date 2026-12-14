# Copies ONLY the manifest-listed final art from design/art/ into client/public/art/final/ as
# WebP (resized for the web). Never touches _raw/, _src/, __pycache__ or any other file.
# Run after Yuri drops new art: python3 tools/sync-art.py && npm run art
import os, sys
from PIL import Image
SRC = os.environ.get('ART_DIR', os.path.join(os.path.dirname(__file__), '../../design/art'))
OUT = os.path.join(os.path.dirname(__file__), '../client/public/art/final')
# manifest key (item id or art key) -> (Yuri file, max size px)
MAP = {
  'char_maya': ('avatar-maya.png', 512), 'char_kenji': ('avatar-kenji.png', 512), 'char_arthur': ('avatar-arthur.png', 512),
  'char_priya': ('avatar-priya.png', 512), 'char_diego': ('avatar-diego.png', 512), 'char_elena': ('avatar-elena.png', 512),
  'char_marcus': ('avatar-marcus.png', 512), 'char_hana': ('avatar-hana.png', 512),
  'cardback_neon': ('card-back-purple-damask.png', 358), 'cardback_star': ('card-back-neon-star.png', 358), 'cardback_gold': ('card-back-gold-lines.png', 358),
  'card_As': ('card-ace-of-spades.png', 358),
  'chip_pink': ('chip-magenta-star.png', 128), 'chip_blue': ('chip-blue-moon.png', 128), 'chip_black': ('chip-black-diamond.png', 128),
  'frame_neon': ('frame-neon-ring.png', 256), 'frame_crown': ('frame-gold-crown.png', 256),
  'badge-support-thanks': ('badge-support-thanks.png', 256),
  'bg_felt_neon': ('bg-neon-lounge-table.png', 1600), 'bg_felt_galaxy': ('bg-galaxy-table.png', 1600),
}
os.makedirs(OUT, exist_ok=True)
for key, (fn, size) in MAP.items():
  p = os.path.join(SRC, fn)
  if not os.path.isfile(p):
    print('missing (placeholder stays):', fn); continue
  im = Image.open(p)
  im = im.convert('RGBA') if im.mode in ('RGBA', 'LA', 'P') else im.convert('RGB')
  im.thumbnail((size, size), Image.LANCZOS)
  im.save(os.path.join(OUT, key + '.webp'), 'WEBP', quality=85 if key.startswith('bg_') else 90)
  print('final', key, '<-', fn, im.size)
