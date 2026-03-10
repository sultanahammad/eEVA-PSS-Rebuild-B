// AU Imports
import { ActionUnitsList, VisemesList } from "../unity/facs/shapeDict";

// FER Imports
import ReactDOMClient from 'react-dom/client';
import React, { useRef } from 'react';
import FaceDetection from '../components/FaceDetection';

// LLM Imports
import OpenAI from 'openai';

// TTS Imports
import SpeechManager from "../VISOS/action/verbalizers/SpeechManager";

// Visualization Imports
import { useToast } from '@chakra-ui/react';

// ─────────────────────────────────────────────────────────────
// PAUSE / RESUME STATE
// Simple, single-responsibility: isPaused gates audio + Unity calls.
// Nothing else needs to know about pause state.
// ─────────────────────────────────────────────────────────────
let isPaused = false;
let pauseResolvers = [];

function pauseAllActivity() {
    isPaused = true;

    // 1. Pause audio mid-sentence (player.pause keeps the promise alive)
    if (speechManager) {
        try { speechManager.pauseSpeech(); } catch(e) {}
    }

    // 2. Freeze face + viseme rendering in AnimationManager
    if (window.animationManager) {
        window.animationManager.pauseAnimations();
    }

    // 3. Stop hand gestures (clears Unity gesture timeouts)
    if (window.handGestureManager) {
        window.handGestureManager.stopAllGestures();
    }

    // 4. Stop leaning loop
    if (leaningTimeoutId) {
        clearTimeout(leaningTimeoutId);
        leaningTimeoutId = null;
    }
    isCurrentlyLeaning = false;

    // 5. Stop blinking
    if (blinkInterval) {
        clearTimeout(blinkInterval);
        blinkInterval = null;
    }

    // 6. Stop natural movement interval
    if (naturalMovementInterval) {
        clearInterval(naturalMovementInterval);
        naturalMovementInterval = null;
    }

    // Show overlay
    let overlay = document.getElementById('pause-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'pause-overlay';
        overlay.style.cssText = `
            position: fixed; top: 50%; left: 50%;
            transform: translate(-50%, -50%);
            background: rgba(0,0,0,0.72); color: #fff;
            font-size: 28px; font-weight: bold;
            padding: 20px 44px; border-radius: 16px;
            z-index: 99999; pointer-events: none;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            letter-spacing: 1px;
            box-shadow: 0 8px 32px rgba(0,0,0,0.4);
        `;
        overlay.textContent = '⏸  Paused';
        document.body.appendChild(overlay);
    }
    overlay.style.display = 'block';
}

function resumeAllActivity() {
    // ── ORDER IS CRITICAL for zero-lag lip sync on resume ──
    //
    // 1. Reschedule viseme timers WHILE AnimationManager is still paused.
    //    SpeechManager.resumeSpeech() shifts all unfired timers forward by the
    //    pause duration and then calls player.resume(). The timers use delay=1ms
    //    minimum so they queue after this call stack, by which point
    //    AnimationManager will already be unblocked (step 2 below).
    if (speechManager) {
        try { speechManager.resumeSpeech(); } catch(e) {}
    }

    // 2. Unblock AnimationManager and clear isPaused so viseme callbacks
    //    arriving from step 1 can reach facsLib immediately
    isPaused = false;
    if (window.animationManager) {
        window.animationManager.resumeAnimations();
    }

    // 3. Re-fire the hand gesture that was active when we paused.
    //    The original setTimeout fired and was blocked, so trigger it again now.
    if (window.handGestureManager && activeGestureContext !== null) {
        if (activeGestureContext === 'greeting') {
            window.handGestureManager.playTwoHandsTalking();
        } else if (activeGestureContext === '__twoHandsTalk2__') {
            window.handGestureManager.playTwoHandsTalk2();
        } else {
            window.handGestureManager.playContextualGesture(activeGestureContext);
        }
    }

    // 4. Restart blinking
    if (window.animationManager) {
        startBlinking(window.animationManager);
    }

    // Hide overlay
    const overlay = document.getElementById('pause-overlay');
    if (overlay) overlay.style.display = 'none';

    // Unblock all waitIfPaused() callers
    const resolvers = pauseResolvers.splice(0);
    resolvers.forEach(r => r());
}

async function waitIfPaused() {
    while (isPaused) {
        await new Promise(resolve => pauseResolvers.push(resolve));
    }
}

// ─────────────────────────────────────────────────────────────
// EMPATHY LEVEL
// Set once by the user before starting. 'medium' = current
// baseline behaviour (identical prompts, temperature = 0).
// ─────────────────────────────────────────────────────────────
let empathyLevel = 'medium'; // 'low' | 'medium' | 'high'

function setEmpathyLevel(level) {
    empathyLevel = level;
}
let naturalMovementInterval = null;

// Tracks the gesture context active at the moment of pause,
// so resumeAllActivity() can re-fire the right gesture immediately.
let activeGestureContext = null;

// Leaning state
let isCurrentlyLeaning = false;
let leaningTimeoutId = null;
let skipLeaningForCurrentCapture = false;

// Data Capture vars
let conversation_log = null;

// Progress bar vars
let totalQuestions = 0;
let answeredQuestions = 0;
let progressBarElement = null;

// Small talk and permission management
let smallTalkPhase = 'initial';
let smallTalkAttempts = 0;
let maxSmallTalkAttempts = 2;
let permissionGranted = false;
let permissionAttempts = 0;
let maxPermissionAttempts = 1;

// Global variable to track microphone state
let microphoneIndicatorActive = false;
let microphoneIndicatorElement = null;

// ER vars
const universal_emotions_list = ['surprised', 'disgusted', 'fearful', 'sad', 'angry', 'happy', 'neutral'];

// FER vars
let root = null;
let stopVideoRef = null;
let lastEmotionTime;
let topEmotionTuple;

let captureEmotionTrigger = true;
let capturedEmotionsList = [];

let latestFacialEmotionTupleOnSpeak;

// Blinking Animation vars
let blinkInterval;
const blinkSpeed = 5000;

// LLM vars
let llm_model_name = 'gpt-3.5-turbo';
let openai_client = null;

// Initialize OpenAI
function initOpenAI(apiKey) {
    openai_client = new OpenAI({
        apiKey: apiKey,
        dangerouslyAllowBrowser: true
    });
}

// STT vars
let recognitionAvailable = false;
let recognition;
let lastTranscript = '';

let processingRequest = false;
let recognitionStop = false;

// TTS vars
let speechManager;

// Intervention vars
let intervention_dict;
let interventionFullStop = false;

let activeListeningTrigger;
let bottomBoxText = "Default text";

// Natural conversation flow vars
let conversationPhase = 'open_ended';
let hasGivenOpenResponse = false;

// ─────────────────────────────────────────────────────────────
// LEANING FUNCTIONS
// Guard: isPaused — don't start a lean loop while paused
// ─────────────────────────────────────────────────────────────
function leanForward() {
    if (isPaused) return;
    if (leaningTimeoutId) { clearTimeout(leaningTimeoutId); leaningTimeoutId = null; }
    if (window.handGestureManager) {
        window.handGestureManager.playLeaningGesture();
        isCurrentlyLeaning = true;
        leaningTimeoutId = setTimeout(() => {
            if (isCurrentlyLeaning && !isPaused) leanForward();
        }, 7000);
    }
}

function leanBack() {
    if (leaningTimeoutId) { clearTimeout(leaningTimeoutId); leaningTimeoutId = null; }
    if (window.handGestureManager) {
        isCurrentlyLeaning = false;
        if (!isPaused) window.handGestureManager.playRightHandTalking();
    }
}

function leanForwardWithHand() {
    if (isPaused) return;
    if (leaningTimeoutId) { clearTimeout(leaningTimeoutId); leaningTimeoutId = null; }
    if (window.handGestureManager) {
        window.handGestureManager.playLeaningRightHand();
        isCurrentlyLeaning = true;
        leaningTimeoutId = setTimeout(() => {
            if (isCurrentlyLeaning && !isPaused) leanForwardWithHand();
        }, 7000);
    }
}

// ─────────────────────────────────────────────────────────────
// PROGRESS BAR FUNCTIONS
// ─────────────────────────────────────────────────────────────
function createProgressBar() {
    if (progressBarElement) progressBarElement.remove();
    progressBarElement = document.createElement('div');
    progressBarElement.id = 'question-progress-bar';
    progressBarElement.style.cssText = `
        position: fixed; top: 20px; right: 20px; width: 200px;
        background: rgba(255, 255, 255, 0.9); border-radius: 8px;
        padding: 12px; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
        z-index: 10000;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    `;
    const progressText = document.createElement('div');
    progressText.id = 'progress-text';
    progressText.style.cssText = `font-size: 14px; font-weight: 600; color: #333; margin-bottom: 8px; text-align: center;`;
    progressText.textContent = `Question ${answeredQuestions}/${totalQuestions}`;
    const barBackground = document.createElement('div');
    barBackground.style.cssText = `width: 100%; height: 8px; background: #e0e0e0; border-radius: 4px; overflow: hidden;`;
    const barFill = document.createElement('div');
    barFill.id = 'progress-fill';
    barFill.style.cssText = `height: 100%; width: 0%; background: linear-gradient(90deg, #4CAF50, #45a049); border-radius: 4px; transition: width 0.5s ease-in-out;`;
    barBackground.appendChild(barFill);
    progressBarElement.appendChild(progressText);
    progressBarElement.appendChild(barBackground);
    document.body.appendChild(progressBarElement);
}

function updateProgressBar() {
    if (!progressBarElement) return;
    const percentage = totalQuestions > 0 ? Math.round((answeredQuestions / totalQuestions) * 100) : 0;
    const progressText = document.getElementById('progress-text');
    if (progressText) progressText.textContent = `Question ${answeredQuestions}/${totalQuestions}`;
    const fill = document.getElementById('progress-fill');
    if (fill) {
        fill.style.width = `${percentage}%`;
        fill.style.background = percentage === 100
            ? 'linear-gradient(90deg, #2196F3, #1976D2)'
            : 'linear-gradient(90deg, #4CAF50, #45a049)';
    }
}

