import React, { useState, useEffect, useRef } from 'react';
import Loader from './Loader';
import SliderDrawer from './SliderDrawer';
import { useUnityState } from '../unityMiddleware';
import AnimationManager from '../VISOS/action/visualizers/AnimationManager';
import { ActionUnitsList, VisemesList } from '../unity/facs/shapeDict';
import { useToast } from '@chakra-ui/react';
import GameText from './GameText';

// ─── Session states ───────────────────────────────────────────
const SESSION_IDLE    = 'idle';     // waiting for empathy selection
const SESSION_RUNNING = 'running';  // agent active
const SESSION_PAUSED  = 'paused';   // user paused
const SESSION_DONE    = 'done';     // conversation finished

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

const pillBtn = (bg) => ({
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    gap: '8px', padding: '14px 28px',
    fontSize: '17px', fontWeight: '700', fontFamily: FONT,
    color: '#ffffff', background: bg, border: 'none', borderRadius: '50px',
    cursor: 'pointer', boxShadow: '0 4px 18px rgba(0,0,0,0.30)',
    transition: 'background 0.2s ease, transform 0.1s ease, box-shadow 0.2s ease',
    letterSpacing: '0.5px', minWidth: '150px',
});

const EMPATHY_CONFIG = {
    low: {
        label: 'Low',
        description: 'Brief, factual responses with minimal emotional language',
        bg: '#64748b', activeBg: '#475569', border: '#94a3b8',
    },
    medium: {
        label: 'Medium',
        description: 'Warm, supportive responses with balanced acknowledgment',
        bg: '#0ea5e9', activeBg: '#0284c7', border: '#38bdf8',
    },
    high: {
        label: 'High',
        description: 'Rich emotional validation with expressive, personal language',
        bg: '#8b5cf6', activeBg: '#7c3aed', border: '#a78bfa',
    },
};

