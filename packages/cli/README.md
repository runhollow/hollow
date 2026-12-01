# hollow-ai

Ask any model from your terminal through Hollow, a private AI gateway. The model gets your prompt; your IP, key and wallet stop at the gateway. No dependencies, Node 18 or later.

```sh
npm i -g https://runhollow.xyz/hollow-ai.tgz   # or: npm i -g hollow-ai, once it is on npm
hollow config url https://your-hollow   # only for another Hollow (default https://runhollow.xyz)
hollow "explain a Merkle root in two lines"
```

| Command | Does |
|---|---|
| `hollow` | interactive chat (`/models`, `/model <id>`, `/new`, `/exit`) |
| `hollow "question"` | one answer, streamed; also reads piped stdin: `cat notes.md \| hollow "summarize"` |
| `hollow models` | the chat models and whether they're free |
| `hollow login [key]` | use an API key for paid models; with no key it opens runhollow.xyz/app/keys and asks you to paste one |
| `hollow logout` | forget the key and the trial |
| `-m, --model <id>`, `--url <url>` | per run |

Environment: `HOLLOW_URL`, `HOLLOW_API_KEY`, `HOLLOW_MODEL`, `HOLLOW_CONFIG_DIR`.

Without a key it starts the free daily trial the way the website does: it solves a small proof-of-work puzzle once and keeps the trial token in its config file (`~/.config/hollow/config.json`, or `%APPDATA%\hollow` on Windows), readable only by you.