function initializeProgressBar(total) {
    totalQuestions = total;
    answeredQuestions = 0;
    createProgressBar();
    updateProgressBar();
}

function incrementProgress() {
    if (answeredQuestions < totalQuestions) {
        answeredQuestions++;
        updateProgressBar();
    }
}

function removeProgressBar() {
    if (progressBarElement) {
        progressBarElement.remove();
        progressBarElement = null;
        totalQuestions = 0;
        answeredQuestions = 0;
    }
}

// ─────────────────────────────────────────────────────────────
// SMALL TALK
// ─────────────────────────────────────────────────────────────
async function generateSmallTalkOpener() {
    const smallTalkOptions = ["I am Kyla, nice to meet you! How are you doing today?"];
    if (Math.random() > 0.7) {
        smallTalkOptions.push("How are you doing today?", "How are you feeling today?");
    }
    return smallTalkOptions[Math.floor(Math.random() * smallTalkOptions.length)];
}

async function generateSmallTalkResponse(userResponse) {
    // System prompt sets the empathy persona — medium is identical to the
    // original baseline so both conditions produce the same output at medium.
    const systemPrompts = {
        low: `You are a professional healthcare assistant. Respond to the user's small talk briefly and neutrally. Acknowledge what they said in one short sentence with minimal emotional language. Do not validate feelings strongly, do not ask questions, do not offer wishes for the future.`,
        medium: `You are a warm healthcare assistant. Acknowledge the user's current feeling in one brief, natural sentence. Be supportive but restrained. Do not ask questions, do not offer hope or future wishes. Only describe their current state.`,
        high: `You are a deeply empathetic healthcare assistant. Warmly validate the user's feelings with genuine emotional acknowledgment in 1-2 sentences. Show that you truly hear them. Do not ask questions or offer future predictions — focus entirely on affirming their current emotional experience.`
    };

    const userPrompts = {
        low: `The user said: "${userResponse}" in response to "How are you doing today?"
Provide a brief, neutral acknowledgment (1 sentence). No emotional amplification. No questions. No future wishes. Only the response text:`,
        medium: `The user just said: "${userResponse}" in response to casual small talk "How are you doing today?"

Generate a brief, natural follow-up response (1 sentence) that:
1. ONLY acknowledges and validates their current feeling
2. Shows you heard them without being overly formal
3. NEVER asks any questions
4. NEVER offers help, support, hope, or wishes for the future
5. NEVER use phrases like "I hope", "things will get better", "look up", "improve"
6. ONLY describe their current experience, don't predict or wish for the future
7. Do NOT use quotation marks in your response

GOOD examples for stress responses:
- That sounds really challenging.
- Stress can be really draining.
- That must feel overwhelming.

For positive responses:
- That's great to hear.
- I'm glad you're doing well.

CRITICAL: Only acknowledge their CURRENT state, never wish for future improvement. Generate only the response:`,
        high: `The user said: "${userResponse}" in response to "How are you doing today?"
Respond with genuine, warm emotional validation (1-2 sentences). Deeply acknowledge their current emotional state. Make them feel truly heard and understood. No questions. No future hopes. Only affirm what they are experiencing right now. Only the response text:`
    };

    const level = empathyLevel || 'medium';
    try {
        let response = await llmPrompt(userPrompts[level], false, systemPrompts[level]);
        response = response.trim();
        const problematicPhrases = ['i\'m here', 'im here', 'here if you', 'reach out', 'feel free', 'let me know', 'i hope', 'hope everything', 'things will', 'get better'];
        if (problematicPhrases.some(phrase => response.toLowerCase().includes(phrase))) {
            return generateFallbackSmallTalkResponse(userResponse);
        }
        const sentences = response.split(/[.!?]+/).filter(s => s.trim().length > 0);
        if (sentences.length > 2) response = sentences.slice(0, 2).join('. ') + '.';
        return response;
    } catch (error) {
        return generateFallbackSmallTalkResponse(userResponse);
    }
}

function generateFallbackSmallTalkResponse(userResponse) {
    const cleanResponse = userResponse.toLowerCase();
    if (['stress','difficult','tough','hard','overwhelming','busy','tired','exhausted'].some(w => cleanResponse.includes(w))) {
        return ["That sounds really challenging.", "Stress can be really draining.", "That must feel overwhelming.", "That sounds like a lot to handle."][Math.floor(Math.random() * 4)];
    }
    if (['good','great','fine','well','okay','alright'].some(w => cleanResponse.includes(w))) {
        return ["That's great to hear.", "I'm glad you're doing well.", "That's wonderful."][Math.floor(Math.random() * 3)];
    }
    return ["Thank you for sharing that with me.", "I appreciate you telling me that.", "Thanks for letting me know."][Math.floor(Math.random() * 3)];
}

async function generatePermissionRequest() {
    const options = [
        "Would it be alright if I asked you some questions about your stress?",
        "I'd like to ask you some questions about your stress. Would that be okay with you?",
        "Would you be comfortable with me asking some questions about your stress?"
    ];
    return options[Math.floor(Math.random() * options.length)];
}

function checkUserPermission(userResponse) {
    if (!userResponse || typeof userResponse !== 'string') return false;
    const clean = userResponse.toLowerCase().trim();
    const yes = ['yes','yeah','yep','yup','sure','ok','okay','alright','fine','no problem','go ahead','definitely','absolutely','of course','certainly'];
    const no = ['no','nope','not really','i\'d rather not','i don\'t want to','not comfortable','prefer not to'];
    for (const w of yes) { if (clean.includes(w)) return true; }
    for (const w of no) { if (clean.includes(w)) return false; }
    return null;
}

async function handlePermissionDenied(toast) {
    const responses = ["I completely understand. Thank you for letting me know.", "That's perfectly fine. I respect your decision.", "No problem at all. Thank you for being honest with me."];
    await agentSpeak(responses[Math.floor(Math.random() * responses.length)], toast, 'empathy');
    await delay(1500);
    await agentSpeak("Is there anything else I can help you with today, or would you prefer to end our conversation here?", toast, 'question');
    return false;
}

// ─────────────────────────────────────────────────────────────
// FER
// ─────────────────────────────────────────────────────────────
const handleEmotionDetected = (sortedEmotionsTuples) => {
    topEmotionTuple = sortedEmotionsTuples[0];
    lastEmotionTime = topEmotionTuple[2];
    if (captureEmotionTrigger === true) capturedEmotionsList.push(topEmotionTuple);
};

function determineStressLevel(score) {
    if (score <= 5) return { level: "low", category: "Low Stress", description: "" };
    if (score <= 10) return { level: "moderate", category: "Moderate Stress", description: "" };
    return { level: "high", category: "High Stress", description: "" };
}

// ─────────────────────────────────────────────────────────────
// MICROPHONE INDICATOR
// ─────────────────────────────────────────────────────────────
function createMicrophoneIndicator() {
    const existingIndicator = document.getElementById("microphoneIndicator");
    if (existingIndicator) existingIndicator.remove();

    const indicator = document.createElement("div");
    indicator.id = "microphoneIndicator";
    indicator.innerHTML = `
        <div class="mic-container">
            <div class="flat-mic-icon">
                <svg width="40" height="40" viewBox="0 0 24 24" fill="currentColor">
                    <g transform="translate(12,12)">
                        <path d="M0-10c1.1 0 2 .9 2 2v6c0 1.1-.9 2-2 2s-2-.9-2-2v-6c0-1.1.9-2 2-2z"/>
                        <path d="M7-2v2c0 3.87-3.13 7-7 7s-7-3.13-7-7v-2h2v2c0 2.76 2.24 5 5 5s5-2.24 5-5v-2h2z"/>
                        <path d="M-1 8h2v2h-2z"/>
                        <path d="M-3 10h6v2h-6z"/>
                    </g>
                </svg>
            </div>
            <div class="pulse-ring"></div>
        </div>
    `;
    indicator.style.cssText = `
        position: fixed; bottom: 20px;
        left: calc(50% + 320px);
        width: 80px; height: 80px;
        z-index: 10000; display: block; opacity: 1;
        transition: all 0.3s ease;
    `;
    if (!document.getElementById('micIndicatorStyles')) {
        const style = document.createElement('style');
        style.id = 'micIndicatorStyles';
        style.textContent = `
            .mic-container { position: relative; width: 80px; height: 80px; display: flex; align-items: center; justify-content: center; }
            .flat-mic-icon { display: flex; align-items: center; justify-content: center; width: 80px; height: 80px; position: relative; z-index: 2; transition: all 0.3s ease; color: #FFFFFF; }
            .flat-mic-icon svg { width: 40px; height: 40px; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.3)); transform: translate(-3px, -3px); }
            .pulse-ring { position: absolute; top: 50%; left: 50%; transform: translate(calc(-50% - 5px), calc(-50% - 3px)); width: 80px; height: 80px; border: 3px solid rgba(58, 116, 145, 0.8); border-radius: 50%; background: rgba(58, 116, 145, 0.15); opacity: 0; }
            .mic-indicator-active { background: rgba(17, 160, 69, 0.9) !important; box-shadow: 0 0 20px rgba(48, 194, 102, 0.5) !important; }
            .mic-indicator-active .pulse-ring { animation: pulse 1.5s infinite !important; opacity: 1 !important; }
            .mic-indicator-inactive { background: rgba(128, 128, 128, 0.7) !important; box-shadow: 0 0 10px rgba(0, 0, 0, 0.3) !important; }
            .mic-indicator-inactive .flat-mic-icon { opacity: 0.5; color: #999999; }
            @keyframes pulse { 0% { transform: translate(-50%,-50%) scale(1); opacity: 1; } 50% { transform: translate(-50%,-50%) scale(1.2); opacity: 0.7; } 100% { transform: translate(-50%,-50%) scale(1.4); opacity: 0; } }
            @keyframes micBounce { 0%,20%,50%,80%,100% { transform: translateY(0); } 40% { transform: translateY(-10px); } 60% { transform: translateY(-5px); } }
            .mic-indicator-active .flat-mic-icon { animation: micBounce 2s infinite; transform: scale(1.1); color: #FFFFFF; }
        `;
        document.head.appendChild(style);
    }
    indicator.style.background = 'rgba(128, 128, 128, 0.7)';
    indicator.style.borderRadius = '50%';
    indicator.style.border = '3px solid rgba(204, 204, 204, 0.8)';
    indicator.style.backdropFilter = 'blur(10px)';
    indicator.style.webkitBackdropFilter = 'blur(6px)';
    document.body.appendChild(indicator);
    microphoneIndicatorElement = indicator;
    return indicator;
}

