# Hollow: 30 posts for X

15 before launch (B01–B15) and 15 after launch (A01–A15). Each post is 1920x1080: a PNG in `images/` or an MP4 in `videos/` (h264, 30 fps, no sound).
The numbers come from runhollow.xyz on the day these were rendered (`remotion/fetch-hollow.mjs`): 23 models from 10 labs, a trial of 30 chats and 5 media a day. Re-run the fetch and re-render if they change before you post.
Every caption is under 280 characters.

## Before launch

**B01** · image · `images/B01.png`
Every AI call you make carries more than your prompt: your IP, your key, often your wallet or account. Hollow is a gateway that sends the model the prompt and keeps the rest. Coming soon.

**B02** · video · `videos/B02.mp4`
What actually leaves your device when you ask an AI something? With Hollow, the request is read at the gateway first. Anything that points back to you is removed. The model gets the prompt.

**B03** · image · `images/B03.png`
Prompt first. Name never. That's the whole idea behind Hollow. Coming soon to runhollow.xyz.

**B04** · video · `videos/B04.mp4`
Four steps between you and the model:
01 Prompt: you ask, in the chat or over the API
02 Strip: IP, key, wallet and the user field stop at the gateway
03 Route: one pooled key carries the call
04 Receipt: model, tokens and cost, written down

**B05** · image · `images/B05.png`
23 models from 10 labs, behind one door. Chat, images, video and music, all through the same gateway.

**B06** · video · `videos/B06.mp4`
No account to start. Your browser solves a small proof-of-work puzzle once, and that opens the free trial: 30 chats and 5 images or clips a day. No email, no wallet.

**B07** · image · `images/B07.png`
Your SDK already works. Hollow's /v1 speaks both the OpenAI and the Anthropic request formats. Keep your code, change the base URL, use a Hollow key.

**B08** · video · `videos/B08.mp4`
Your chat, your script, your agent and another user all leave through the same gateway on one pooled key. The host sees Hollow, not you.

**B09** · image · `images/B09.png`
Every call gets a receipt: the model, the tokens in and out, and what it cost. Written when the call ends, so the charge can be checked later.

**B10** · video · `videos/B10.mp4`
Sealed tier, in preview: your prompt is encrypted in your browser for a hardware enclave, so the gateway only ever holds ciphertext. At launch only a test model answers on this tier.

**B11** · image · `images/B11.png`
What Hollow can't do, said plainly:
– hide what you type (if the prompt names you, the host reads it)
– stop a host's logs on the anonymized tier
– make an answer right (a receipt proves the charge, not the reply)

**B12** · video · `videos/B12.mp4`
Your chat history stays in your browser, not on our server. The gateway keeps the receipt of each call, and nothing you said.

**B13** · image · `images/B13.png`
Ask any model. Stay nameless. Soon at runhollow.xyz.

**B14** · video · `videos/B14.mp4`
The model reads your prompt. It never learns who sent it. Hollow, coming soon.

**B15** · image · `images/B15.png`
Behind the build, plain parts on purpose: a Next.js web app, a Fastify gateway speaking OpenAI and Anthropic formats, Postgres for balances and receipts, and a zero-dependency Node CLI.

## After launch

**A01** · video · `videos/A01.mp4`
Hollow is live. Ask any model, stay nameless. runhollow.xyz

**A02** · image · `images/A02.png`
Open runhollow.xyz and ask. No sign-up, no email, no wallet. The free daily trial starts in your browser.

**A03** · video · `videos/A03.mp4`
Type your question on the homepage, press Enter, and you land in the chat with it already asked. runhollow.xyz

**A04** · image · `images/A04.png`
23 models available right now: 17 chat, 3 image, 2 video and 1 music, from 10 labs. Live list at runhollow.xyz/models

**A05** · video · `videos/A05.mp4`
Hollow on your dock or home screen. One click on runhollow.xyz/docs installs it on Windows, macOS or Android, with its own icon and window, straight into the chat.

**A06** · image · `images/A06.png`
Hollow in your shell, three lines:
npm i -g https://runhollow.xyz/hollow-ai.tgz
hollow login
hollow "your question"
Zero dependencies, Node 18+. Works on the free trial too.

**A07** · video · `videos/A07.mp4`
hollow login opens the key page for you. Paste the key and ask from your terminal. This is a real answer from gemini-3.5-flash through Hollow.

**A08** · image · `images/A08.png`
5 things that never reach the model host: your IP address, your API key or session, your wallet address, the user field, and your request headers. The /v1/outgoing preview shows exactly what the host gets.

**A09** · video · `videos/A09.mp4`
The labs behind Hollow's models today: Anthropic, Google, NVIDIA and more. 10 in all, one gateway.

**A10** · image · `images/A10.png`
Free, every day: 30 chats and 5 images or clips. Resets at midnight UTC. No account needed.

**A11** · video · `videos/A11.mp4`
The call ends, the receipt prints. Every response carries its call id and cost in the headers, and a receipt closes every stream.

**A12** · image · `images/A12.png`
One key, one API. Make a key at runhollow.xyz/app/keys and send the same request shape as the SDKs you already use.

**A13** · video · `videos/A13.mp4`
How it fits together:
Chat: every model in one place, history in your browser
API: OpenAI and Anthropic formats
Sealed: in preview, encrypted for an enclave
Receipts: model, tokens and cost for every call

**A14** · image · `images/A14.png`
Live today: chat, images, clips and music, a free daily trial, the API, apps for Windows/macOS/Android, and the hollow CLI.
Next: the sealed tier beyond the test model, epochs that roll receipts into a checkable root, and deposits on Base.

**A15** · video · `videos/A15.mp4`
Prompt first. Name never. Ask any model, stay nameless at runhollow.xyz
