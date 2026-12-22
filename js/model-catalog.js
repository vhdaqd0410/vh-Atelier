// 固定来源和文件摘要。更新模型时连同大小和校验值一起更新。
window.VHModelCatalog = {
  "hubert": {
    "label": "HuBERT · 换音色 V2",
    "files": [
      {
        "rel": "models/seed-v2/facebook__hubert-large-ll60k/pytorch_model.bin",
        "size": 1261920069,
        "sha": "45a299050945479a68cffe2ab7a63fd08931718ba18f05a42dbb86a5164178e0",
        "urls": [
          "https://modelscope.cn/models/facebook/hubert-large-ll60k/resolve/master/pytorch_model.bin",
          "https://hf-mirror.com/facebook/hubert-large-ll60k/resolve/main/pytorch_model.bin"
        ]
      },
      {
        "rel": "models/seed-v2/facebook__hubert-large-ll60k/preprocessor_config.json",
        "size": 212,
        "sha": "a2254a5b58f72cd4de3632f8eee64f3f098b7c1402128d2f419e7d00ae13e335",
        "urls": [
          "https://modelscope.cn/models/facebook/hubert-large-ll60k/resolve/master/preprocessor_config.json",
          "https://hf-mirror.com/facebook/hubert-large-ll60k/resolve/main/preprocessor_config.json"
        ]
      },
      {
        "rel": "models/seed-v2/facebook__hubert-large-ll60k/config.json",
        "size": 1600,
        "sha": "52e48f7f44bf7f1be327cc3e82368681acf0cc8c5538d757eae9e6685bfe2b16",
        "urls": [
          "https://modelscope.cn/models/facebook/hubert-large-ll60k/resolve/master/config.json",
          "https://hf-mirror.com/facebook/hubert-large-ll60k/resolve/main/config.json"
        ]
      }
    ],
    "engine": "panel"
  },
  "cosy": {
    "label": "CosyVoice3 · 克隆与换音色",
    "files": [
      {
        "rel": "CosyVoice3-GGUF/cosyvoice3-q8_0.gguf",
        "size": 2257658336,
        "sha": "d13bd731ead92d6d514d5749d9b59ea1b3ae735569fa46978250caaf5c983133",
        "urls": [
          "https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/master/CosyVoice3-GGUF/cosyvoice3-q8_0.gguf",
          "https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/main/CosyVoice3-GGUF/cosyvoice3-q8_0.gguf"
        ]
      }
    ],
    "engine": "audio"
  },
  "funasr": {
    "label": "FunASR · 中文字幕",
    "files": [
      {
        "rel": "models/funasr/models/iic--punc_ct-transformer_zh-cn-common-vocab272727-pytorch/snapshots/master/config.yaml",
        "size": 810,
        "sha": "a56ec10925b06fa976ad51af373396be2b13e1eb8dc62a5426b5adebaba7071d",
        "urls": [
          "https://modelscope.cn/models/iic/punc_ct-transformer_zh-cn-common-vocab272727-pytorch/resolve/master/config.yaml"
        ]
      },
      {
        "rel": "models/funasr/models/iic--punc_ct-transformer_zh-cn-common-vocab272727-pytorch/snapshots/master/configuration.json",
        "size": 373,
        "sha": "ebca5ff883e03585b2eec84ce80573f851658bdc61f2887db7d076afe6facd91",
        "urls": [
          "https://modelscope.cn/models/iic/punc_ct-transformer_zh-cn-common-vocab272727-pytorch/resolve/master/configuration.json"
        ]
      },
      {
        "rel": "models/funasr/models/iic--punc_ct-transformer_zh-cn-common-vocab272727-pytorch/snapshots/master/model.pt",
        "size": 291979892,
        "sha": "a5818bb9d933805a916eebe41eb41648f7f9caad30b4bd59d56f3ca135421916",
        "urls": [
          "https://modelscope.cn/models/iic/punc_ct-transformer_zh-cn-common-vocab272727-pytorch/resolve/master/model.pt"
        ]
      },
      {
        "rel": "models/funasr/models/iic--punc_ct-transformer_zh-cn-common-vocab272727-pytorch/snapshots/master/tokens.json",
        "size": 4207480,
        "sha": "c960ab87bccea4aa15cf49a59f71973c2c330b46668048cd8da253749ec71ee3",
        "urls": [
          "https://modelscope.cn/models/iic/punc_ct-transformer_zh-cn-common-vocab272727-pytorch/resolve/master/tokens.json"
        ]
      },
      {
        "rel": "models/funasr/models/iic--speech_fsmn_vad_zh-cn-16k-common-pytorch/snapshots/master/am.mvn",
        "size": 8040,
        "sha": "6820fef9687708c4fc3fab2530179c8fcea6262daa25514380056cd8f6eb1754",
        "urls": [
          "https://modelscope.cn/models/iic/speech_fsmn_vad_zh-cn-16k-common-pytorch/resolve/master/am.mvn"
        ]
      },
      {
        "rel": "models/funasr/models/iic--speech_fsmn_vad_zh-cn-16k-common-pytorch/snapshots/master/config.yaml",
        "size": 1215,
        "sha": "486861ca26ddb79081663b6179cb204c6bfae71c52f04aafc48a9e9d8dde1e93",
        "urls": [
          "https://modelscope.cn/models/iic/speech_fsmn_vad_zh-cn-16k-common-pytorch/resolve/master/config.yaml"
        ]
      },
      {
        "rel": "models/funasr/models/iic--speech_fsmn_vad_zh-cn-16k-common-pytorch/snapshots/master/configuration.json",
        "size": 365,
        "sha": "7bce8867e37d55c3dd8f672695ced18077a2be199ea529a5d432d5350fc0acba",
        "urls": [
          "https://modelscope.cn/models/iic/speech_fsmn_vad_zh-cn-16k-common-pytorch/resolve/master/configuration.json"
        ]
      },
      {
        "rel": "models/funasr/models/iic--speech_fsmn_vad_zh-cn-16k-common-pytorch/snapshots/master/model.pt",
        "size": 1721366,
        "sha": "b3be75be477f0780277f3bae0fe489f48718f585f3a6e45d7dd1fbb1a4255fc5",
        "urls": [
          "https://modelscope.cn/models/iic/speech_fsmn_vad_zh-cn-16k-common-pytorch/resolve/master/model.pt"
        ]
      },
      {
        "rel": "models/funasr/models/iic--speech_seaco_paraformer_large_asr_nat-zh-cn-16k-common-vocab8404-pytorch/snapshots/master/am.mvn",
        "size": 11203,
        "sha": "29b3c740a2c0cfc6b308126d31d7f265fa2be74f3bb095cd2f143ea970896ae5",
        "urls": [
          "https://modelscope.cn/models/iic/speech_seaco_paraformer_large_asr_nat-zh-cn-16k-common-vocab8404-pytorch/resolve/master/am.mvn"
        ]
      },
      {
        "rel": "models/funasr/models/iic--speech_seaco_paraformer_large_asr_nat-zh-cn-16k-common-vocab8404-pytorch/snapshots/master/config.yaml",
        "size": 3477,
        "sha": "6602efa95e4c7248e1d1030f7ff454a3c9af0f57c335ed87f35260cd7faec35d",
        "urls": [
          "https://modelscope.cn/models/iic/speech_seaco_paraformer_large_asr_nat-zh-cn-16k-common-vocab8404-pytorch/resolve/master/config.yaml"
        ]
      },
      {
        "rel": "models/funasr/models/iic--speech_seaco_paraformer_large_asr_nat-zh-cn-16k-common-vocab8404-pytorch/snapshots/master/configuration.json",
        "size": 478,
        "sha": "1acac324430b5a4680ef5ee2947575443ab2039a92c8a0551665f6bc9a606b41",
        "urls": [
          "https://modelscope.cn/models/iic/speech_seaco_paraformer_large_asr_nat-zh-cn-16k-common-vocab8404-pytorch/resolve/master/configuration.json"
        ]
      },
      {
        "rel": "models/funasr/models/iic--speech_seaco_paraformer_large_asr_nat-zh-cn-16k-common-vocab8404-pytorch/snapshots/master/model.pt",
        "size": 989763045,
        "sha": "3d491689244ec5dfbf9170ef3827c358aa10f1f20e42a7c59e15e688647946d1",
        "urls": [
          "https://modelscope.cn/models/iic/speech_seaco_paraformer_large_asr_nat-zh-cn-16k-common-vocab8404-pytorch/resolve/master/model.pt"
        ]
      },
      {
        "rel": "models/funasr/models/iic--speech_seaco_paraformer_large_asr_nat-zh-cn-16k-common-vocab8404-pytorch/snapshots/master/seg_dict",
        "size": 8287834,
        "sha": "59a2ef803a3f1648ad03a2e1480db1c1ee0c0d7dc4ef4dbd16cea33944329022",
        "urls": [
          "https://modelscope.cn/models/iic/speech_seaco_paraformer_large_asr_nat-zh-cn-16k-common-vocab8404-pytorch/resolve/master/seg_dict"
        ]
      },
      {
        "rel": "models/funasr/models/iic--speech_seaco_paraformer_large_asr_nat-zh-cn-16k-common-vocab8404-pytorch/snapshots/master/tokens.json",
        "size": 93676,
        "sha": "2b20c2b12572d682afff84ce1c8d560f67b8b32a4c1f21567411d141ed352127",
        "urls": [
          "https://modelscope.cn/models/iic/speech_seaco_paraformer_large_asr_nat-zh-cn-16k-common-vocab8404-pytorch/resolve/master/tokens.json"
        ]
      }
    ],
    "engine": "panel"
  },
  "breeze": {
    "label": "Breeze · 朗读设计",
    "files": [
      {
        "rel": "breeze/models/breeze-tts-2-q4_k-dd2.gguf",
        "size": 2460266176,
        "sha": "6d675f8c1ce43bdd368489e9c9f52a725e9ede23e3bbf338ec5c9c31d8169cf0",
        "urls": [
          "https://huggingface.co/HoppouAI/Breeze-TTS-2.cpp/resolve/main/breeze-tts-2-q4_k-dd2.gguf"
        ]
      }
    ],
    "engine": "panel"
  },
  "music": {
    "label": "ACE-Step · 生成音乐",
    "files": [
      {
        "rel": "ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf",
        "size": 6185468096,
        "sha": "1f0015f81c10a1182531e6207c7aeaa060b8cad3470a2f88daa3cb74ed636e63",
        "urls": [
          "https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/master/ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf",
          "https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/main/ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf"
        ]
      }
    ],
    "engine": "audio"
  },
  "dbs": {
    "label": "DBS · 三轨分离",
    "files": [
      {
        "rel": "DBS-GGUF/dbs-tiger-dnr-f32.gguf",
        "size": 4150052,
        "sha": "e60221fd4632394fe1fe0d2bde32bfab6e3d3e31dba18494a70c031f94478182",
        "urls": [
          "https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/master/DBS-GGUF/dbs-tiger-dnr-f32.gguf",
          "https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/main/DBS-GGUF/dbs-tiger-dnr-f32.gguf"
        ]
      }
    ],
    "engine": "audio"
  },
  "m5": {
    "label": "M5 · 多模型合成",
    "files": [
      {
        "rel": "M5-TTS-GGUF/m5-tts-50m-voiceclone-q8_0.gguf",
        "size": 938615872,
        "sha": "2bd57e769d1532789ee945c81ffe98a9829b8c9f120463584a45722cf60002f8",
        "urls": [
          "https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/master/M5-TTS-GGUF/m5-tts-50m-voiceclone-q8_0.gguf",
          "https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/main/M5-TTS-GGUF/m5-tts-50m-voiceclone-q8_0.gguf"
        ]
      }
    ],
    "engine": "audio"
  },
  "sfx": {
    "label": "Stable Audio · 生成音效",
    "files": [
      {
        "rel": "Stable-Audio-3-Small-SFX-GGUF/stable-audio-3-small-sfx-q8_0.gguf",
        "size": 1683576512,
        "sha": "bfe435d2c5841868a7025433929ee250e51e491be369a279f341221539c71841",
        "urls": [
          "https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/master/Stable-Audio-3-Small-SFX-GGUF/stable-audio-3-small-sfx-q8_0.gguf",
          "https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/main/Stable-Audio-3-Small-SFX-GGUF/stable-audio-3-small-sfx-q8_0.gguf"
        ]
      }
    ],
    "engine": "audio"
  },
  "fwsmall": {
    "label": "Whisper · small",
    "files": [
      {
        "rel": "models/faster-whisper/small/config.json",
        "size": 2370,
        "sha": "b55496ac7940a7ae47d2c01eab40edfd8701feec1229d9cce3b40014383fb828",
        "urls": [
          "https://huggingface.co/Systran/faster-whisper-small/resolve/main/config.json"
        ]
      },
      {
        "rel": "models/faster-whisper/small/model.bin",
        "size": 483546902,
        "sha": "3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671",
        "urls": [
          "https://huggingface.co/Systran/faster-whisper-small/resolve/main/model.bin"
        ]
      },
      {
        "rel": "models/faster-whisper/small/tokenizer.json",
        "size": 2203239,
        "sha": "fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab",
        "urls": [
          "https://huggingface.co/Systran/faster-whisper-small/resolve/main/tokenizer.json"
        ]
      },
      {
        "rel": "models/faster-whisper/small/vocabulary.txt",
        "size": 459861,
        "sha": "34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913",
        "urls": [
          "https://huggingface.co/Systran/faster-whisper-small/resolve/main/vocabulary.txt"
        ]
      }
    ],
    "engine": "panel"
  },
  "fwmedium": {
    "label": "Whisper · medium",
    "files": [
      {
        "rel": "models/faster-whisper/medium/config.json",
        "size": 2257,
        "sha": "3622a2ddc41ec0e0fd4e68c13c6830f03b90c38d89aaad184de02c8c642cf807",
        "urls": [
          "https://huggingface.co/Systran/faster-whisper-medium/resolve/main/config.json"
        ]
      },
      {
        "rel": "models/faster-whisper/medium/model.bin",
        "size": 1527906378,
        "sha": "9b45e1009dcc4ab601eff815b61d80e60ce3fd8c74c1a14f4a282258286b51ae",
        "urls": [
          "https://huggingface.co/Systran/faster-whisper-medium/resolve/main/model.bin"
        ]
      },
      {
        "rel": "models/faster-whisper/medium/tokenizer.json",
        "size": 2203239,
        "sha": "fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab",
        "urls": [
          "https://huggingface.co/Systran/faster-whisper-medium/resolve/main/tokenizer.json"
        ]
      },
      {
        "rel": "models/faster-whisper/medium/vocabulary.txt",
        "size": 459861,
        "sha": "34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913",
        "urls": [
          "https://huggingface.co/Systran/faster-whisper-medium/resolve/main/vocabulary.txt"
        ]
      }
    ],
    "engine": "panel"
  },
  "fwlarge-v3": {
    "label": "Whisper · large-v3",
    "files": [
      {
        "rel": "models/faster-whisper/large-v3/config.json",
        "size": 2394,
        "sha": "a9306624f5ec14270a014b647e5c316b6e03a662c369758d1b90697a7b0655b9",
        "urls": [
          "https://huggingface.co/Systran/faster-whisper-large-v3/resolve/main/config.json"
        ]
      },
      {
        "rel": "models/faster-whisper/large-v3/model.bin",
        "size": 3087284237,
        "sha": "69f74147e3334731bc3a76048724833325d2ec74642fb52620eda87352e3d4f1",
        "urls": [
          "https://huggingface.co/Systran/faster-whisper-large-v3/resolve/main/model.bin"
        ]
      },
      {
        "rel": "models/faster-whisper/large-v3/tokenizer.json",
        "size": 2480617,
        "sha": "6d8cbd7cd0d8d5815e478dac67b85a26bbe77c1f5e0c6d76d1ce2abc0e5f21ca",
        "urls": [
          "https://huggingface.co/Systran/faster-whisper-large-v3/resolve/main/tokenizer.json"
        ]
      },
      {
        "rel": "models/faster-whisper/large-v3/vocabulary.json",
        "size": 1068114,
        "sha": "c69260f2ab26d659b7c398f9a2b2b48ed0df16c3b47d7326782fd9cba71690c1",
        "urls": [
          "https://huggingface.co/Systran/faster-whisper-large-v3/resolve/main/vocabulary.json"
        ]
      }
    ],
    "engine": "panel"
  }
};