// ─────────────────────────────────────────────────────────────
// HEAD MOVEMENT FUNCTIONS
// These use delay() which is pause-aware — they'll automatically
// pause mid-nod when isPaused is set.
// ─────────────────────────────────────────────────────────────
async function quickAgreementNod() {
    animationManager.applyAUChange("54", 20, 0, "", 2, "quick_nod_down");
    await delay(400);
    animationManager.applyAUChange("54", 0, 0, "", 2, "quick_nod_up");
    await delay(300);
}

async function slowUnderstandingNod() {
    animationManager.applyAUChange("54", 25, 0, "", 3, "deep_nod_down");
    await delay(1000);
    animationManager.applyAUChange("54", 0, 0, "", 3.5, "deep_nod_up");
    await delay(800);
}

async function doubleNod() {
    animationManager.applyAUChange("54", 18, 0, "", 2, "double_nod_1_down");
    await delay(350);
    animationManager.applyAUChange("54", 0, 0, "", 2, "double_nod_1_up");
    await delay(250);
    animationManager.applyAUChange("54", 15, 0, "", 2, "double_nod_2_down");
    await delay(300);
    animationManager.applyAUChange("54", 0, 0, "", 2, "double_nod_2_up");
    await delay(400);
}

async function thinkingNod() {
    animationManager.applyAUChange("54", 12, 0, "", 4, "thinking_nod_down");
    await delay(1200);
    animationManager.applyAUChange("54", 0, 0, "", 4, "thinking_nod_up");
    await delay(800);
}

// ─────────────────────────────────────────────────────────────
// FACIAL EXPRESSIONS
// NOTE: No isPaused guards here — these are called from within
// agentSpeak which already awaits waitIfPaused(). AnimationManager
// itself has the gate on applyAUChange. 
// ─────────────────────────────────────────────────────────────
function setConcernedExpression(intensity = 0.6, duration = 2000) {
    let data = [
        { "id": "1",  "intensity": intensity * 0.8, "duration": duration * 0.6, "explanation": "concerned_brow_raise" },
        { "id": "4",  "intensity": intensity * 0.5, "duration": duration * 0.7, "explanation": "concerned_brow_lower" },
        { "id": "12", "intensity": intensity * 0.2, "duration": duration,       "explanation": "concerned_gentle_smile" },
        { "id": "11", "intensity": intensity * 0.3, "duration": duration,       "explanation": "concerned_soft_eyes" }
    ];
    setFace(data);
    setTimeout(() => {
        if (isPaused) return;
        const tilt = Math.random() > 0.5 ? -8 : 8;
        animationManager.applyAUChange("55", tilt, 0, "", 3, "concerned_head_tilt");
    }, 300);
    setTimeout(() => {
        if (isPaused) return;
        animationManager.applyAUChange("55", 0, 0, "", 2.5, "concerned_tilt_reset");
        setHappyBaseline();
    }, duration);
}

async function assessResponseStressLevel(userResponse) {
    const high = ['overwhelmed','panic','anxiety','depressed','hopeless','desperate','breaking down','falling apart','can\'t cope','too much','exhausted','burned out','stressed out','freaking out','losing it','terrible','awful','horrible','devastating','crushing','unbearable','every day','all the time','constantly','always','non-stop'];
    const medium = ['stressed','worried','concerned','upset','frustrated','difficult','challenging','hard','tough','struggling','pressure','burden','weight','heavy','demanding'];
    if (!userResponse || typeof userResponse !== 'string') return 'low';
    const lower = userResponse.toLowerCase();
    if (high.some(w => lower.includes(w))) return 'high';
    if (medium.some(w => lower.includes(w))) return 'medium';
    return 'low';
}

// ─────────────────────────────────────────────────────────────
// SPEECH FUNCTIONS
// agentSpeak / agentSpeakWithTextDetection both start with
// await waitIfPaused() — this is the only gate needed.
// Hand gesture setTimeouts also guard with isPaused.
// ─────────────────────────────────────────────────────────────
async function agentSpeak(text, toast, context = 'neutral', userEmotion = 'neutral', toastNotificationTrigger = false, updateBottomBox = true, keepMicVisible = false) {
    await waitIfPaused();

    const debugKeywords = ['scenario','validation','acceptable response','step 1','step 5','user1','user2','user3','llm match','detailed check','frequency extraction','prompt:','response:','unclear','brief','acknowledge','eliminate','dismissive','from step','consider the statement'];
    if (debugKeywords.some(keyword => text.toLowerCase().includes(keyword))) return;

    if (context === 'concerned') {
        setConcernedExpression(0.7, 3000);
    } else {
        setHappyBaseline();
    }

    // Track which gesture context is active so resume can re-fire it
    activeGestureContext = context;

    // Trigger hand gesture shortly after speech starts
    setTimeout(() => {
        if (isPaused) return;
        if (window.handGestureManager) {
            if (context === 'greeting') {
                window.handGestureManager.playTwoHandsTalking();
            } else {
                window.handGestureManager.playRightHandTalking();
            }
        }
    }, 400);

    if (!keepMicVisible) hideMicrophoneIndicator();

    speechManager.initSynthesizer();
    const synthesize_result = await speechManager.synthesizeSpeech(text);

    if (updateBottomBox) {
        bottomBoxText = text;
        updateBottomBoxText();
    }

    if (toastNotificationTrigger) {
        toast({ title: 'eEVA Response', description: text, status: 'info', duration: 0, isClosable: false });
    }

    const delayTime = synthesize_result.audioDuration / 10000;
    if (delayTime > 4000) addNaturalMovementsDuringSpeech(delayTime, context);

    try {
        await delay(delayTime);
    } catch (error) {
        if (error.message !== 'Delay aborted') console.error('Error during TTS delay:', error);
    }
    // Clear context — speech is done, no gesture to re-fire on a future resume
    activeGestureContext = null;
}

function addNaturalMovementsDuringSpeech(speechDuration, context) {
    if (naturalMovementInterval) clearInterval(naturalMovementInterval);
    naturalMovementInterval = setInterval(() => {
        if (isPaused) return;
        if (Math.random() > 0.7) {
            addMicroExpressions();
        } else {
            const r = Math.random();
            if (r > 0.8) {
                animationManager.applyAUChange("54", 5, 0, "", 1, "micro_speech_nod");
                setTimeout(() => { if (!isPaused) animationManager.applyAUChange("54", 0, 0, "", 1, "micro_speech_nod_reset"); }, 200);
            } else if (r > 0.6) {
                const tilt = Math.random() > 0.5 ? 3 : -3;
                animationManager.applyAUChange("55", tilt, 0, "", 1.5, "micro_speech_tilt");
                setTimeout(() => { if (!isPaused) animationManager.applyAUChange("55", 0, 0, "", 1.5, "micro_speech_tilt_reset"); }, 1000);
            }
        }
    }, 2500 + Math.random() * 2000);
    setTimeout(() => {
        clearInterval(naturalMovementInterval);
        naturalMovementInterval = null;
    }, speechDuration);
}

async function captureUserResponseAzure(toast, toastNotificationTrigger = false, isOpenEnded = false, isConfirmation = false) {
    await waitIfPaused();
    try {
        const timeoutSettings = {
            openEnded:    { initialSilence: 8000,  maxDuration: 25000, endSilence: 2500 },
            quickResponse:{ initialSilence: 6000,  maxDuration: 15000, endSilence: 2000 },
            confirmation: { initialSilence: 5000,  maxDuration: 10000, endSilence: 1000 }
        };
        let settings = isConfirmation ? timeoutSettings.confirmation : isOpenEnded ? timeoutSettings.openEnded : timeoutSettings.quickResponse;

        if (skipLeaningForCurrentCapture) {
            showMicrophoneIndicator();
            if (microphoneIndicatorElement) { microphoneIndicatorElement.className = 'mic-indicator-active'; microphoneIndicatorActive = true; }
        } else {
            showMicrophoneIndicator();
            activateMicrophoneIndicator();
        }

        if (toastNotificationTrigger) {
            const message = isConfirmation ? 'Say yes or no...' : isOpenEnded ? 'Listening for your response... take your time' : 'Listening for your selection...';
            toast({ title: 'eEVA Response', description: message, status: 'success', duration: 0, isClosable: false });
        }

        const onSpeechDetected = () => { console.log('User started speaking'); };
        const speechResult = await Promise.race([
            speechManager.recognizeSpeechUntilSilence(settings, onSpeechDetected),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Overall capture timeout')), settings.maxDuration + 5000))
        ]);

        if (skipLeaningForCurrentCapture) {
            if (microphoneIndicatorElement) { microphoneIndicatorElement.className = 'mic-indicator-inactive'; microphoneIndicatorActive = false; }
            skipLeaningForCurrentCapture = false;
        } else {
            deactivateMicrophoneIndicator();
        }

        if (speechResult && speechResult.text && speechResult.text.trim().length > 0) {
            setTimeout(async () => { await slowUnderstandingNod(); }, 500);
        }

        if (toastNotificationTrigger) {
            toast({ title: 'eEVA Response', description: speechResult && speechResult.text ? 'Captured your response' : 'No response captured - will retry', status: speechResult && speechResult.text ? 'success' : 'warning', duration: 0, isClosable: false });
        }
        return speechResult;

    } catch (error) {
        console.error("Error during speech recognition:", error.message);
        skipLeaningForCurrentCapture = false;
        if (microphoneIndicatorElement) { microphoneIndicatorElement.className = 'mic-indicator-inactive'; microphoneIndicatorActive = false; }
        if (!skipLeaningForCurrentCapture) deactivateMicrophoneIndicator();
        if (toastNotificationTrigger) toast({ title: "Error", description: "Speech recognition failed. Trying again...", status: "error", duration: 0, isClosable: true });
        return { text: "", timestamp: Date.now() };
    }
}

