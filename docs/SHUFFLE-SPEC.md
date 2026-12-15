# Checkable shuffle: exact spec (betty-v1)

This is Betty's locked spec (Dec 8 2026). The server (`server/fair.ts` and `shared/fairness.ts`) and the browser Verify button (`shared/fairness.ts` via WebCrypto) both follow it byte for byte.

## Per hand
1. **Server seed.** 32 fresh bytes from `crypto.randomBytes(32)`. A new one is made for every hand and never reused.
2. **Commit.** `commit = lowercase hex(SHA-256(serverSeed))`. It is posted to the table (field `nextCommit`) **before** any client seeds are accepted for that hand.
3. **Client seeds.** Each seated device sends 16 random bytes (`crypto.getRandomValues`), hex on the wire, tagged with the commit it saw. The server only accepts a seed whose commit matches the current `nextCommit`. Seeds are locked when the hand starts. Seated players who sent nothing are simply left out of the list.
4. **Message bytes.**
   ```
   message = UTF-8( tableId + "|" + handNumber + "|" )
             || for each client seed, in ascending seat index order:
                  uint32_be(byteLength(seed)) || seed bytes
   ```
   - `tableId` is the 16-character table id (A-Z, 2-9).
   - `handNumber` is decimal ASCII with no padding or sign (hand 1 = `"1"`).
   - Seat index is 0-based. Seat numbers themselves are **not** in the message; only the order is.
   - Seed bytes are the raw 16 bytes, not the hex text.
   - With no client seeds, the message is just `"<tableId>|<handNumber>|"`.
5. **Byte stream.** `block_k = HMAC-SHA256(key = serverSeed (32 raw bytes), data = message || uint32_be(k))` for k = 0, 1, 2, … Each 32-byte block gives 8 words. Each word is 4 bytes read as an unsigned 32-bit big-endian integer, taken in order.
6. **Fisher-Yates.** Start from `deck = [0, 1, …, 51]`. For `i` from 51 down to 1:
   - `n = i + 1`, `limit = floor(2^32 / n) * n`
   - take the next word `v`; while `v >= limit`, take another (rejection sampling, so there is no modulo bias)
   - `j = v mod n`; swap `deck[i]` and `deck[j]`
7. **Card ids.** `card = rank * 4 + suit`. Rank 0 = 2 … 12 = A. Suit 0 = c, 1 = d, 2 = h, 3 = s. Names are written like `As`, `Td`.
8. **Dealing from the deck** (top = index 0). Let n be the number of players dealt in, in order starting left of the button (`dealOrder`):
   - The first card goes to each player in dealOrder, then the second card the same way. So player k gets `deck[k]` and `deck[n + k]`.
   - Then: burn `deck[2n]`, flop `deck[2n+1..2n+3]`, burn `deck[2n+4]`, turn `deck[2n+5]`, burn `deck[2n+6]`, river `deck[2n+7]`.
9. **Reveal.** After the hand the server publishes `serverSeed`, the client seeds and `dealOrder` (view field `lastFair`; also in the downloadable hand history). Verify (in the browser) checks:
   - `SHA-256(serverSeed) == commit`
   - rebuilding the deck gives the hole cards the viewer saw (their own plus any shown) and the board.

## Test vectors
`tests/vectors/shuffle.json` holds the vectors. Each one has `serverSeed`, `tableId`, `handNumber`, `clientSeeds[{seat, seed}]` and the expected values: `expectedCommit`, `expectedMessageHex`, `expectedBlock0Hex` and `expectedDeck` (card names). The `expected*` fields other than `expectedDeck` are optional.
- Dan's three vectors come from an independent Python reference (`tools/make-shuffle-vectors.py`, stdlib only).
- `tests/unit/shuffle-vectors.test.ts` runs every vector in the file against both the Node and the WebCrypto paths. To add Betty's vectors, append them to `vectors`.

## Known trade-off
Since Dec 14, 2026 (red-team Medium 1) the seed is never revealed. Each deck position has its own commitment, and after the hand only the cards that were shown are opened. Per-card commitments prove the cards shown match the ones committed before the hand, but no longer prove the shuffle itself was fair. Cards that were not shown stay hidden. The Verify panel says so. (Before this change the seed was revealed after each hand, and anyone could rebuild the whole deck, including folded players' cards.)
