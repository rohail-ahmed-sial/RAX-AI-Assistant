# RAX AI

A free voice assistant for Windows 10 and 11. Say **"Hey Rax"** and ask, in English, Urdu, Hindi or Roman Urdu.

![RAX AI](docs/screenshot.png)

## What it does

| Say | What happens |
|---|---|
| "Message Ahmed that I will be late" | Reads it back, waits for your yes, sends it on WhatsApp |
| "Open my chats" / "What's new on WhatsApp?" | Opens WhatsApp, or tells you who wrote |
| "Open Chrome", "Volume 30", "Lock my laptop" | Done instantly, no AI key needed |
| "What's wrong on my screen?" | Reads the screen and explains the problem |
| "Find my physics notes and summarise them" | Finds the file and reads it (PDF, Word, PowerPoint, text, code) |
| "Make a 6-slide presentation on solar energy" | Creates the PowerPoint and opens it. Also Word and PDF |
| "Remind me at 6 pm to call home" | Reminds you out loud |
| "Remember that my exam is on Monday" | Keeps it for later |
| "Is my laptop safe?" | Checks antivirus, firewall and startup apps |

Eight specialists take bigger jobs: Builder (code), Scholar (research), Sentry (safety), Reader (files), Pilot (trips), Trader (prices), Mentor (career) and Runner (messages).

## Install

1. Download `RAX-AI-Setup.exe` from **Releases** and run it.
2. Windows may show "Windows protected your PC", because the app is not signed with a paid certificate. Choose **More info**, then **Run anyway**.
3. Paste a free key from [Google AI Studio](https://aistudio.google.com/apikey) or [Groq](https://console.groq.com/keys).
4. For WhatsApp, press **WhatsApp** at the top and scan the code with your phone once.

It also works with OpenAI, Claude, OpenRouter, Ollama (fully offline) or any OpenAI-compatible service.

## Your privacy

- "Hey Rax" is heard on your laptop. Nothing is sent until you say it.
- After that, your command goes to the AI service you chose, with only what it needs, such as a screenshot when you ask it to look. Free plans may use this data to improve their models.
- Keys are encrypted by Windows. There is no RAX server and no account.
- RAX asks before it sends a message, closes an app, types for you, shuts down or runs a command.

## Good to know

- WhatsApp has no official way for a personal account to be automated. RAX uses WhatsApp Web in its own window, sends one message at a time and waits for your approval. Do not use it for bulk messages: WhatsApp can ban accounts for that. If WhatsApp changes its page, the names to update are at the top of `src/main/whatsapp.js`.
- Without a Tavily key, web search covers news headlines and Wikipedia.

## Work on the code

You need [Node.js 22](https://nodejs.org).

```
npm install
npm start          run it
npm test           run the tests
npm run build      make dist/RAX-AI-Setup.exe
```

| Folder | What is inside |
|---|---|
| `src/main` | Listening, thinking, WhatsApp and Windows control |
| `src/main/tools` | Everything RAX can do. Add an object here to add an ability |
| `src/renderer` | The window you see |
| `assets/models` | Wake word model |

GitHub can build the installer for you: push a tag such as `v1.0.0` and it appears under Releases.

## License

MIT. Third-party parts are listed in [NOTICE.md](NOTICE.md).
