// Online punctuation (CNN-BiLSTM + BPE vocab) for the NowCaption Web wasm engine.
// Same style as sherpa-onnx-asr.js; wraps the sherpa-onnx 2.0.1 C API
// SherpaOnnxCreateOnlinePunctuation / ...AddPunct / ...FreeText / ...Destroy.
//
// Load it after sherpa-onnx-wasm-nowcaption.js (and sherpa-onnx-asr.js, if used), e.g.
//   importScripts('sherpa-onnx-wasm-nowcaption.js', 'sherpa-onnx-asr.js', 'sherpa-onnx-punct.js');
// It defines one global: createOnlinePunctuation(Module, config).
//
//   const punct = createOnlinePunctuation(Module, {
//     cnnBilstm: '/models/punct-en/model.int8.onnx',   // paths in Module.FS
//     bpeVocab: '/models/punct-en/bpe.vocab',
//   });
//   punct.addPunct('how are you i am fine thank you');  // 'How are you? I am fine, thank you.'
//   punct.free();
//
// config may also be {model: {cnnBilstm, bpeVocab, ...}} as in sherpa-onnx's nodejs wrapper.
// numThreads is always 1 in this build; debug 0/1; provider 'cpu'.

(function(global) {
  'use strict';

  // struct SherpaOnnxOnlinePunctuationModelConfig (wasm32, 5 x 4 bytes):
  //   const char *cnn_bilstm; const char *bpe_vocab; int32_t num_threads;
  //   int32_t debug; const char *provider;
  // SherpaOnnxOnlinePunctuationConfig is just {model}, so the same 20 bytes.
  function writeConfig(cfg, Module) {
    const model = cfg.cnnBilstm || cfg.cnnBiLstm || '';
    const bpeVocab = cfg.bpeVocab || '';
    const provider = cfg.provider || 'cpu';
    const modelLen = Module.lengthBytesUTF8(model) + 1;
    const bpeVocabLen = Module.lengthBytesUTF8(bpeVocab) + 1;
    const providerLen = Module.lengthBytesUTF8(provider) + 1;

    const buffer = Module._malloc(modelLen + bpeVocabLen + providerLen);
    Module.stringToUTF8(model, buffer, modelLen);
    Module.stringToUTF8(bpeVocab, buffer + modelLen, bpeVocabLen);
    Module.stringToUTF8(provider, buffer + modelLen + bpeVocabLen, providerLen);

    const ptr = Module._malloc(5 * 4);
    Module.setValue(ptr + 0, buffer, 'i8*');
    Module.setValue(ptr + 4, buffer + modelLen, 'i8*');
    Module.setValue(ptr + 8, cfg.numThreads || 1, 'i32');
    Module.setValue(ptr + 12, cfg.debug || 0, 'i32');
    Module.setValue(ptr + 16, buffer + modelLen + bpeVocabLen, 'i8*');
    return {ptr, buffer};
  }

  class OnlinePunctuation {
    constructor(configObj, Module) {
      const cfg = (configObj && configObj.model) ? configObj.model : (configObj || {});
      const c = writeConfig(cfg, Module);
      const handle = Module._SherpaOnnxCreateOnlinePunctuation(c.ptr);
      Module._free(c.buffer);
      Module._free(c.ptr);
      if (!handle) {
        throw new Error(
            'SherpaOnnxCreateOnlinePunctuation failed (check the model paths in Module.FS)');
      }
      this.handle = handle;
      this.Module = Module;
    }

    /** @param text {String} lower-case words, e.g. a recognizer result
     *  @returns {String} the text with punctuation and casing */
    addPunct(text) {
      const M = this.Module;
      const len = M.lengthBytesUTF8(text) + 1;
      const p = M._malloc(len);
      M.stringToUTF8(text, p, len);
      const out = M._SherpaOnnxOnlinePunctuationAddPunct(this.handle, p);
      M._free(p);
      if (!out) {
        return '';
      }
      const ans = M.UTF8ToString(out);
      M._SherpaOnnxOnlinePunctuationFreeText(out);
      return ans;
    }

    free() {
      if (this.handle) {
        this.Module._SherpaOnnxDestroyOnlinePunctuation(this.handle);
        this.handle = 0;
      }
    }
  }

  function createOnlinePunctuation(Module, config) {
    return new OnlinePunctuation(config, Module);
  }

  global.createOnlinePunctuation = createOnlinePunctuation;
  if (typeof module == 'object' && module.exports) {
    module.exports = {createOnlinePunctuation};
  }
})(typeof self !== 'undefined' ? self : globalThis);