function App() {
    const { isLoaded, engine, facslib } = useUnityState();
    const [auStates, setAuStates] = useState(ActionUnitsList.reduce((acc, au) => ({
        ...acc, [au.id]: { intensity: 0, name: au.name, notes: '' },
    }), {}));
    const [visemeStates, setVisemeStates] = useState(VisemesList.reduce((acc, v) => ({
        ...acc, [v.id]: { intensity: 0, name: v.name },
    }), {}));
    const [animationManager, setAnimationManager] = useState(null);
    const [setupComplete, setSetupComplete]       = useState(false);
    const [drawerControls, setDrawerControls]     = useState({ isOpen: false, showUnusedSliders: false, cameraEnabled: false });
    const [isRequestLoading, setRequestIsLoading] = useState(false);
    const [sessionState, setSessionState]         = useState(SESSION_IDLE);
    const [selectedEmpathy, setSelectedEmpathy]   = useState(null); // 'low'|'medium'|'high'

    const pssModuleRef = useRef(null);
    const containerRef = useRef(null);
    const toast        = useToast();

    // ── Setup AnimationManager ──
    useEffect(() => {
        if (isLoaded && facslib && !animationManager) {
            const manager = new AnimationManager(facslib, setAuStates, setVisemeStates);
            window.animationManager = manager;
            setAnimationManager(manager);
            setSetupComplete(true);
        }
    }, [isLoaded, facslib]);

    // ── Lazy-load PSS module ──
    useEffect(() => {
        if (setupComplete && animationManager && !pssModuleRef.current) {
            import('../modules/miLLM').then(mod => {
                pssModuleRef.current = mod;
            }).catch(err => console.error('Failed to load PSS LLM module:', err));
        }
    }, [setupComplete, animationManager]);

    const getSettings = () => ({
        azure_api_key: '',
        openai_api_key: '',
        active_listening_trigger: true,
    });

    const handleStart = () => {
        const PSSLLM = pssModuleRef.current;
        if (!PSSLLM || !animationManager || !selectedEmpathy) return;

        PSSLLM.setEmpathyLevel(selectedEmpathy);

        if (!containerRef.current) {
            const tempContainer = document.createElement('div');
            tempContainer.id = 'pss-container';
            tempContainer.style.display = 'none';
            document.body.appendChild(tempContainer);
            containerRef.current = tempContainer;
        }

        PSSLLM.start(animationManager, getSettings(), { current: containerRef.current });
        setSessionState(SESSION_RUNNING);
    };

    const handlePause = () => {
        const PSSLLM = pssModuleRef.current;
        if (!PSSLLM) return;
        PSSLLM.pause();
        setSessionState(SESSION_PAUSED);
    };

    const handleResume = () => {
        const PSSLLM = pssModuleRef.current;
        if (!PSSLLM) return;
        PSSLLM.resume();
        setSessionState(SESSION_RUNNING);
    };

    const sessionBtnConfig = {
        [SESSION_RUNNING]: { label: '⏸  Pause',  action: handlePause,  bg: '#f59e0b', hover: '#d97706' },
        [SESSION_PAUSED]:  { label: '▶  Resume', action: handleResume, bg: '#3b82f6', hover: '#2563eb' },
        [SESSION_DONE]:    { label: '✓  Done',   action: null,         bg: '#6b7280', hover: '#6b7280' },
    };
    const sessionBtn = sessionBtnConfig[sessionState];

    return (
        <div className="App">
            {isLoaded && setupComplete && animationManager && (
                <>
                    <SliderDrawer
                        auStates={auStates} setAuStates={setAuStates}
                        visemeStates={visemeStates} setVisemeStates={setVisemeStates}
                        animationManager={animationManager}
                        drawerControls={drawerControls} setDrawerControls={setDrawerControls}
                    />
                    {isRequestLoading && <GameText />}

                    {/* ── IDLE: empathy selector + Start ── */}
                    {sessionState === SESSION_IDLE && (
                        <div style={{
                            position: 'fixed', bottom: '28px', right: '28px',
                            zIndex: 20000,
                        }}>
                            <div style={{
                                background: 'rgba(15,23,42,0.92)', borderRadius: '16px',
                                padding: '20px 24px', boxShadow: '0 8px 32px rgba(0,0,0,0.4)',
                                backdropFilter: 'blur(12px)', minWidth: '320px',
                            }}>
                                <div style={{
                                    color: '#94a3b8', fontSize: '11px', fontWeight: '600',
                                    letterSpacing: '1.5px', textTransform: 'uppercase',
                                    marginBottom: '14px', fontFamily: FONT,
                                }}>
                                    Select Empathy Level
                                </div>

                                {/* Three empathy option buttons */}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
                                    {Object.entries(EMPATHY_CONFIG).map(([level, cfg]) => {
                                        const isSelected = selectedEmpathy === level;
                                        return (
                                            <button
                                                key={level}
                                                onClick={() => setSelectedEmpathy(level)}
                                                style={{
                                                    display: 'flex', alignItems: 'center', gap: '12px',
                                                    padding: '12px 16px', borderRadius: '10px',
                                                    cursor: 'pointer', fontFamily: FONT,
                                                    textAlign: 'left', transition: 'all 0.15s ease',
                                                    background: isSelected ? cfg.activeBg : '#1e293b',
                                                    border: `2px solid ${isSelected ? cfg.border : '#334155'}`,
                                                    boxShadow: isSelected ? `0 0 0 3px ${cfg.border}40` : 'none',
                                                }}
                                            >
                                                <div style={{
                                                    width: '10px', height: '10px', borderRadius: '50%',
                                                    background: cfg.bg, flexShrink: 0,
                                                    boxShadow: isSelected ? `0 0 8px ${cfg.bg}` : 'none',
                                                }} />
                                                <div>
                                                    <div style={{
                                                        color: isSelected ? '#ffffff' : '#cbd5e1',
                                                        fontSize: '14px', fontWeight: '700',
                                                    }}>
                                                        {cfg.label}
                                                    </div>
                                                    <div style={{
                                                        color: isSelected ? '#e2e8f0' : '#64748b',
                                                        fontSize: '11px', marginTop: '2px',
                                                    }}>
                                                        {cfg.description}
                                                    </div>
                                                </div>
                                                {isSelected && (
                                                    <div style={{ marginLeft: 'auto', color: '#fff', fontSize: '16px' }}>✓</div>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>

                                {/* Start button — disabled until a level is chosen */}
                                <button
                                    onClick={selectedEmpathy ? handleStart : undefined}
                                    disabled={!selectedEmpathy}
                                    style={{
                                        ...pillBtn(selectedEmpathy ? '#22c55e' : '#334155'),
                                        width: '100%',
                                        opacity: selectedEmpathy ? 1 : 0.5,
                                        cursor: selectedEmpathy ? 'pointer' : 'not-allowed',
                                    }}
                                    onMouseEnter={e => { if (selectedEmpathy) { e.currentTarget.style.background = '#16a34a'; e.currentTarget.style.transform = 'translateY(-2px)'; } }}
                                    onMouseLeave={e => { if (selectedEmpathy) { e.currentTarget.style.background = '#22c55e'; e.currentTarget.style.transform = 'translateY(0)'; } }}
                                >
                                    {selectedEmpathy ? '▶  Start' : 'Select a level to start'}
                                </button>
                            </div>
                        </div>
                    )}

                    {/* ── RUNNING / PAUSED / DONE: Pause · Resume button ── */}
                    {sessionState !== SESSION_IDLE && sessionBtn && (
                        <div style={{ position: 'fixed', bottom: '28px', right: '28px', zIndex: 20000 }}>
                            <button
                                onClick={sessionBtn.action || undefined}
                                disabled={!sessionBtn.action}
                                style={{
                                    ...pillBtn(sessionBtn.bg),
                                    cursor: sessionBtn.action ? 'pointer' : 'default',
                                    opacity: sessionBtn.action ? 1 : 0.7,
                                }}
                                onMouseEnter={e => { if (sessionBtn.action) { e.currentTarget.style.background = sessionBtn.hover; e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 22px rgba(0,0,0,0.38)'; } }}
                                onMouseLeave={e => { e.currentTarget.style.background = sessionBtn.bg; e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = '0 4px 18px rgba(0,0,0,0.30)'; }}
                            >
                                {sessionBtn.label}
                            </button>
                        </div>
                    )}

                    {/* ── Active empathy badge shown during session ── */}
                    {(sessionState === SESSION_RUNNING || sessionState === SESSION_PAUSED) && selectedEmpathy && (
                        <div style={{
                            position: 'fixed', bottom: '28px', right: '220px',
                            zIndex: 20000, display: 'flex', alignItems: 'center', gap: '8px',
                            background: 'rgba(15,23,42,0.85)', borderRadius: '50px',
                            padding: '10px 18px', backdropFilter: 'blur(8px)',
                            border: `1px solid ${EMPATHY_CONFIG[selectedEmpathy].border}`,
                        }}>
                            <div style={{
                                width: '8px', height: '8px', borderRadius: '50%',
                                background: EMPATHY_CONFIG[selectedEmpathy].bg,
                            }} />
                            <span style={{ color: '#e2e8f0', fontSize: '13px', fontWeight: '600', fontFamily: FONT }}>
                                Empathy: {EMPATHY_CONFIG[selectedEmpathy].label}
                            </span>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

export default App;
