# NowCaption Web

Live captions in your web browser: **[web.nowcaption.co.uk](https://web.nowcaption.co.uk)**

The browser version of [NowCaption](https://github.com/Techlm77/NowCaption). It captions the people in
the room through a microphone, or the sound of a call, video or browser tab. The words appear in
large, easy-to-read text: on the laptop, full screen on a projector, or in a small window that stays
above a presentation.

- **Private:** speech is recognised on your own computer, by NowCaption's speech models running in the
  browser (WebAssembly). No audio is sent anywhere, and nothing runs on a server.
- **No install:** it works in any up-to-date browser.
- **Works offline:** each language's speech model (about 120 to 130 MB) downloads once and is kept by the browser.
- **20 languages:** English, Chinese (Mandarin), Croatian, Czech, Danish, Dutch, Finnish, French, German, Greek,
  Hungarian, Italian, Polish, Portuguese, Romanian, Russian, Slovak, Spanish, Swedish and Ukrainian.

## What each browser can do

Chrome and Edge can also install NowCaption Web as an app with its own window, float the captions
above other windows and share a tab's or the computer's sound.

| Feature | Chrome / Edge | Firefox | Safari |
|---|---|---|---|
| Microphone captions | yes | yes | yes |
| Sound of a tab | yes | no | no |
| Sound of the whole computer | Windows | no | no |
| Captions floating above other windows | yes | a separate window | a separate window |
| Captions on a second screen | yes | yes | yes |
| Install as an app | yes | no | macOS: Add to Dock |

## Privacy

What the site does with data, for IT and data-protection teams: [Privacy](https://web.nowcaption.co.uk/privacy.html).

## Speech models and licences

- The speech models are on Hugging Face: [Techlm77/nowcaption-models](https://huggingface.co/Techlm77/nowcaption-models).
- NowCaption Web's own code is MIT licensed ([LICENSE](LICENSE)).
- The engine, models and font each keep their own licence: see
  [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
