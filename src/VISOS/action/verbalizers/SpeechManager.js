import { AudioConfig, PropertyId, ResultReason, SpeakerAudioDestination, SpeechConfig, SpeechRecognizer, SpeechSynthesizer } from "microsoft-cognitiveservices-speech-sdk";

class SpeechManager {
    constructor(animationManager, apiKey, region) {
        this.animationManager = animationManager;
        this.apiKey = apiKey;
        this.region = region;
        this.queue = [];
        this.isSpeaking = false;
        this.audioInterrupt = false;
        this.speechConfig = SpeechConfig.fromSubscription(this.apiKey, this.region);

        // ── Web Audio context guard ──
        // Some browsers suspend AudioContext on non-interaction events (volume
        // button, focus change, etc.).  We resume it on every user click so
        // audio / viseme playback is never silently stalled.
        this._resumeAudioContextOnClick = () => {
            try {
                const ctx = window._sharedAudioContext;
                if (ctx && ctx.state === 'suspended') ctx.resume();
            } catch(e) {}
        };
        document.addEventListener('click', this._resumeAudioContextOnClick, true);

        this.initSynthesizer();
    }

    recognizeSpeechUntilSilence() {
        return new Promise((resolve, reject) => {
            const audioConfig = AudioConfig.fromDefaultMicrophoneInput();
            const recognizer = new SpeechRecognizer(this.speechConfig, audioConfig);
            let recognizedText = '';
            let silenceTimer = null;
            const silenceThreshold = 3000;
            let finalRecognitionTimestamp = null;

            silenceTimer = setTimeout(() => {
                recognizer.stopContinuousRecognitionAsync(() => {
                    resolve({ text: recognizedText.trim(), timestamp: finalRecognitionTimestamp });
                });
            }, silenceThreshold);

            recognizer.recognizing = (s, e) => {
                clearTimeout(silenceTimer);
                silenceTimer = setTimeout(() => {
                    recognizer.stopContinuousRecognitionAsync(() => {
                        resolve({ text: recognizedText.trim(), timestamp: finalRecognitionTimestamp });
                    });
                }, silenceThreshold);
            };

            recognizer.recognized = (s, e) => {
                if (e.result.reason === ResultReason.RecognizedSpeech) {
                    recognizedText += e.result.text + ' ';
                    finalRecognitionTimestamp = Date.now();
                }
            };

            recognizer.canceled = (s, e) => {
                recognizer.stopContinuousRecognitionAsync(() => {
                    reject(new Error(`Recognition canceled: ${e.reason}`));
                });
            };

            recognizer.sessionStopped = (s, e) => {
                recognizer.stopContinuousRecognitionAsync(() => {
                    resolve({ text: recognizedText.trim(), timestamp: finalRecognitionTimestamp });
                });
            };

            recognizer.startContinuousRecognitionAsync(
                () => console.log('Recognition started successfully'),
                (err) => { console.error('Error starting recognition:', err); reject(err); }
            );
        });
    }

    initSynthesizer() {
        this.speechConfig.speechSynthesisVoiceName = "en-US-JennyNeural";
        this.player = new SpeakerAudioDestination();
        const audioConfig = AudioConfig.fromSpeakerOutput(this.player);
        this.synthesizer = new SpeechSynthesizer(this.speechConfig, audioConfig);

        // Viseme timer tracking for pause/resume rescheduling
        this.visemeTimers = [];
        this.pauseStartTime = null;
        this.totalPausedMs = 0;

        // Record wall-clock time when synthesis actually started playing,
        // so we can compute the current playhead position on pause.
        this.synthesisStartTime = null;

        this.synthesizer.visemeReceived = (s, e) => {
            this.scheduleVisemeApplication(e.visemeId, e.audioOffset);
        };
    }

    // ── PAUSE ──
    // Record pause time. Audio is frozen by player.pause().
    pauseSpeech() {
        this.pauseStartTime = Date.now();
        if (this.player) {
            try { this.player.pause(); } catch(e) {}
        }
    }

