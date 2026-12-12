# BrainSpeak — Third-Party Licenses & Clean-Room Notices (v3.1.1)

## 1. Clean-Room & Non-Affiliation Disclaimer
- **BrainSpeak (`OPIC-1212-07`)** is an independent, clean-room language learning application.
- BrainSpeak is **NOT affiliated with, endorsed by, or sponsored by** ACTFL, Language Testing International (LTI), Multicampus, or any OPIc® trademark holder.
- All prompt banks, pattern drills, minimal-pair drills, and coaching skeletons in BrainSpeak are 100% originally authored clean-room materials. No third-party copyrighted textbooks or question databases are bundled.

## 2. Open-Source Components & Algorithms

### FSRS-5 Spaced Repetition Algorithm
- **Reference**: Open Spaced Repetition (`fsrs-rs` / `py-fsrs`, MIT License)
- **Usage**: Pure-domain 19-parameter FSRS-5 scheduler (`brainspeak/domain/fsrs5_engine.py`) with BrainDeck V2.0 mathematical parity.

### Python Backend Runtime
- **FastAPI** — MIT License (HTTP API framework)
- **Uvicorn** — BSD-3-Clause License (ASGI local server)
- **Pydantic** — MIT License (request/response schema validation)
- **NumPy** — BSD-3-Clause License (DSP numerical arrays)
- **SciPy** — BSD-3-Clause License (audio signal processing & autocorrelation pitch analysis)
- **SoundFile** — BSD-3-Clause License (WAV audio decoding)
- **SQLite3** — Public Domain (local single-writer WAL persistence)
- **edge-tts** (optional, explicit opt-in only) — LGPL-3.0

### Android & macOS Native Shells
- **AndroidX Activity / WebKit** — Apache License 2.0
- **Apple Cocoa / WebKit (`WKWebView`)** — macOS System Frameworks

### Web PWA Assets
- **Pure Vanilla ES Modules + CSS3 + HTML5** — Zero external CDN fonts or tracking scripts; 100% offline-ready.
