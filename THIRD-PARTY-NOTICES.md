# Licences

NowCaption Web's own code is MIT licensed ([LICENSE](LICENSE)). The site also uses the models,
libraries and font below, each under its own licence; the full texts are in [licenses/](licenses/).

- [Speech models](#speech-models)
- [The speech engine](#the-speech-engine)
- [Font](#font)
- [Profanity filter lists](#profanity-filter-lists)

## Speech models

The browser downloads these once from [huggingface.co/Techlm77/nowcaption-models](https://huggingface.co/Techlm77/nowcaption-models),
where each model's folder says how it was made and what it was trained on.

| Model | By | Licence |
|---|---|---|
| English speech recognition, NowCaption v4 | NowCaption, fine-tuned from NVIDIA's [FastConformer streaming model](https://huggingface.co/nvidia/stt_en_fastconformer_hybrid_large_streaming_multi) (NeMo team) | CC-BY-4.0 |
| English punctuation and capital letters | [Edge-Punct-Casing](https://github.com/frankyoujian/Edge-Punct-Casing) by frankyoujian, packaged by k2-fsa | Apache-2.0 |
| The language packs (one per language) | NowCaption; their sources and licences are listed in each pack's README and in the desktop app's [MODEL-LICENSES.md](https://github.com/Techlm77/NowCaption/blob/main/MODEL-LICENSES.md) | CC-BY-4.0 |

## The speech engine

`engine/sherpa-onnx-wasm-nowcaption.wasm` is [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 2.0.1
compiled to WebAssembly (one thread, SIMD), with these libraries inside it:

| Library | By | Licence |
|---|---|---|
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | Xiaomi Corporation and the k2-fsa authors | Apache-2.0 ([text](licenses/sherpa-onnx.txt)) |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | Microsoft Corporation | MIT ([text](licenses/onnxruntime.txt)) |
| [kaldi-native-fbank](https://github.com/csukuangfj/kaldi-native-fbank) | Fangjun Kuang | Apache-2.0 ([text](licenses/kaldi-native-fbank.txt)) |
| [kaldi-decoder](https://github.com/k2-fsa/kaldi-decoder) | k2-fsa | Apache-2.0 ([text](licenses/kaldi-decoder.txt)) |
| [kaldifst](https://github.com/k2-fsa/kaldifst) | k2-fsa | Apache-2.0 ([text](licenses/kaldifst.txt)) |
| [OpenFst](https://www.openfst.org) | Google and the OpenFst authors | Apache-2.0 ([text](licenses/openfst.txt)) |
| [simple-sentencepiece](https://github.com/pkufool/simple-sentencepiece) | Wei Kang | Apache-2.0 ([text](licenses/simple-sentencepiece.txt)) |
| [Darts-clone](https://github.com/s-yata/darts-clone), in simple-sentencepiece | Susumu Yata | BSD-2-Clause ([text](licenses/darts-clone.txt)) |
| [Eigen](https://eigen.tuxfamily.org) | the Eigen authors | MPL-2.0 ([text](licenses/eigen-MPL2.txt)) |
| [JSON for Modern C++](https://github.com/nlohmann/json) | Niels Lohmann | MIT ([text](licenses/nlohmann-json.txt)) |
| [KISS FFT](https://github.com/mborgerding/kissfft) | Mark Borgerding | BSD-3-Clause ([text](licenses/kissfft.txt)) |
| [utf8proc](https://github.com/JuliaStrings/utf8proc) | the utf8proc authors | MIT ([text](licenses/utf8proc.txt)) |

- `engine/sherpa-onnx-asr.js` is sherpa-onnx's own JavaScript wrapper (Apache-2.0);
- `engine/sherpa-onnx-punct.js` is NowCaption's wrapper for its punctuation functions (MIT).

## Font

| Font | By | Licence |
|---|---|---|
| [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) (`fonts/`), served from this site | the Atkinson Hyperlegible Next Project Authors, for the Braille Institute of America | SIL Open Font License 1.1 ([text](licenses/atkinson-hyperlegible-next-OFL.txt)) |
| [Noto Sans Devanagari](https://github.com/notofonts/devanagari), cut down to Devanagari and renamed NowCaption Sans Devanagari (`fonts/nowcaption-devanagari.woff2`), served from this site | the Noto Project Authors | SIL Open Font License 1.1 ([text](licenses/noto-sans-devanagari-OFL.txt)) |

## Profanity filter lists

| Lists | By | Licence |
|---|---|---|
| The word lists in `profanity/` (one per language, unchanged): the [List of Dirty, Naughty, Obscene, and Otherwise Bad Words](https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words) (commit 5faf2ba) | Shutterstock and its contributors | CC BY 4.0 |

`profanity/left-out.txt`, everyday words the filter never hides, is NowCaption Web's own.
