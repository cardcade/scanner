# Camera scanner

Open a batch and tap **Scan with camera**. Lay a card inside the outline: it is recognised, beeps, and is added by itself.
Put the next card on top of it and carry on. The list is saved as you go.

- **Same card twice in a row:** lift it away for about a second, or tap the card in the list and press **+1**.
- **"Check the set":** about half of all Magic printings share their picture with another set. The newest version sold in
  the chosen finish is used; tap the card to switch. Entering set codes under **Only these sets** avoids most of these.
- **Finish and condition** cannot be seen reliably by a camera. Choose them before scanning that pile.
- Card backs, and cards whose picture Scryfall does not have yet, are not recognised. Use the search instead.

## The phone needs a secure address

This works once the app is online (`docs/deploy.md`). Phone browsers only allow the camera on `https://` addresses (or `localhost` on the same device). Opening
`http://192.168...` from a phone will not work.

## Preparing the pictures

Press **Prepare scanner** on the Updates page (or run `bun run scan:index mtg`). It downloads about 73,400 small pictures (about 650 MB) and stores a 64-byte fingerprint of each;
the pictures are not kept. Newest cards go first and you can stop and restart it. Online the
downloads run on Vercel, so your own connection does not matter. After a new set only the new pictures are fetched.

## How it works

`src/scan/detect.ts` finds the card's edges near the outline, `hash.ts` turns the picture into 512 bits, `match.ts` finds
the closest known picture on the phone, and `tracker.ts` decides when that counts as a new card. If `thresholds.ts` or
`hash.ts` changes, clear `look.hash` and build the index again.

Measured on simulated photos (tilt, blur, glare, dim light): 98-100% right, 94-97% of frames good enough to add, and no
wrong card added. This still has to be repeated with real cards, sleeves and foils.