function setHappyBaseline() {
    setFace([
        { "id": "12", "intensity": 0.6, "duration": 1000, "explanation": "baseline_smile" },
        { "id": "11", "intensity": 0.4, "duration": 1000, "explanation": "baseline_eye_warmth" }
    ]);
}

async function addMicroExpressions() {
    if (Math.random() > 0.7) {
        setFace([{ "id": "1", "intensity": 0.3, "duration": 600, "explanation": "micro_eyebrow_raise" }]);
        setTimeout(() => {
            if (!isPaused) setFace([{ "id": "1", "intensity": 0, "duration": 400, "explanation": "reset_eyebrow" }]);
        }, 1200);
    }
    if (Math.random() > 0.8) {
        setFace([{ "id": "12", "intensity": 0.4, "duration": 400, "explanation": "micro_smile" }, { "id": "11", "intensity": 0.15, "duration": 400, "explanation": "micro_eye_expression" }]);
        setTimeout(() => { if (!isPaused) setHappyBaseline(); }, 800);
    }
    if (Math.random() > 0.8) {
        animationManager.applyAUChange("55", Math.random() > 0.5 ? 8 : -8, 0, "", 2, "micro_head_tilt");
        setTimeout(() => { if (!isPaused) animationManager.applyAUChange("55", 0, 0, "", 2.5, "reset_head_tilt"); }, 2000);
    }
}

function showMicrophoneIndicator() {
    if (!microphoneIndicatorElement) createMicrophoneIndicator();
    if (microphoneIndicatorElement) { microphoneIndicatorElement.style.display = 'block'; microphoneIndicatorElement.style.opacity = '1'; }
}

function hideMicrophoneIndicator() {
    if (microphoneIndicatorElement) {
        microphoneIndicatorElement.style.opacity = '0';
        setTimeout(() => { if (microphoneIndicatorElement) microphoneIndicatorElement.style.display = 'none'; }, 300);
        leanBack();
    }
}

function activateMicrophoneIndicator() {
    if (!microphoneIndicatorElement) createMicrophoneIndicator();
    if (microphoneIndicatorElement) {
        microphoneIndicatorElement.className = 'mic-indicator-active';
        microphoneIndicatorActive = true;
        showMicrophoneIndicator();
        if (!skipLeaningForCurrentCapture) leanForward();
    }
}

function deactivateMicrophoneIndicator() {
    if (microphoneIndicatorElement) {
        microphoneIndicatorElement.className = 'mic-indicator-inactive';
        microphoneIndicatorActive = false;
        leanBack();
    }
}

function removeMicrophoneIndicator() {
    if (microphoneIndicatorElement) {
        microphoneIndicatorElement.remove();
        microphoneIndicatorElement = null;
        microphoneIndicatorActive = false;
        leanBack();
    }
}

// ─────────────────────────────────────────────────────────────
// GESTURE MANAGEMENT
// ─────────────────────────────────────────────────────────────
async function headNodAffirmation() {
    animationManager.applyAUChange("54", 15, 0, "", 4, "subtle_nod_down");
    await delay(800);
    animationManager.applyAUChange("54", 0, 0, "", 3.5, "subtle_nod_up");
    await delay(600);
}

// ─────────────────────────────────────────────────────────────
// BLINKING
// Guard: check isPaused inside the callback — the timer itself
// keeps running but skips the actual call when paused.
// ─────────────────────────────────────────────────────────────
function startBlinking(animationManager) {
    if (blinkInterval) clearTimeout(blinkInterval);
    const scheduleNextBlink = () => {
        const randomDelay = 3000 + Math.random() * 9000;
        blinkInterval = setTimeout(() => {
            if (!isPaused) {
                animationManager.scheduleChange("45", 200, 10, 0);
                setTimeout(() => { if (!isPaused) animationManager.scheduleChange("45", 0, 10, 0); }, 600);
            }
            scheduleNextBlink();
        }, randomDelay);
    };
    scheduleNextBlink();
}

// ─────────────────────────────────────────────────────────────
// DATA MANAGEMENT
// ─────────────────────────────────────────────────────────────
function generateLogID() { return crypto.randomUUID(); }

