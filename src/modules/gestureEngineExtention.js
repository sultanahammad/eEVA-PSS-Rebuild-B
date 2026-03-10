// Extension for ThreeJSEngine to support hand gestures
import { CounselorAction } from './gestureEnums.js';
import { CharacterActions } from './gestureResources.js';


class GestureManager {
    constructor(engine) {
        this.engine = engine;
        this.characterActions = new CharacterActions();
        this.gestureAnimations = new Map(); // Store gesture animation clips
        this.activeGestures = new Map(); // Track currently playing gestures
    }
    
    /**
     * Initialize gesture system with character model
     * @param {THREE.Object3D} character - The loaded character model
     */
    initialize(character) {
        this.character = character;
        this.extractGestureAnimations();
    }
    
    /**
     * Extract gesture animations from the character model
     */
    extractGestureAnimations() {
        if (!this.character) return;
        
        // Look for animation clips in the character
        this.character.traverse((object) => {
            if (object.animations && object.animations.length > 0) {
                object.animations.forEach((clip) => {
                    // Map animation clip names to gesture actions
                    const gestureType = this.mapAnimationToGesture(clip.name);
                    if (gestureType !== -1) {
                        this.gestureAnimations.set(gestureType, clip);
                        console.log(`Mapped gesture: ${clip.name} -> ${gestureType}`);
                    }
                });
            }
        });
    }
    
    /**
     * Map animation clip names to CounselorAction enum values
     * @param {string} animationName - Name of the animation clip
     * @returns {number} CounselorAction enum value or -1 if not found
     */
    mapAnimationToGesture(animationName) {
        const animName = animationName.toLowerCase();
        
        // Hand gestures
        if (animName.includes('point') && animName.includes('left')) return CounselorAction.L_Point;
        if (animName.includes('point') && animName.includes('right')) return CounselorAction.R_Point;
        if (animName.includes('wave') && animName.includes('left')) return CounselorAction.L_Wave;
        if (animName.includes('wave') && animName.includes('right')) return CounselorAction.R_Wave;
        if (animName.includes('tap') && animName.includes('left')) return CounselorAction.L_FingerTap;
        if (animName.includes('tap') && animName.includes('right')) return CounselorAction.R_FingerTap;
        if (animName.includes('flick') && animName.includes('left')) return CounselorAction.L_FormlessFlick;
        if (animName.includes('flick') && animName.includes('right')) return CounselorAction.R_FormlessFlick;
        if (animName.includes('rest') && animName.includes('left')) return CounselorAction.L_HandRest;
        if (animName.includes('rest') && animName.includes('right')) return CounselorAction.R_HandRest;
        
        // Two-handed gestures
        if (animName.includes('contrast')) return CounselorAction.Contrast;
        if (animName.includes('open') && animName.includes('hands')) return CounselorAction.OpenHands;
        
        // Body and head
        if (animName.includes('nod')) return CounselorAction.Head_Nod;
        if (animName.includes('idle') || animName.includes('lean')) return CounselorAction.Idle_CollarHead;
        if (animName.includes('sit')) return CounselorAction.Sit;
        
        return -1; // Not found
    }
    
    /**
     * Play a specific gesture
     * @param {number} gestureType - CounselorAction enum value
     * @param {number} duration - Duration in seconds
     * @param {boolean} loop - Whether to loop the gesture
     */
    playGesture(gestureType, duration = 2.0, loop = false) {
        const animationClip = this.gestureAnimations.get(gestureType);
        
        if (!animationClip || !this.engine.mixer) {
            console.warn(`Gesture ${gestureType} not available`);
            return;
        }
        
        // Stop any existing gesture of the same type
        this.stopGesture(gestureType);
        
        // Create and play the animation action
        const action = this.engine.mixer.clipAction(animationClip);
        action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce);
        action.clampWhenFinished = true;
        action.play();
        
        // Track the active gesture
        this.activeGestures.set(gestureType, {
            action: action,
            startTime: Date.now() / 1000,
            duration: duration,
            loop: loop
        });
        
        // Update the character actions resource
        this.characterActions.activateAction(gestureType, duration, loop);
        
        // Auto-stop non-looping gestures
        if (!loop) {
            setTimeout(() => {
                this.stopGesture(gestureType);
            }, duration * 1000);
        }
    }
    
    /**
     * Stop a specific gesture
     * @param {number} gestureType - CounselorAction enum value
     */
    stopGesture(gestureType) {
        const activeGesture = this.activeGestures.get(gestureType);
        
        if (activeGesture) {
            activeGesture.action.fadeOut(0.5);
            this.activeGestures.delete(gestureType);
            this.characterActions.deactivateAction(gestureType);
        }
    }
    
    /**
     * Update gesture system (call this in your animation loop)
     */
    update() {
        this.characterActions.update();
        
        // Clean up finished gestures
        for (const [gestureType, gestureData] of this.activeGestures) {
            if (!gestureData.loop) {
                const elapsed = (Date.now() / 1000) - gestureData.startTime;
                if (elapsed >= gestureData.duration) {
                    this.stopGesture(gestureType);
                }
            }
        }
    }
    
    /**
     * Get list of available gestures
     * @returns {Array} Array of available gesture types
     */
    getAvailableGestures() {
        return Array.from(this.gestureAnimations.keys());
    }
}

export { GestureManager };