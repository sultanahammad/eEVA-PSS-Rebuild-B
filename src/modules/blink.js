let blinkTimeout;

export function start(animationManager, settings) {
    const baseSpeed = settings.speed || 800; // User’s chosen average speed
    const blinkDuration = 5; // Eyes closed duration (ms)

    console.log("[BlinkModule] Started with settings:", settings);

    function doBlink() {
        // Randomly decide blink strength
        const isStrongBlink = Math.random() < 0.15; // ~15% chance
        const blinkStrength = isStrongBlink
            ? 120 + Math.random() * 30 // Strong blink: 120–150
            : 70 + Math.random() * 20; // Normal blink: 70–90

        // Close eyes
        animationManager.scheduleChange("45", blinkStrength, 50, 0);

        // Reopen eyes
        setTimeout(() => {
            animationManager.scheduleChange("45", 0, 50, 0);
        }, blinkDuration);

        // Pick next blink time with randomness
        const jitter = baseSpeed * 0.5; // +/- 50% variability
        const nextBlink = Math.max(
            300,
            baseSpeed + (Math.random() * 2 - 1) * jitter
        );

        blinkTimeout = setTimeout(doBlink, nextBlink);
    }

    // Start first blink
    if (blinkTimeout) clearTimeout(blinkTimeout);
    doBlink();
}

export function stop() {
    if (blinkTimeout) clearTimeout(blinkTimeout);
}
