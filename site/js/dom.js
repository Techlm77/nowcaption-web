// NowCaption Web: the page's elements, looked up once.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

const $ = (id) => document.getElementById(id);
const els = {
  body: document.body, bar: $('bar'), stage: $('stage'),
  state: $('state'), stateText: $('stateText'), meterFill: $('meterFill'),
  fullBtn: $('fullBtn'), floatBtn: $('floatBtn'), screenBtn: $('screenBtn'), transcriptBtn: $('transcriptBtn'), wordsBtn: $('wordsBtn'),
  settingsBtn: $('settingsBtn'), installBtn: $('installBtn'), startBtn: $('startBtn'), bigStartBtn: $('bigStartBtn'),
  captionBox: $('captionBox'), capSettled: $('capSettled'), capLive: $('capLive'), capGrowing: $('capGrowing'),
  welcome: $('welcome'), waiting: $('waiting'), srcMic: $('srcMic'), srcShare: $('srcShare'),
  micChoice: $('micChoice'), micSelect: $('micSelect'), langSelects: [$('langSelect2')],
  langStep: $('langStep'), langGrid: $('langGrid'), langChipName: $('langChipName'), langChange: $('langChange'),
  captionText: $('captionText'), langList: $('langList'), langsEmpty: $('langsEmpty'),
  placeholderNote: $('placeholderNote'), message: $('message'),
  progress: $('progress'), progressFill: $('progressFill'), progressText: $('progressText'),
  transcriptPanel: $('transcriptPanel'), transcriptList: $('transcriptList'), transcriptEmpty: $('transcriptEmpty'),
  copyBtn: $('copyBtn'), saveBtn: $('saveBtn'), clearBtn: $('clearBtn'),
  subsBtn: $('subsBtn'), subsMenu: $('subsMenu'), subsNote: $('subsNote'),
  wordsPanel: $('wordsPanel'), wordForm: $('wordForm'), heardInput: $('heardInput'), writeInput: $('writeInput'),
  wordList: $('wordList'), wordsEmpty: $('wordsEmpty'),
  wordsExportBtn: $('wordsExportBtn'), wordsImportBtn: $('wordsImportBtn'), wordsFile: $('wordsFile'), wordsFileMsg: $('wordsFileMsg'),
  profanitySelect: $('profanitySelect'), profanityNote: $('profanityNote'),
  settingsPanel: $('settingsPanel'), fillInput: $('fillInput'), sizeInput: $('sizeInput'), sizeOut: $('sizeOut'),
  linesInput: $('linesInput'), linesOut: $('linesOut'), themeChoices: $('themeChoices'), fontChoices: $('fontChoices'),
  boldInput: $('boldInput'), centreInput: $('centreInput'), upperInput: $('upperInput'), dimInput: $('dimInput'),
  awakeInput: $('awakeInput'),
  uiLangSelect: $('uiLangSelect'),
  statusText: $('statusText'), cpuText: $('cpuText'), engineText: $('engineText'),
};
