// Gesture resource classes for the new system

/**
 * Helper class for individual character actions
 */
class CharacterAction {
    constructor() {
        this.active = false;
        this.timeScale = 1.0;
        this.duration = 1.0; // seconds
        this.startTime = 0;
        this.loop = false;
    }
}

/**
 * Resource that contains the current actions performed by the character
 */
class CharacterActions {
    constructor() {
        this.name = "CharacterActions";
        this.container = {
            actions: [],
            timestamp: 0
        };
        
        // Initialize all actions
        for (let i = 0; i < CounselorAction.length; i++) {
            this.container.actions.push(new CharacterAction());
        }
    }
    
    /**
     * Activate a specific gesture
     * @param {number} actionType - CounselorAction enum value
     * @param {number} duration - How long to play the gesture (seconds)
     * @param {boolean} loop - Whether to loop the gesture
     */
    activateAction(actionType, duration = 2.0, loop = false) {
        if (actionType >= 0 && actionType < this.container.actions.length) {
            const action = this.container.actions[actionType];
            action.active = true;
            action.duration = duration;
            action.startTime = Date.now() / 1000;
            action.loop = loop;
            this.container.timestamp = Date.now();
            
            console.log(`Activated gesture: ${this.getActionName(actionType)}`);
        }
    }
    
    /**
     * Deactivate a specific gesture
     * @param {number} actionType - CounselorAction enum value
     */
    deactivateAction(actionType) {
        if (actionType >= 0 && actionType < this.container.actions.length) {
            this.container.actions[actionType].active = false;
            this.container.timestamp = Date.now();
        }
    }
    
    /**
     * Get human-readable name for action type
     * @param {number} actionType - CounselorAction enum value
     * @returns {string} Action name
     */
    getActionName(actionType) {
        const actionNames = [
            'Sit', 'L_HandRest', 'L_FormlessFlick', 'L_FingerTap', 'L_Point', 'L_Wave',
            'R_HandRest', 'R_FormlessFlick', 'R_FingerTap', 'R_Point', 'R_Wave',
            'Contrast', 'OpenHands', 'Idle_CollarHead', 'Head_Nod'
        ];
        return actionNames[actionType] || 'Unknown';
    }
    
    /**
     * Update gesture states (call this in your animation loop)
     */
    update() {
        const currentTime = Date.now() / 1000;
        let anyUpdated = false;
        
        for (let i = 0; i < this.container.actions.length; i++) {
            const action = this.container.actions[i];
            
            if (action.active) {
                const elapsed = currentTime - action.startTime;
                
                if (!action.loop && elapsed >= action.duration) {
                    action.active = false;
                    anyUpdated = true;
                    console.log(`Gesture completed: ${this.getActionName(i)}`);
                }
            }
        }
        
        if (anyUpdated) {
            this.container.timestamp = Date.now();
        }
    }
}

export { CharacterAction, CharacterActions };