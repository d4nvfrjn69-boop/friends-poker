# Turns the generated source renders into local placeholder sprites (WebP, alpha where keyed).
# Source renders: Grok Bot image tool, Dec 8 2026 (see THIRD-PARTY.md). Re-run is idempotent.
import sys, os
from PIL import Image
A = '/cursor/stores/user/grok-bot/agents/7c138311-608d-48e6-a691-3b291c8d6067/assets/'
OUT = 'client/public/art/placeholder/'
SRC = {
  'maya': '8e6f750fec357d74c48359f56ebfb52feaa238ff688ac8a19a669e11c15e84cc.jpg',
  'kenji': 'dde9d1ad36835e6442272304448c871bacc0e15e3b3e3fb7da6d122875b4798e.jpg',
  'sofia': '40ba9f68f53e5aa2943ef53602e19f83892d877fa3a9ed54b69002ad2004ed95.jpg',
  'omar': '214528a0e78c42665b701b6183a44d7d3aa0ad952b589b3edcca09afcbdc9aff.jpg',
  'ruby': '371d496b09f1dddb89c67db82c6d3b655748e748891627bf00112edcbb9f153b.jpg',
  'marcus': 'a3191d5caefe12f32a68aa53113313a9baab9425d5efc844a669115f0da9e94e.jpg',
  'walter': '66204301fb7c8376a269e7629aa258792b22a5aba1f6fe55339493c30b038e8d.jpg',
  'jade': '610e7147e51dc6a1514dd32b139ce4e3d9da30855bb001f98ae042ee213f31c0.jpg',
  'diego': '7417a211f0f3632b5103dbe99812e30fb3cc26292e255a1fd315bcda45a25e6f.jpg',
}
def key(im):
  im = im.convert('RGBA')
  px = im.load()
  w, h = im.size
  for y in range(h):
    for x in range(w):
      r, g, b, a = px[x, y]
      if g > 150 and g > r * 1.5 and g > b * 1.5:
        px[x, y] = (0, 0, 0, 0)
      elif g > 110 and g > r * 1.2 and g > b * 1.2:  # soft edge + despill
        px[x, y] = (r, int((r + b) / 2), b, 110)
  return im
def save(im, name, size):
  im.thumbnail((size, size), Image.LANCZOS)
  im.save(OUT + name + '.webp', 'WEBP', quality=86)
  print('wrote', name, im.size)
for k, f in SRC.items():
  save(Image.open(A + f).convert('RGB'), 'char_' + k, 512)
back = key(Image.open(A + 'ce457d2ac571e17952b4e5a5d1fd6c0499b448a78c40a4cab3651c9620b0fc44.jpg'))
save(back.crop(back.getbbox()), 'player_back', 512)
chips = key(Image.open(A + '6915e4d2e0fc3b53b1d2db0bbb2e0bb18d3a6bd71d7cd1fbd51e110144cf6ec7.jpg'))
save(chips.crop(chips.getbbox()), 'chips_stack', 384)
w, h = chips.size
for i, n in enumerate(['pink', 'black', 'blue']):
  part = chips.crop((int(w * i / 3), 0, int(w * (i + 1) / 3), h)); save(part.crop(part.getbbox()), 'chip_' + n, 256)
rings = key(Image.open(A + 'd9583a692f4c6dc269c17afd3398fec5d50409bb31e7905e88f1a386e9355927.jpg'))
w, h = rings.size
for i, n in enumerate(['simple', 'neon', 'star', 'crown']):
  part = rings.crop((int(w * i / 4), 0, int(w * (i + 1) / 4), h)); save(part.crop(part.getbbox()), 'frame_' + n, 256)
cb = key(Image.open(A + 'b82d2996c39097a1c2bdeea6f9788ec681a908675b9e3d9246acb02a0940ac0d.jpg'))
w, h = cb.size
for i, n in enumerate(['neon', 'star', 'gold']):
  part = cb.crop((int(w * i / 3), 0, int(w * (i + 1) / 3), h)); save(part.crop(part.getbbox()), 'cardback_' + n, 256)
save(Image.open(A + 'c518633ebce4d40179f644a6941c0ffccd390630b5bac5decb291b240b9b2264.jpg').convert('RGB'), 'felt_galaxy', 1024)
em = key(Image.open(A + '571639f5a47b0171724425eabe963b337880c3c7782d401e087cc0b33419e11a.jpg'))
w, h = em.size
for i, n in enumerate(['laugh', 'fire']):
  part = em.crop((int(w * i / 2), 0, int(w * (i + 1) / 2), h)); save(part.crop(part.getbbox()), 'emote_' + n, 256)
# Placeholder thank-you badge (drawn here) until Yuri's badge-support-thanks.png lands in design/art/.
from PIL import ImageDraw
b = Image.new('RGBA', (256, 256), (0, 0, 0, 0))
d = ImageDraw.Draw(b)
d.ellipse((8, 8, 248, 248), fill=(58, 20, 100, 255), outline=(255, 63, 174, 255), width=10)
d.ellipse((24, 24, 232, 232), outline=(58, 209, 255, 255), width=4)
d.ellipse((70, 80, 134, 144), fill=(255, 63, 174, 255)); d.ellipse((122, 80, 186, 144), fill=(255, 63, 174, 255))
d.polygon([(74, 126), (182, 126), (128, 192)], fill=(255, 63, 174, 255))
b.save(OUT + 'badge-support-thanks.webp', 'WEBP', quality=90)
print('wrote badge-support-thanks')