function convertToDateTimeString(timestamp) {
    return new Date(timestamp).toLocaleString('en-US', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function initDataCapture() {
    conversation_log = {
        "id": generateLogID(),
        "datetime": convertToDateTimeString(Date.now()),
        "user_data": {},
        "transcript": { 'introduction': '', 'questionnaires': [] }
    };
}

function getLatestFacialEmotionTuple(speech_response_timestamp) {
    let closestEmotion = null, closestTimestampDiff = Infinity;
    for (const tuple of capturedEmotionsList) {
        const diff = Math.abs(tuple[2] - speech_response_timestamp);
        if (diff < closestTimestampDiff) { closestTimestampDiff = diff; closestEmotion = tuple; }
    }
    return closestEmotion;
}

async function llmMatchResponse(user_response, valid_user_responses) {
    const llm_prompt = `User said: "${user_response}". Which option does this match? Options: ${valid_user_responses.join(', ')}. Respond with only the exact option name, nothing else.`;
    try {
        if (!openai_client) return null;
        const completion = await openai_client.chat.completions.create({ model: llm_model_name, messages: [{ role: 'user', content: llm_prompt }], max_tokens: 50, temperature: 0 });
        const resp = completion.choices[0].message.content.trim();
        for (let i = 0; i < valid_user_responses.length; i++) {
            if (resp.toLowerCase().includes(valid_user_responses[i].toLowerCase())) return i;
        }
        return null;
    } catch (error) { return null; }
}

function saveJSON(json_dict) {
    const blob = new Blob([JSON.stringify(json_dict)], { type: "application/json" });
    const link = document.createElement('a');
    link.download = 'conversation_data.json';
    link.href = window.URL.createObjectURL(blob);
    link.click();
}

function initAzure(animationManager, settings) {
    if (settings.azure_api_key && typeof settings.azure_api_key === 'string') {
        speechManager = new SpeechManager(animationManager, settings.azure_api_key, 'eastus');
    } else {
        speechManager = new SpeechManager(animationManager, settings.azure_api_key.default, 'eastus');
    }
}

function setFace(au_data) {
    au_data.forEach(({ id, intensity, duration, explanation = "" }) => {
        animationManager.scheduleChange(id, intensity * 90, duration, 0, explanation);
    });
}

// ─────────────────────────────────────────────────────────────
// UI FUNCTIONS
// ─────────────────────────────────────────────────────────────
function createBottomBox() {
    const existingBox = document.getElementById("bottomBox");
    if (existingBox) existingBox.remove();
    const box = document.createElement("div");
    box.id = "bottomBox";
    box.style.cssText = `
        position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%);
        width: 80%; max-width: 600px;
        background-color: rgba(51, 51, 51, 0.6); color: #ffffff;
        padding: 15px 20px; text-align: center; z-index: 10000;
        font-size: 18px; font-weight: 500; border-radius: 12px;
        border: 2px solid rgba(50, 50, 50, 0.7);
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
        font-family: Arial, sans-serif; display: block;
        visibility: visible; opacity: 1; transition: opacity 0.3s ease;
        backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(6px);
    `;
    document.body.appendChild(box);
    box.offsetHeight;
    return box;
}

function updateBottomBoxText() {
    let box = document.getElementById("bottomBox");
    if (!box) box = createBottomBox();
    if (box) {
        if (bottomBoxText.trim() === "") {
            box.innerHTML = ""; box.style.opacity = "0"; box.style.visibility = "hidden";
        } else {
            box.innerHTML = bottomBoxText; box.style.opacity = "1"; box.style.visibility = "visible";
        }
        box.offsetHeight;
    }
}

function showOptionsInBottomBoxWithInstructions(options = ["Never", "Almost Never", "Sometimes", "Fairly Often", "Very Often"], questionText = "How often in the last month have you had this feeling?") {
    const questionColor = "#FFFFFF", optionsColor = "#FFFFFF";
    bottomBoxText = `<div style="margin-bottom: 15px; font-size: 18px; color: ${questionColor};">${questionText}</div><div style="font-size: 20px; color: ${optionsColor};">${options.join(' | ')}</div>`;
    updateBottomBoxText();
}

// ─────────────────────────────────────────────────────────────
// LLM HELPERS
// ─────────────────────────────────────────────────────────────
async function llmPrompt(user_prompt, clean_response_trigger = false, system_prompt = null) {
    if (!openai_client) return "Error: OpenAI not configured";
    try {
        const messages = [];
        if (system_prompt) messages.push({ role: 'system', content: system_prompt });
        messages.push({ role: 'user', content: user_prompt });

        const completion = await openai_client.chat.completions.create({
            model: llm_model_name,
            messages,
            max_tokens: 150,
            temperature: 0   // fixed at 0 for consistency across both conditions
        });
        let resp = completion.choices[0].message.content;
        if (clean_response_trigger) resp = cleanResponse(resp);
        return resp;
    } catch (error) { return "Error: Failed to get LLM response"; }
}

function cleanResponse(response) {
    return response.replace(/[^\w\s]|_/g, "").replace(/\s+/g, " ").toLowerCase();
}

async function generateQuickAcknowledgment() {
    const acks = ["I see.", "Okay.", "I understand.", "Thank you.", "I hear you.", "That makes sense."];
    return acks[Math.floor(Math.random() * acks.length)];
}

async function generateEmpathicReflection(userResponse) {
    const systemPrompts = {
        low: `You are a professional healthcare assistant. Respond factually and briefly. Minimal emotional language. Acknowledge what was said without amplifying feelings.`,
        medium: `You are a warm healthcare assistant. Reflect empathetically on what the user shared. Be genuine and brief.`,
        high: `You are a deeply empathetic healthcare assistant. Respond with rich emotional validation. Make the user feel deeply heard and understood. Use warm, expressive language.`
    };

    const userPrompts = {
        low: `The user shared: "${userResponse}"
Provide a brief, professional acknowledgment (1 sentence). Keep it factual and calm. Do not ask questions. Do not use strong emotional language. Only the response:`,
        medium: `The user just shared: "${userResponse}"

Be empathetic and reflect on what they said in 1-2 sentences maximum. 

Rules:
- Be warm and understanding
- Acknowledge their experience 
- Do NOT ask questions
- Do NOT use examples from other contexts
- Only reference what THEY actually mentioned
- Keep it brief and genuine

Response:`,
        high: `The user shared: "${userResponse}"
Respond with deep, genuine empathy in 1-2 sentences. Validate their emotional experience fully. Use warm, personal language that makes them feel truly heard. Reference specifically what they mentioned. Do not ask questions. Only the response:`
    };

    const level = empathyLevel || 'medium';
    const fallbacks = {
        low: "I understand.",
        medium: "That sounds like it's been difficult for you.",
        high: "It sounds like you've been carrying a lot — thank you for sharing that with me."
    };

    try {
        let empathy = await llmPrompt(userPrompts[level], false, systemPrompts[level]);
        empathy = empathy.trim();
        if (empathy.toLowerCase().includes('response:') || empathy.toLowerCase().includes('the user') || empathy.toLowerCase().includes('generate')) {
            return fallbacks[level];
        }
        const sentences = empathy.split(/[.!?]+/).filter(s => s.trim().length > 0);
        if (sentences.length > 2) empathy = sentences.slice(0, 2).join('. ') + '.';
        return empathy;
    } catch (error) { return fallbacks[level]; }
}

function simpleWordMatch(userResponse, validResponses) {
    if (!userResponse || typeof userResponse !== 'string') return null;
    const clean = userResponse.toLowerCase().trim();
    if (!clean) return null;
    for (let i = 0; i < validResponses.length; i++) {
        if (clean === validResponses[i].toLowerCase()) return i;
    }
    if (clean.includes('never') && !clean.includes('almost')) return 0;
    if (clean.includes('almost never') || clean.includes('almost')) return 1;
    if (clean.includes('sometimes')) return 2;
    if (clean.includes('fairly often') || clean.includes('fairly')) return 3;
    if (clean.includes('very often') || (clean.includes('very') && clean.includes('often'))) return 4;
    if (clean.includes('often') && !clean.includes('very') && !clean.includes('fairly')) return 3;
    return null;
}

function enableFER(animationManager, settings, root) {
    stopVideoRef = React.createRef();
    root.render(
        <FaceDetection
            animationManager={animationManager}
            settings={settings}
            onEmotionDetected={handleEmotionDetected}
            stopVideoRef={stopVideoRef}
        />
    );
}

function stopFER() {
    if (stopVideoRef && stopVideoRef.current) stopVideoRef.current();
    if (root) { root.unmount(); root = null; }
}

// ─────────────────────────────────────────────────────────────
// DELAY — pause-aware sleep
// Polls in 100ms chunks so a pause mid-delay is noticed fast.
// ─────────────────────────────────────────────────────────────
async function delay(ms) {
    await waitIfPaused();
    const chunk = 100;
    let elapsed = 0;
    while (elapsed < ms) {
        if (isPaused) await waitIfPaused();
        const step = Math.min(chunk, ms - elapsed);
        await new Promise(resolve => setTimeout(resolve, step));
        elapsed += step;
    }
    await waitIfPaused();
}

function interpretMCAnswer(selectedOption, questionIndex) {
    const map = { "Never": "never experienced this", "Almost never": "rarely experienced this", "Sometimes": "sometimes experienced this", "Fairly often": "frequently experienced this", "Very often": "very often experienced this" };
    return map[selectedOption] || selectedOption.toLowerCase();
}

// ─────────────────────────────────────────────────────────────
// STRESS REPORTING
// ─────────────────────────────────────────────────────────────
async function provideStressInterpretation(score, toast) {
    const stressAnalysis = determineStressLevel(score);
    const recommendations = generateStressRecommendations(stressAnalysis.level, score);
    await agentSpeak(`Thank you for sharing your thoughts and feelings.`, toast, false);
    await delay(1500);
    const levelText = stressAnalysis.level === "low" ? "low" : stressAnalysis.level === "moderate" ? "medium" : "high";
    await agentSpeak(`Your total perceived stress score is ${score} out of 16, which indicates a ${levelText} level.`, toast, false);
    await delay(2000);
    await agentSpeak(`Please remember that your scores do not reflect any particular diagnosis or course of treatment. They are meant as a tool to help assess your level of perceived stress.`, toast, false);
    await delay(2000);
    await agentSpeak(`If you have concerns about your well being, you may talk to one of the specialists at the FIU's Counseling & Psychological Services, or CAPS, by calling 305-348-2277.`, toast, false);
    await delay(2000);
    await agentSpeak(`You might also want to try some stress management techniques such as meditation, yoga or deep breathing.`, toast, false);
    await delay(2000);
    await agentSpeak(`Nice talking to you.`, toast, false);
    return { stressAnalysis, recommendations, detailedReport: generateDetailedStressReport(score, stressAnalysis, recommendations) };
}

function generateStressRecommendations(stressLevel, score) {
    const recommendations = {
        low: { message: "Great news! Your stress levels are in a healthy range.", suggestions: ["Continue with your current stress management strategies", "Maintain regular exercise and healthy sleep habits", "Consider mindfulness or meditation practices"], resources: ["Continue regular self-care routines", "Maintain work-life balance"] },
        moderate: { message: "You're experiencing stress levels that deserve attention.", suggestions: ["Consider incorporating stress reduction techniques", "Practice deep breathing exercises daily", "Ensure adequate sleep (7-9 hours per night)", "Try regular physical activity"], resources: ["Stress management workshops", "Mindfulness apps", "Consider counseling"] },
        high: { message: "Your stress levels would benefit from professional support.", suggestions: ["Strongly recommend speaking with a mental health professional", "Consider counseling or therapy", "Practice immediate stress relief techniques", "Prioritize self-care and set boundaries"], resources: ["Contact healthcare provider", "Crisis hotlines: 988", "Community mental health centers"], urgentNote: "If you're having thoughts of self-harm, please reach out for immediate help by calling 988." }
    };
    return recommendations[stressLevel] || recommendations.moderate;
}

function generateDetailedStressReport(score, stressAnalysis, recommendations) {
    return {
        score, maxScore: 40, stressLevel: stressAnalysis.level, category: stressAnalysis.category,
        description: stressAnalysis.description, percentile: Math.round((score / 40) * 100),
        interpretation: { severity: stressAnalysis.level, actionRequired: stressAnalysis.level === "low" ? "maintenance" : stressAnalysis.level === "moderate" ? "intervention" : "professional_help", riskLevel: stressAnalysis.level === "high" ? "elevated" : "manageable" },
        recommendations: { immediate: recommendations.suggestions.slice(0, 3), resources: recommendations.resources, urgentAction: stressAnalysis.level === "high" ? "Seek professional help" : null },
        timestamp: new Date().toISOString(), followUpRecommended: stressAnalysis.level !== "low"
    };
}

// ─────────────────────────────────────────────────────────────
// ANSWER CHANGE HANDLING
// ─────────────────────────────────────────────────────────────
function parseRejectionWithNewAnswer(user_response, valid_responses) {
    if (!user_response || typeof user_response !== 'string') return null;
    const clean = user_response.toLowerCase().trim();
    const rejectWords = ['no','nope','not','wrong','incorrect','actually','not really','not quite','change','different','wait','hold on','let me','i meant','i mean'];
    if (!rejectWords.some(w => clean.includes(w))) return null;
    for (let i = 0; i < valid_responses.length; i++) {
        if (clean.includes(valid_responses[i].toLowerCase())) return { isRejection: true, newFrequencyIndex: i, newFrequency: valid_responses[i], originalResponse: user_response };
    }
    if (clean.includes('never') && !clean.includes('almost')) return { isRejection: true, newFrequencyIndex: 0, newFrequency: 'Never', originalResponse: user_response };
    if (clean.includes('almost never') || clean.includes('almost')) return { isRejection: true, newFrequencyIndex: 1, newFrequency: 'Almost never', originalResponse: user_response };
    if (clean.includes('sometimes')) return { isRejection: true, newFrequencyIndex: 2, newFrequency: 'Sometimes', originalResponse: user_response };
    if (clean.includes('fairly often') || clean.includes('fairly')) return { isRejection: true, newFrequencyIndex: 3, newFrequency: 'Fairly often', originalResponse: user_response };
    if (clean.includes('very often') || (clean.includes('very') && clean.includes('often'))) return { isRejection: true, newFrequencyIndex: 4, newFrequency: 'Very often', originalResponse: user_response };
    if (clean.includes('often') && !clean.includes('very') && !clean.includes('fairly')) return { isRejection: true, newFrequencyIndex: 3, newFrequency: 'Fairly often', originalResponse: user_response };
    return { isRejection: true, newFrequencyIndex: null, newFrequency: null, originalResponse: user_response };
}

function enhancedCheckUserConfirmationWithInlineAnswer(user_response, valid_responses) {
    if (!user_response || typeof user_response !== 'string') return { isConfirmed: false, hasInlineAnswer: false };
    const clean = user_response.toLowerCase().trim();
    const rejectionResult = parseRejectionWithNewAnswer(user_response, valid_responses);
    if (rejectionResult && rejectionResult.isRejection) {
        if (rejectionResult.newFrequencyIndex !== null) return { isConfirmed: false, hasInlineAnswer: true, newFrequencyIndex: rejectionResult.newFrequencyIndex, newFrequency: rejectionResult.newFrequency };
        return { isConfirmed: false, hasInlineAnswer: false };
    }
    const confirmWords = ['yes','yeah','yep','yup','correct','right','exactly','that\'s right','thats right','sure','ok','okay','definitely','absolutely','indeed','affirmative','confirm','uh huh','mm hmm','true','accurate'];
    if (confirmWords.some(w => clean.includes(w))) return { isConfirmed: true, hasInlineAnswer: false };
    return { isConfirmed: true, hasInlineAnswer: false };
}

// ─────────────────────────────────────────────────────────────
// HAND GESTURE MANAGER
// playGesture is the ONLY place that sends to Unity.
// Guard it with isPaused — that's all that's needed.
// ─────────────────────────────────────────────────────────────
class CharAnimsHandGestureManager {
    constructor() {
        this.gameObjectName = 'Character_and_light';
        this.activeGestures = new Set();
        this.gestureTimeouts = new Map();
        this.isCurrentlyLeaning = false;
        this.lastRightHandGestureTime = 0;
        this.minimumRightHandInterval = 10000;
        this.rightHandGestureChance = 0.2;
        this.rightHandCount = 0;
        this.maxRightHandPerMinute = 2;
        this.twoHandGesturesAlwaysPlay = true;
    }

    shouldPlayRightHandGesture() {
        const now = Date.now();
        if (now - this.lastRightHandGestureTime < this.minimumRightHandInterval) return false;
        if (this.rightHandCount >= this.maxRightHandPerMinute) return false;
        if (Math.random() > this.rightHandGestureChance) return false;
        return true;
    }

    shouldPlayTwoHandGesture() { return true; }

    playGesture(gestureName) {
        try {
            // KEY GUARD: don't send to Unity while paused
            if (isPaused) return false;
            if (window.engine && window.engine.gameInstance && window.engine.gameInstance.SendMessage) {
                window.engine.gameInstance.SendMessage(this.gameObjectName, 'LaunchCharAnims', gestureName);
                if (gestureName === 'RHandTalk2') {
                    this.lastRightHandGestureTime = Date.now();
                    this.rightHandCount++;
                    setTimeout(() => { this.rightHandCount = Math.max(0, this.rightHandCount - 1); }, 60000);
                }
                this.activeGestures.add(gestureName);
                if (gestureName === 'Leaning' || gestureName === 'LeaningRHand') this.isCurrentlyLeaning = true;
                const duration = this.getGestureDuration(gestureName);
                const timeoutId = setTimeout(() => {
                    this.activeGestures.delete(gestureName);
                    this.gestureTimeouts.delete(gestureName);
                    if (gestureName === 'Leaning' || gestureName === 'LeaningRHand') this.isCurrentlyLeaning = false;
                }, duration);
                this.gestureTimeouts.set(gestureName, timeoutId);
                return true;
            }
            return false;
        } catch (error) { console.error(`Gesture failed: ${error.message}`); return false; }
    }

    getGestureDuration(gestureName) {
        return { 'RHandTalk2': 3000, '2HandsTalk1': 3000, '2HandsTalk2': 3000, 'Leaning': 8000, 'LeaningRHand': 8000 }[gestureName] || 3000;
    }

    playRightHandTalking() {
        if (!this.shouldPlayRightHandGesture()) return false;
        return this.playGesture('RHandTalk2');
    }

    playTwoHandsTalking() {
        if (!this.shouldPlayTwoHandGesture()) return false;
        return this.playGesture('2HandsTalk1');
    }

    playTwoHandsTalk2() {
        if (!this.shouldPlayTwoHandGesture()) return false;
        return this.playGesture('2HandsTalk2');
    }

    playLeaningGesture() { return this.playGesture('Leaning'); }
    playLeaningRightHand() { return this.playGesture('LeaningRHand'); }
    playLeaningWithContext(includeHand = false) { return includeHand ? this.playLeaningRightHand() : this.playLeaningGesture(); }

    playContextualGesture(context) {
        switch(context) {
            case 'question': case 'curious':   return this.playLeaningWithContext(false);
            case 'empathy': case 'concerned':   return this.playLeaningWithContext(false);
            case 'greeting':                    return this.playTwoHandsTalk2();
            case 'explanation':                 return this.playTwoHandsTalk2();
            case 'emphasis':                    return this.playTwoHandsTalking();
            case 'description': case 'neutral': return this.playRightHandTalking();
            case 'listening': case 'thinking':  default: return false;
        }
    }

    setRightHandFrequency(chance) { this.rightHandGestureChance = Math.max(0, Math.min(1, chance)); }
    setRightHandInterval(milliseconds) { this.minimumRightHandInterval = milliseconds; }
    setMaxRightHandPerMinute(count) { this.maxRightHandPerMinute = count; }
    forceGesture(gestureName) { return this.playGesture(gestureName); }
    playVariedNeutralGesture() { return this.playRightHandTalking(); }

    stopAllGestures() {
        for (const timeoutId of this.gestureTimeouts.values()) clearTimeout(timeoutId);
        this.gestureTimeouts.clear();
        this.activeGestures.clear();
        this.isCurrentlyLeaning = false;
    }

    getStatus() {
        return {
            gameObjectName: this.gameObjectName,
            activeGestures: Array.from(this.activeGestures),
            isCurrentlyLeaning: this.isCurrentlyLeaning,
            unityAvailable: !!(window.engine && window.engine.gameInstance && window.engine.gameInstance.SendMessage)
        };
    }

    setGameObjectName(name) { this.gameObjectName = name; }
}

window.setRightHandFrequency = (percentage) => { if (window.handGestureManager) window.handGestureManager.setRightHandFrequency(percentage / 100); };
window.setRightHandInterval = (seconds) => { if (window.handGestureManager) window.handGestureManager.setRightHandInterval(seconds * 1000); };
window.setMaxRightHandPerMinute = (count) => { if (window.handGestureManager) window.handGestureManager.setMaxRightHandPerMinute(count); };

window.handGestureManager = new CharAnimsHandGestureManager();

// ─────────────────────────────────────────────────────────────
// agentSpeakWithTextDetection
// ─────────────────────────────────────────────────────────────
async function agentSpeakWithTextDetection(text, toast, context = 'neutral', userEmotion = 'neutral', toastNotificationTrigger = false, updateBottomBox = true, keepMicVisible = false) {
    await waitIfPaused();

    const debugKeywords = ['scenario','validation','acceptable response','step 1','step 5','user1','user2','user3','llm match','detailed check','frequency extraction','prompt:','response:','unclear','brief','acknowledge','eliminate','dismissive','from step','consider the statement'];
    if (debugKeywords.some(keyword => text.toLowerCase().includes(keyword))) return;

    if (context === 'concerned') {
        setConcernedExpression(0.7, 3000);
    } else {
        setHappyBaseline();
    }

    if (!keepMicVisible) hideMicrophoneIndicator();

    // Track context for resume gesture re-fire
    // Store actual context so resume fires the right gesture
    activeGestureContext = text.toLowerCase().includes('different situations affect')
        ? '__twoHandsTalk2__'
        : context;

    speechManager.initSynthesizer();
    const synthesize_result = await speechManager.synthesizeSpeech(text);

    if (updateBottomBox) { bottomBoxText = text; updateBottomBoxText(); }
    if (toastNotificationTrigger) toast({ title: 'eEVA Response', description: text, status: 'info', duration: 0, isClosable: false });

    const delayTime = synthesize_result.audioDuration / 10000;

    setTimeout(() => {
        if (isPaused) return;
        if (window.handGestureManager) {
            if (text.toLowerCase().includes('different situations affect')) {
                window.handGestureManager.playTwoHandsTalk2();
            } else {
                window.handGestureManager.playContextualGesture(context);
            }
        }
    }, 1000);

    if (delayTime > 4000) addNaturalMovementsDuringSpeech(delayTime, context);

    try {
        await delay(delayTime);
    } catch (error) {
        if (error.message !== 'Delay aborted') console.error('Error during TTS delay:', error);
    }
    activeGestureContext = null;
}

// ─────────────────────────────────────────────────────────────
// ANSWER CHANGE HANDLING
// ─────────────────────────────────────────────────────────────
async function handleAnswerChangeWithInlineDetection(current_valid_responses, toast, j, inlineAnswerData = null, follow_up_questions = null) {
    let matched_index = null, frequency_response = null, selected_option = null;
    if (inlineAnswerData && inlineAnswerData.newFrequencyIndex !== null) {
        matched_index = inlineAnswerData.newFrequencyIndex;
        frequency_response = inlineAnswerData.newFrequency;
        selected_option = inlineAnswerData.newFrequency;
        await agentSpeak("I hear you.", toast, false);
        return { matched_index, frequency_response, selected_option };
    }
    await agentSpeak("No problem. Let me ask you again about the frequency.", toast, false);
    await delay(1000);
    const questionText = follow_up_questions && follow_up_questions[j] ? follow_up_questions[j] : "How often in the last month have you had this feeling?";
    showOptionsInBottomBoxWithInstructions(current_valid_responses, questionText);
    showMicrophoneIndicator();
    if (microphoneIndicatorElement) { microphoneIndicatorElement.className = 'mic-indicator-inactive'; microphoneIndicatorActive = false; }
    await agentSpeak(questionText, toast, 'question', 'neutral', false, false, true);
    activateMicrophoneIndicator();
    let attempt_count = 0, max_attempts = 3;
    while (matched_index === null && attempt_count < max_attempts) {
        captureEmotionTrigger = true;
        let response_result = await captureUserResponseAzure(toast, false, false);
        captureEmotionTrigger = false;
        frequency_response = response_result.text;
        if (!frequency_response) {
            attempt_count++;
            if (attempt_count < max_attempts) { showOptionsInBottomBoxWithInstructions(current_valid_responses); await agentSpeak("I didn't hear you clearly. Let me listen again.", toast, false); await delay(2000); }
            continue;
        }
        updateBottomBoxText();
        matched_index = simpleWordMatch(frequency_response, current_valid_responses);
        if (matched_index === null) { try { matched_index = await llmMatchResponse(frequency_response, current_valid_responses); } catch (error) {} }
        if (matched_index === null) {
            attempt_count++;
            if (attempt_count < max_attempts) { updateBottomBoxText(); showOptionsInBottomBoxWithInstructions(current_valid_responses); await agentSpeak(`I couldn't match that to one of the options. Please say exactly: Never, Almost Never, Sometimes, Fairly Often, or Very Often.`, toast, false); await delay(2000); }
        } else { selected_option = current_valid_responses[matched_index]; break; }
    }
    if (matched_index !== null) return { matched_index, frequency_response, selected_option };
    return null;
}

// ─────────────────────────────────────────────────────────────
// INTERVENTION CONFIGURATION
// ─────────────────────────────────────────────────────────────
function loadIntervention() {
    const stress_questionnaire_dict = {
        "name": "PSS-4 - Perceived Stress Scale 4",
        "max_score": 16,
        "questions": [
            "In what ways have you felt unable to control important aspects of your life over the past month?",
            "If you don't mind sharing, can you tell me about your confidence levels when dealing with personal problems over the past month?",
            "In what ways have things been going well for you in the last month?",
            "And finally, what difficulties have you faced in the last month that you felt you could not overcome?"
        ],
        "follow_up_questions": [
            "How often did you feel out of control over your life?",
            "How often did you feel confident in handling personal problems?",
            "How often did you feel things went well for you?",
            "How often did you feel overwhelmed by difficulties?"
        ],
        "response_categories": [
            ["Never", "Almost never", "Sometimes", "Fairly often", "Very often"],
            ["Never", "Almost never", "Sometimes", "Fairly often", "Very often"],
            ["Never", "Almost never", "Sometimes", "Fairly often", "Very often"],
            ["Never", "Almost never", "Sometimes", "Fairly often", "Very often"]
        ],
        "response_categories_match": [
            ["Never", "Almost never", "Sometimes", "Fairly often", "Very often"],
            ["Never", "Almost never", "Sometimes", "Fairly often", "Very often"],
            ["Never", "Almost never", "Sometimes", "Fairly often", "Very often"],
            ["Never", "Almost never", "Sometimes", "Fairly often", "Very often"]
        ],
        "scoring_categories": [
            [0, 1, 2, 3, 4],
            [4, 3, 2, 1, 0],
            [4, 3, 2, 1, 0],
            [0, 1, 2, 3, 4]
        ]
    };
    intervention_dict = {
        "agent_greeting": "Hello, welcome to my virtual office! Thank you for coming today",
        "alex_introduction": "I am a virtual health agent able to assess stress levels based on a standard questionnaire.",
        "introduction_part1": "I'm here to have a conversation with you about how you've been feeling lately, and how different situations affect your feelings and your perceived stress.",
        "introduction_part3": "When I ask you to tell me how often you felt a certain way, just give me a reasonable estimate. At the end, I will provide you with some feedback based what you told me, and some recommendations.",
        "questionnaires": [stress_questionnaire_dict]
    };
}

// ─────────────────────────────────────────────────────────────
// MAIN CONVERSATION FLOW
// ─────────────────────────────────────────────────────────────
async function naturalConversationIntervention(toast, toastNotificationTrigger = false) {
    setHappyBaseline();
    await delay(500);
    loadIntervention();

    if (intervention_dict && intervention_dict.questionnaires) {
        let totalQuestionCount = intervention_dict.questionnaires.reduce((sum, q) => sum + q.questions.length, 0);
        initializeProgressBar(totalQuestionCount);
    }

    initDataCapture();
    createBottomBox();

    let agent_greeting = intervention_dict['agent_greeting'];
    await agentSpeak(agent_greeting, toast, 'greeting');
    await delay(800);

    let smallTalkSuccess = false;
    smallTalkAttempts = 0;

    while (!smallTalkSuccess && smallTalkAttempts < maxSmallTalkAttempts) {
        if (interventionFullStop) break;
        smallTalkAttempts++;
        const smallTalkQuestion = await generateSmallTalkOpener();
        setHappyBaseline();
        await delay(500);
        showMicrophoneIndicator();
        if (microphoneIndicatorElement) { microphoneIndicatorElement.className = 'mic-indicator-inactive'; microphoneIndicatorActive = false; }
        await agentSpeak(smallTalkQuestion, toast, 'question', 'neutral', false, true, true);
        setTimeout(() => { setHappyBaseline(); }, 1000);
        if (microphoneIndicatorElement) { microphoneIndicatorElement.className = 'mic-indicator-active'; microphoneIndicatorActive = true; }
        skipLeaningForCurrentCapture = true;
        captureEmotionTrigger = true;
        let smallTalkResult = await captureUserResponseAzure(toast, false, true);
        captureEmotionTrigger = false;
        let userSmallTalkResponse = smallTalkResult.text;
        if (userSmallTalkResponse && userSmallTalkResponse.trim().length > 0) {
            const followUp = await generateSmallTalkResponse(userSmallTalkResponse);
            hideMicrophoneIndicator();
            await agentSpeak(followUp, toast, 'listening');
            await delay(1000);
            smallTalkSuccess = true;
            if (conversation_log && conversation_log.transcript) {
                conversation_log.transcript.small_talk = { question: smallTalkQuestion, user_response: userSmallTalkResponse, agent_followup: followUp, successful: true };
            }
        } else {
            if (smallTalkAttempts < maxSmallTalkAttempts) { await agentSpeak("I didn't catch that. Let me try again.", toast, 'question'); await delay(500); }
        }
    }

    if (!smallTalkSuccess) {
        await agentSpeak("That's alright. Let me tell you a bit about what we'll be doing today.", toast, 'empathy');
        await delay(1000);
        if (conversation_log && conversation_log.transcript) conversation_log.transcript.small_talk = { successful: false, attempts: smallTalkAttempts };
    }

    await agentSpeakWithTextDetection(intervention_dict['introduction_part1'], toast, 'explanation');
    setHappyBaseline();
    await delay(800);

    await agentSpeak(intervention_dict['introduction_part3'], toast, 'explanation');
    setHappyBaseline();
    await delay(800);

    conversation_log['transcript']['introduction'] = `${agent_greeting} ${intervention_dict['introduction_part1']} ${intervention_dict['introduction_part3']}`;

    let questionnaires = intervention_dict['questionnaires'];
    let current_questionnaire_dict = {};

    for (let i = 0; i < questionnaires.length; i++) {
        if (interventionFullStop) break;
        let current_questionnaire = questionnaires[i];
        current_questionnaire_dict['name'] = current_questionnaire['name'];
        current_questionnaire_dict['transactions'] = {};
        let questions = current_questionnaire['questions'];
        let follow_up_questions = current_questionnaire['follow_up_questions'];
        let valid_user_responses = current_questionnaire['response_categories'];
        let scoring_categories = current_questionnaire['scoring_categories'];
        let questionnaire_score = 0;
        current_questionnaire_dict['total_questionnaire_score'] = questionnaire_score;

        for (let j = 0; j < questions.length; j++) {
            if (interventionFullStop) break;
            let current_open_question = questions[j];
            let current_valid_responses = valid_user_responses[j];
            let current_scoring_categories = scoring_categories[j];
            current_questionnaire_dict['transactions'][`Q${j}`] = { 'open_question': current_open_question, 'user_responses': {}, 'emotions': {}, 'final_score': null };
            bottomBoxText = current_open_question;
            updateBottomBoxText();
            showMicrophoneIndicator();
            if (microphoneIndicatorElement) { microphoneIndicatorElement.className = 'mic-indicator-inactive'; microphoneIndicatorActive = false; }
            await agentSpeakWithTextDetection(current_open_question, toast, 'neutral', 'neutral', false, true, true);
            activateMicrophoneIndicator();
            await delay(1000);
            let user_open_response = '', attempt_count = 0, max_attempts = 3;

            while (!user_open_response && attempt_count < max_attempts) {
                if (interventionFullStop) break;
                captureEmotionTrigger = true;
                let response_result = await captureUserResponseAzure(toast, false, true);
                captureEmotionTrigger = false;
                if (capturedEmotionsList.length > 0) latestFacialEmotionTupleOnSpeak = getLatestFacialEmotionTuple(response_result.timestamp);
                capturedEmotionsList = [];
                user_open_response = response_result.text;
                if (!user_open_response) {
                    attempt_count++;
                    if (attempt_count < max_attempts) { bottomBoxText = ""; updateBottomBoxText(); await agentSpeak("Could you tell me more about that? I'll listen again.", toast, 'question'); await delay(500); }
                }
            }

            if (!user_open_response) { bottomBoxText = ""; updateBottomBoxText(); await agentSpeak("I understand this might be difficult. Let's move to the next topic.", toast, 'empathy'); continue; }

            current_questionnaire_dict['transactions'][`Q${j}`]['user_responses']['open_ended'] = user_open_response;
            if (latestFacialEmotionTupleOnSpeak) current_questionnaire_dict['transactions'][`Q${j}`]['emotions']['open_ended'] = latestFacialEmotionTupleOnSpeak[0];
            bottomBoxText = ""; updateBottomBoxText();

            await headNodAffirmation();
            await delay(300);

            let quickAcknowledgment = await generateQuickAcknowledgment();
            await agentSpeak(quickAcknowledgment, toast, 'listening');

            let empathicReflection = await generateEmpathicReflection(user_open_response);
            const stressLevel = await assessResponseStressLevel(user_open_response);
            const speechContext = stressLevel === 'high' || stressLevel === 'medium' ? 'concerned' : 'empathy';
            await agentSpeak(empathicReflection, toast, speechContext);

            const questionText = follow_up_questions[j];
            showOptionsInBottomBoxWithInstructions(current_valid_responses, questionText);
            showMicrophoneIndicator();
            if (microphoneIndicatorElement) { microphoneIndicatorElement.className = 'mic-indicator-inactive'; microphoneIndicatorActive = false; }
            await agentSpeak(questionText, toast, 'question', 'neutral', false, false, true);
            activateMicrophoneIndicator();

            let frequency_response = null, matched_index = null;
            attempt_count = 0;

            while (matched_index === null && attempt_count < max_attempts) {
                if (interventionFullStop) break;
                captureEmotionTrigger = true;
                let response_result = await captureUserResponseAzure(toast, false, false);
                captureEmotionTrigger = false;
                frequency_response = response_result.text;
                if (!frequency_response) {
                    attempt_count++;
                    if (attempt_count < max_attempts) { showOptionsInBottomBoxWithInstructions(current_valid_responses); await agentSpeak("I didn't hear you clearly. Let me listen again.", toast, 'listening'); await delay(2000); }
                    continue;
                }
                updateBottomBoxText();
                matched_index = simpleWordMatch(frequency_response, current_valid_responses);
                if (matched_index === null) { try { matched_index = await llmMatchResponse(frequency_response, current_valid_responses); } catch (error) {} }
                if (matched_index === null) {
                    attempt_count++;
                    if (attempt_count < max_attempts) { updateBottomBoxText(); showOptionsInBottomBoxWithInstructions(current_valid_responses); await agentSpeak(`I couldn't match that to one of the options. Please say exactly: Never, Almost Never, Sometimes, Fairly Often, or Very Often.`, toast, 'explanation'); await delay(2000); }
                } else { break; }
            }

            if (matched_index !== null) {
                let selected_option = current_valid_responses[matched_index];
                updateBottomBoxText();
                let confirmationPrompt = `So, ${selected_option.toLowerCase()}, right?`;
                await agentSpeak(confirmationPrompt, toast, 'question');
                captureEmotionTrigger = true;
                let confirmation_result = await captureUserResponseAzure(toast, false, false);
                captureEmotionTrigger = false;
                let confirmationResult = enhancedCheckUserConfirmationWithInlineAnswer(confirmation_result.text, current_valid_responses);
                let isConfirmed = confirmationResult.isConfirmed;

                if (confirmationResult.isConfirmed) {
                    await agentSpeak("Got it, thank you.", toast, 'listening');
                    await headNodAffirmation();
                    await delay(200);
                } else {
                    let changeResult = await handleAnswerChangeWithInlineDetection(current_valid_responses, toast, j, confirmationResult.hasInlineAnswer ? confirmationResult : null, follow_up_questions);
                    if (changeResult) {
                        matched_index = changeResult.matched_index;
                        frequency_response = changeResult.frequency_response;
                        selected_option = changeResult.selected_option;
                        let newConfirmationPrompt = `So, ${selected_option.toLowerCase()}, right?`;
                        await agentSpeak(newConfirmationPrompt, toast, 'question');
                        captureEmotionTrigger = true;
                        let newConfirmation_result = await captureUserResponseAzure(toast, false, false);
                        captureEmotionTrigger = false;
                        let newConfirmationResult = enhancedCheckUserConfirmationWithInlineAnswer(newConfirmation_result.text, current_valid_responses);
                        if (newConfirmationResult.isConfirmed) { await agentSpeak("Okay, thank you.", toast, 'listening'); await headNodAffirmation(); await delay(200); isConfirmed = true; }
                        else { await agentSpeak("I'll go with your selection.", toast, 'listening'); isConfirmed = false; }
                    } else { await agentSpeak("I'll keep your original selection.", toast, 'listening'); isConfirmed = false; }
                }

                let response_score = current_scoring_categories[matched_index];
                let interpretation = interpretMCAnswer(selected_option, j);
                current_questionnaire_dict['transactions'][`Q${j}`]['user_responses']['frequency'] = frequency_response;
                current_questionnaire_dict['transactions'][`Q${j}`]['matched_response'] = selected_option;
                current_questionnaire_dict['transactions'][`Q${j}`]['interpretation'] = interpretation;
                current_questionnaire_dict['transactions'][`Q${j}`]['confirmed'] = isConfirmed;
                current_questionnaire_dict['transactions'][`Q${j}`]['final_score'] = response_score;
                if (latestFacialEmotionTupleOnSpeak) current_questionnaire_dict['transactions'][`Q${j}`]['emotions']['frequency'] = latestFacialEmotionTupleOnSpeak[0];
                questionnaire_score += response_score;
                current_questionnaire_dict['total_questionnaire_score'] = questionnaire_score;
                incrementProgress();
            }

            bottomBoxText = ""; updateBottomBoxText();
            await delay(2000);
        }

        if (!interventionFullStop) {
            const stressResults = await enhancedQuestionnaireCompletionWithGestures(questionnaire_score, current_questionnaire, toast);
            current_questionnaire_dict['stress_analysis'] = stressResults.detailedReport;
            current_questionnaire_dict['recommendations_provided'] = true;
            current_questionnaire_dict['completion_timestamp'] = new Date().toISOString();
        }

        conversation_log['transcript']['questionnaires'].push(current_questionnaire_dict);
    }

    bottomBoxText = ""; updateBottomBoxText();
    setTimeout(() => removeProgressBar(), 3000);
    await agentSpeak("Thank you for your time today.", toast, 'greeting');
    saveJSON(conversation_log);
}

async function enhancedQuestionnaireCompletionWithGestures(questionnaire_score, current_questionnaire, toast) {
    bottomBoxText = ""; updateBottomBoxText();
    const stressResults = await provideStressInterpretationWithGestures(questionnaire_score, toast);
    if (conversation_log && conversation_log.transcript && conversation_log.transcript.questionnaires.length > 0) {
        const lastQ = conversation_log.transcript.questionnaires[conversation_log.transcript.questionnaires.length - 1];
        lastQ.stress_analysis = stressResults.detailedReport;
    }
    return stressResults;
}

async function provideStressInterpretationWithGestures(score, toast) {
    const stressAnalysis = determineStressLevel(score);
    const recommendations = generateStressRecommendations(stressAnalysis.level, score);
    await agentSpeak(`Thank you for sharing your thoughts and feelings.`, toast, 'listening');
    await delay(1500);
    const levelText = stressAnalysis.level === "low" ? "low" : stressAnalysis.level === "moderate" ? "medium" : "high";
    const scoreDeliveryContext = stressAnalysis.level === "high" ? 'concerned' : 'explanation';
    await agentSpeak(`Your total perceived stress score is ${score} out of 16, which indicates a ${levelText} level.`, toast, scoreDeliveryContext);
    await delay(2000);
    await agentSpeak(`Please remember that your scores do not reflect any particular diagnosis or course of treatment. They are meant as a tool to help assess your level of perceived stress.`, toast, 'emphasis');
    await delay(2000);
    await agentSpeak(`If you have concerns about your well being, you may talk to one of the specialists at the FIU's Counseling & Psychological Services, or CAPS, by calling 305-348-2277.`, toast, 'explanation');
    await delay(2000);
    await agentSpeak(`You might also want to try some stress management techniques such as meditation, yoga or deep breathing.`, toast, 'explanation');
    await delay(2000);
    await agentSpeak(`Nice talking to you.`, toast, 'greeting');
    return { stressAnalysis, recommendations, detailedReport: generateDetailedStressReport(score, stressAnalysis, recommendations) };
}

async function startProcedure(toast) {
    interventionFullStop = false;
    await delay(1000);
    toast({ title: 'eEVA Procedure', description: 'Starting enhanced natural conversation flow...', status: 'success', duration: 0, isClosable: false });
    naturalConversationIntervention(toast, false);
}

function stop(animationManager, settings, containerRef) {
    if (leaningTimeoutId) { clearTimeout(leaningTimeoutId); leaningTimeoutId = null; }
    isCurrentlyLeaning = false;
    leanBack();
    stopFER(animationManager, settings, containerRef);
    bottomBoxText = ""; updateBottomBoxText();
    removeMicrophoneIndicator();
    if (blinkInterval) clearInterval(blinkInterval);
    if (recognitionAvailable) { recognitionStop = true; recognition.stop(); }
    if (window.activeMicStream) { window.activeMicStream.getTracks().forEach(track => track.stop()); window.activeMicStream = null; }
    interventionFullStop = true;
    removeProgressBar();
}

async function start(animationManager, settings, containerRef) {
    console.clear();
    if (settings.openai_api_key) {
        initOpenAI(settings.openai_api_key);
    } else {
        console.error('OpenAI API key not provided in settings');
    }
    if (blinkInterval) clearInterval(blinkInterval);
    if (!containerRef || !containerRef.current) { console.error('Invalid container reference'); return; }
    if (!root) root = ReactDOMClient.createRoot(containerRef.current);
    recognitionStop = false;
    activeListeningTrigger = settings.active_listening_trigger;
    initAzure(animationManager, settings);
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        window.activeMicStream = stream;
        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length > 0) console.log('Active microphone:', audioTracks[0].label);
    } catch (error) { console.error('Microphone pre-init failed:', error); }

    const MyComponent = () => {
        const toast = useToast();
        enableFER(animationManager, settings, root);
        startBlinking(animationManager);
        startProcedure(toast);
    };
    root.render(<MyComponent />);
}

function pause() { pauseAllActivity(); }
function resume() { resumeAllActivity(); }

export { start, stop, pause, resume, setEmpathyLevel };
