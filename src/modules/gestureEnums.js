// Hand gesture and body action enumerations
var CounselorAction = {
    // Idle animations
    Sit: 0,
    
    // Left Hand gestures
    L_HandRest: 1,
    L_FormlessFlick: 2,
    L_FingerTap: 3,
    L_Point: 4,
    L_Wave: 5,
    
    // Right Hand gestures
    R_HandRest: 6,
    R_FormlessFlick: 7,
    R_FingerTap: 8,
    R_Point: 9,
    R_Wave: 10,
    
    // Both Hands gestures
    Contrast: 11,
    OpenHands: 12,
    
    // Idle body motion (leaning, etc.)
    Idle_CollarHead: 13,

    // Head animations
    Head_Nod: 14,
    
    // Total count
    length: 15
};

// Export for ES6 modules if needed
export { CounselorAction };