# Independent reference implementation of docs/SHUFFLE-SPEC.md (Python stdlib only).
# Writes tests/vectors/shuffle.json. The TypeScript code must reproduce these exactly.
import hashlib, hmac, json, struct, sys

RANKS, SUITS = '23456789TJQKA', 'cdhs'
name = lambda c: RANKS[c >> 2] + SUITS[c & 3]

def message(table, hand, seeds):
    m = f"{table}|{hand}|".encode('utf-8')
    for s in sorted(seeds, key=lambda x: x['seat']):
        raw = bytes.fromhex(s['seed'])
        m += struct.pack('>I', len(raw)) + raw
    return m

def deck(server_seed_hex, msg):
    key = bytes.fromhex(server_seed_hex)
    def words():
        k = 0
        while True:
            b = hmac.new(key, msg + struct.pack('>I', k), hashlib.sha256).digest()
            for i in range(0, 32, 4):
                yield struct.unpack('>I', b[i:i+4])[0]
            k += 1
    w = words()
    d = list(range(52))
    for i in range(51, 0, -1):
        n = i + 1
        limit = (2**32 // n) * n
        v = next(w)
        while v >= limit:
            v = next(w)
        j = v % n
        d[i], d[j] = d[j], d[i]
    return d

cases = [
    dict(name='dan-1 no client seeds', serverSeed='00' * 32, tableId='ABCDEFGHJKLMNPQR', handNumber=1, clientSeeds=[]),
    dict(name='dan-2 two client seeds out of seat order', serverSeed=''.join(f'{i:02x}' for i in range(32)), tableId='TESTTABLE2345678', handNumber=42,
         clientSeeds=[dict(seat=5, seed='ff' * 16), dict(seat=0, seed='0123456789abcdef0123456789abcdef')]),
    dict(name='dan-3 nine seats, big hand number', serverSeed='a5' * 32, tableId='ZZZZZZZZZZZZZZZZ', handNumber=1000000,
         clientSeeds=[dict(seat=i, seed=f'{i:02x}' * 16) for i in range(9)]),
]
out = []
for c in cases:
    msg = message(c['tableId'], c['handNumber'], c['clientSeeds'])
    d = deck(c['serverSeed'], msg)
    out.append({**c,
        'expectedCommit': hashlib.sha256(bytes.fromhex(c['serverSeed'])).hexdigest(),
        'expectedMessageHex': msg.hex(),
        'expectedBlock0Hex': hmac.new(bytes.fromhex(c['serverSeed']), msg + struct.pack('>I', 0), hashlib.sha256).hexdigest(),
        'expectedDeck': [name(x) for x in d]})
json.dump({'spec': 'docs/SHUFFLE-SPEC.md', 'source': 'tools/make-shuffle-vectors.py (independent Python reference)', 'vectors': out}, open(sys.argv[1], 'w'), indent=2)
print('wrote', len(out), 'vectors')