    // ── RESUME ──
    // ORDER IS CRITICAL:
    //   1. Reschedule viseme timers FIRST (while isPaused is still true in
    //      AnimationManager, so timers that fire at delay=0 don't get dropped).
    //   2. Resume audio — voice and lip-sync start at the same instant.
    resumeSpeech() {
        if (this.pauseStartTime !== null) {
            const pausedDuration = Date.now() - this.pauseStartTime;
            this.totalPausedMs += pausedDuration;
            this.pauseStartTime = null;

            const now = Date.now();
            this.visemeTimers = this.visemeTimers.filter(entry => {
                if (entry.fired) return false;
                clearTimeout(entry.timerId);

                // Shift the fire time forward by exactly how long we were paused.
                // Use Math.max(0, ...) but keep a tiny minimum (1ms) so the
                // setTimeout actually queues after the current call stack clears,
                // giving AnimationManager.resumeAnimations() time to run first.
                const newDelay = Math.max(1, entry.fireAt - now + pausedDuration);
                entry.fireAt = now + newDelay;
                entry.timerId = setTimeout(() => {
                    entry.fired = true;
                    this.applyVisemeToCharacter(entry.visemeId);
                }, newDelay);
                return true;
            });
        }

        // Resume audio AFTER timers are rescheduled
        if (this.player) {
            try { this.player.resume(); } catch(e) {}
        }

        // Also kick the Web Audio context in case the browser suspended it
        try {
            const ctx = window._sharedAudioContext;
            if (ctx && ctx.state === 'suspended') ctx.resume();
        } catch(e) {}
    }

    enqueueText(text) {
        this.queue.push(text);
        if (!this.isSpeaking) this.processQueue();
    }

    processQueue() {
        if (this.queue.length === 0) { this.isSpeaking = false; return; }
        this.isSpeaking = true;
        const text = this.queue.shift();
        this.synthesizeSpeech(text).then(() => this.processQueue());
    }

    synthesizeSpeech(text) {
        return new Promise((resolve, reject) => {
            this.synthesisStartTime = Date.now();
            this.synthesizer.speakTextAsync(
                text,
                result => { console.log("Speech synthesis completed."); resolve(result); },
                error => { console.log("Error during speech synthesis"); reject(error); }
            );
        });
    }

    scheduleVisemeApplication(visemeId, audioOffset) {
        // audioOffset is in 100-nanosecond ticks → convert to ms
        // Then subtract any time already paused so the timer fires at the
        // correct wall-clock moment relative to when synthesis started.
        const offsetMs = audioOffset / 10000;
        const elapsed = this.synthesisStartTime ? (Date.now() - this.synthesisStartTime) : 0;
        const delay = Math.max(0, offsetMs - elapsed);

        const entry = {
            visemeId,
            // fireAt is absolute wall-clock time this viseme should fire
            fireAt: Date.now() + delay,
            fired: false,
            timerId: null
        };
        entry.timerId = setTimeout(() => {
            entry.fired = true;
            this.applyVisemeToCharacter(visemeId);
        }, delay);
        this.visemeTimers.push(entry);

        // Trim old fired entries to prevent unbounded growth
        if (this.visemeTimers.length > 300) {
            this.visemeTimers = this.visemeTimers.filter(e => !e.fired);
        }
    }

    applyVisemeToCharacter(visemeId) {
        const facsLib = this.animationManager.facsLib;
        if (this.animationManager.isPaused) return;
        if (!this.audioInterrupt) {
            if (visemeId === 0) {
                facsLib.setNeutralViseme(0.0);
            } else {
                facsLib.setTargetViseme(visemeId - 1, 70, 0);
            }
        } else {
            this.animationManager.setFaceToNeutral();
            facsLib.setNeutralViseme();
        }
        facsLib.updateEngine();
    }

    stopSpeech() {
        this.synthesizer.close();
        this.queue = [];
        this.isSpeaking = false;
        this.initSynthesizer();
        console.log("Speech synthesis stopped.");
    }

    interruptSpeech(text) {
        this.synthesizer.close();
        this.queue = [];
        this.isSpeaking = false;
        this.initSynthesizer();
        if (text) this.enqueueText(text);
        console.log("Speech synthesis interrupted.");
    }
}

export default SpeechManager;
