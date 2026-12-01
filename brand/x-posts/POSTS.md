# Hollow on X: before and after launch

Every number in these images and videos was read from getstatic.xyz when it was rendered: 17 chat models, 3 image, 2 video,
1 music, and 30 free chats plus 5 images or clips a day. Re-render before you post if the line-up has changed
(commands at the bottom). Every caption fits in one post (under 280 characters).

| File | Size | Used in |
|---|---|---|
| `images/01-what-leaves.png` | 1920×1080 | B1 |
| `images/02-four-steps.png` | 1920×1080 | B4 |
| `images/03-models.png` | 1920×1080 | B3 |
| `images/04-cant-do.png` | 1920×1080 | B5 |
| `images/05-free-beta.png` | 1920×1080 | A3 |
| `images/06-launch.png` | 1920×1080 | A2 |
| `images/07-dev-burn.png` | 1920×1080 | A5 |
| `images/08-one-key.png` | 1920×1080 | A6 |
| `images/09-coming-sealed.png` | 1920×1080 | A7 |
| `images/10-coming-api.png` | 1920×1080 | A8 |
| `videos/v1-what-leaves.mp4` | 1080p, 20 s | B2 |
| `videos/v2-chat.mp4` | 1080p, 15 s | B6 |
| `videos/v3-launch-ca.mp4` | 1080p, 15 s | A1 (the CA post) |
| `videos/v4-sealed.mp4` | 1080p, 20 s | A9 |

The three videos are motion graphics made with Remotion (`remotion/`), not screen recordings. The model names,
counts, trial limits and the host request come from getstatic.xyz (`remotion/src/data.json`); the chat answer in
`v2-chat` is a real reply Nemotron 3.5 Bolt gave on the free trial. The IP, key and wallet shown being dropped in
`v1-what-leaves` are sample values.

---

## Before launch

### B1 · The problem (image `01-what-leaves.png`)
```
Every AI call you make carries your IP, your key and your account to whoever runs the model.

Hollow sits in between. The host gets the question. Nothing about you.

Coming soon.
```

### B2 · Show, don't tell (video `v1-what-leaves.mp4`)
```
Paste a prompt, see exactly what leaves the gateway.

Sent: the prompt and the model.
Dropped: your IP, your API key, your wallet, the user field, your headers.

The host sees one shared key for everyone.
```

### B3 · The models (image `03-models.png`)
```
17 chat models from Anthropic, NVIDIA, Google, Poolside and MiniMax. Plus image, video and music.

One gateway, one balance, the same privacy on every call.
```

### B4 · How it works (image `02-four-steps.png`)
```
Ask. Strip. Seal. Prove.

Ask and Strip are live. Seal (prompts encrypted to an enclave) is built and waits for a hardware host. Prove (receipts anchored on-chain) goes live with the Base contracts.

We'd rather show the status than oversell it.
```

### B5 · Honesty post (image `04-cant-do.png`)
```
What Hollow can't do:

It can't hide what you type. If the prompt names you, the host reads it.
It can't stop a host logging prompt text.
On the anonymized tier you still trust us: we read the prompt in memory to pass it on.

Read this before you trust anyone.
```

### B6 · It already works (video `v2-chat.mp4`)
```
No wallet. No account. No card.

Pick a model, ask, get an answer. Your browser solves a short puzzle once, then you get free prompts every day.

Hollow, soon.
```

### Thread version (optional, before launch)
Post B1 first, then reply to it with B2 → B4 → B5 → B6 in that order.

---

## After launch

### A1 · The CA post (video `v3-launch-ca.mp4`)
Put the real address in the caption **and** re-render the video with it (below), so both show the same CA.
```
Hollow is live.

Your question goes through. Your name doesn't.

CA: <PASTE THE CA HERE>

getstatic.xyz
```
Before you post, check the address twice against the contract on the explorer. The CA in the video comes from the
render command, not from the site.

### A2 · Pinned post (image `06-launch.png`)
```
Hollow is live at getstatic.xyz

17 chat models, plus image, video and music, with your IP, key and wallet stripped from every call. Free on a daily trial during the beta.

CA: <PASTE THE CA HERE>
```

### A3 · Try it (image `05-free-beta.png`)
```
Free during the beta: 30 chats and 5 images or clips a day, on every model.

No account, no wallet. Open getstatic.xyz and ask.
```

### A4 · Follow-ups (reuse the before-launch media)
- `v1-what-leaves.mp4`: "This is what leaves the gateway when you ask Hollow something. Try the preview yourself at the bottom of getstatic.xyz."
- `04-cant-do.png`: repost B5 as-is. It works better after launch than before.

### A5 · Dev burn (image `07-dev-burn.png`)
Numbers read from Robinhood Chain (4663) by `source/burns.py`: 4 transfers from the dev wallet to 0x…dEaD on 2026-11-30.
```
Dev burned 8,184,575 $HOLLOW. That's 0.82% of the supply, in 4 transactions, sent to the dead address.

Dev wallet balance now: 0.

Don't trust us, check it on Robinhood Chain:
CA 0x09a8af3c00dc4fe4f944611daa5fc45c7e5e5f67
```

### A6 · One key (image `08-one-key.png`)
```
The model host can't tell one Hollow user from another.

Your IP, key, wallet and user field stop at the gateway. Every call goes out on the same pooled key.

Try it free: getstatic.xyz
```

### A7 · Coming: Sealed mode (image `09-coming-sealed.png`)
```
Coming to Hollow: Sealed mode.

Your browser encrypts the prompt to a hardware enclave before it leaves your device. The gateway only holds ciphertext. Not even we can read it.

It's built. It goes live once the enclave hardware is up.
```

### A8 · Coming: Hollow API (image `10-coming-api.png`)
```
Coming to Hollow: the API.

Change one line, base_url, and keep your OpenAI or Anthropic code. Every call loses your IP, key and identity on the way out.

Built and tested. Keys open together with deposits.
```

### A9 · Sealed mode, the video (video `v4-sealed.mp4`)
Confidential AI is the topic. The video says "coming" and "built"; keep the caption the same until Sealed is live.
```
Private AI has a catch: someone still reads your prompt.

Sealed mode fixes that. Your browser encrypts the prompt to a hardware enclave, so the gateway only carries ciphertext. Not even we can read it.

Coming to Hollow. 🔒
```

---

## Re-rendering

**Videos (Remotion).** From `veil/brand/x-posts/remotion`:
```powershell
$env:PW_FROM = "$HOME\.claude\skills\web-clone\package.json"; node fetch-data.mjs
```
That refreshes `src/data.json` and the site screenshot from getstatic.xyz.
```powershell
node render.mjs v3-launch-ca --ca 0xYOUR_CA_HERE
```
That renders the CA video with the real address. `node render.mjs` with no arguments renders all four.
`npx remotion studio src/index.ts` opens Remotion Studio, where you can scrub and tweak the videos.

**Images.** From `veil/brand/x-posts/source`:
```powershell
$env:PW_FROM = "$HOME\.claude\skills\web-clone\package.json"; node render.mjs --ca 0xYOUR_CA_HERE --only 06-launch
```
Without `--only` it re-renders all ten images from the live site. Refresh the burn numbers first with
`python burns.py burns.json` (reads the public Robinhood Chain RPC).
