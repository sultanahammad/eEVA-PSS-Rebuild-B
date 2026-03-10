import { ActionUnitsList, VisemesList } from '../../../unity/facs/shapeDict';

export default class AnimationManager {
    constructor(facsLib, setAuStates, setVisemeStates) {
        if (AnimationManager.instance) return AnimationManager.instance;
        this.facsLib = facsLib;
        this.setAuStates = setAuStates;
        this.setVisemeStates = setVisemeStates;
        this.isPaused = false;
        AnimationManager.instance = this;

        this.currentIntensity = ActionUnitsList.reduce((acc, au) => ({
            ...acc, [au.id]: 0
        }), {});
    }

    // Called by pauseAllActivity() — blocks applyAUChange + applyVisemeChange
    pauseAnimations() { this.isPaused = true; }

    // Called by resumeAllActivity() — unblocks animation calls
    resumeAnimations() { this.isPaused = false; }

    scheduleChange(au, intensity, duration, delay = 0, notes = "") {
        return new Promise((resolve) => {
            setTimeout(() => {
                this.applyAUChange(au, intensity, duration, 'both', 0.0, notes);
                setTimeout(() => resolve(), duration + delay);
            }, delay);
        });
    }

    applyAUChange(AU, targetIntensity, duration, side = 'both', smoothTime = 0.2, notes = "") {
        // THE gate: if paused, drop the call — Unity won't move
        if (this.isPaused) return;
        this.facsLib.setTargetAU(AU.replace("AU", ""), Math.abs(Number(targetIntensity)), "l", smoothTime);
        this.facsLib.updateEngine();
        this.setAuStates(prevAuStates => ({
            ...prevAuStates,
            [AU]: { ...prevAuStates[AU], intensity: targetIntensity, side, smoothTime, notes },
        }));
    }

    scheduleVisemeChange(visemeId, intensity, duration, delay = 0) {
        return new Promise((resolve) => {
            setTimeout(() => {
                this.applyVisemeChange(visemeId, intensity, duration);
                setTimeout(() => resolve(), duration + delay);
            }, delay);
        });
    }

    applyVisemeChange(visemeId, intensity, duration) {
        if (this.isPaused) return;
        this.facsLib.setTargetViseme(visemeId, intensity, duration);
        this.facsLib.updateEngine();
        this.setVisemeStates(prevVisemeStates => ({
            ...prevVisemeStates,
            [visemeId]: { ...prevVisemeStates[visemeId], intensity }
        }));
    }

    setFaceToNeutral(duration = 750) {
        ActionUnitsList.forEach((AU) => { this.scheduleChange(AU.id, 0, duration, 0, ""); });
        VisemesList.forEach((viseme) => { this.scheduleVisemeChange(viseme.id, 0, duration); });
        this.facsLib.updateEngine();
    }

    setVisemeToNeutral() { this.facsLib.setNeutralViseme(); }

    applyChangesFromJson(auJson) {
        this.setFaceToNeutral(750);
        setTimeout(() => {
            const auData = JSON.parse(auJson);
            auData.forEach(({ id, intensity, duration, explanation = "" }) => {
                this.scheduleChange(id, intensity * 90, duration, 0, explanation);
            });
        }, 800);
    }
}
