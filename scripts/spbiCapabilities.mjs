// Ordered, explicit allowlist. Unimplemented capabilities always resolve manually.
export const EFFECT_CAPABILITIES = Object.freeze({
    rollRule:['core'], condition:['core'], armorClass:['core'], movementBonus:['core'], movementMultiplier:['core'],
    movementSpeed:['core'], damageResistance:['core'], damageImmunity:['core'], damageVulnerability:['core'],
    conditionImmunity:['core'], attackBonus:['core'], saveBonus:['core'], checkBonus:['core'],
    damageBonus:[], maxHP:['core'], abilityScore:['core'], spellDC:['core'], initiativeBonus:['core'], walkingSpeed:['core'], walkingMultiplier:['core'], sense:['core'], size:[],
    attackMode:['core'], saveMode:['core'], checkMode:['core'], skillMode:['core'], skillBonus:['core'], abilityRollMode:['core'], nextSkill:['midi-dae'], turnExpiry:['core'], timedExpiry:['core'],
    nextAttack:['midi-dae'], nextWeaponAttack:[], nextHit:['midi-dae'], isAttacked:['midi-dae'], isDamaged:['midi-dae'],
    nextSpell:['midi-dae'], nextReaction:['midi-dae'], nextSave:['midi-dae'], nextSuccessfulSave:['midi-dae'],
    movementExpiry:['midi-dae'], recurringDamage:['midi-dae'], recurringHealing:['midi-dae'], recurringSave:['midi-dae'],
    regionEffect:[], regionDamage:[], voluntaryMovement:[], opportunityAttackProvoked:[],
    opportunityAttackMade:[], opportunityAttackHit:[], thirdPartyReaction:[], deferredDamage:[]
});
export function getCapabilities(game=globalThis.game) {
    const active = id => game?.modules?.get(id)?.active === true;
    // These are the dnd5e 6 release lines, not merely installed modules.
    const version = id => game?.modules?.get(id)?.version || '';
    const supported = (id, minor, patch=0) => {
        const m=/^14\.(\d+)\.(\d+)$/.exec(version(id));
        return active(id) && !!m && (+m[1]>minor || (+m[1]===minor && +m[2]>=patch));
    };
    const midi = supported('midi-qol',7,4);
    const dae = supported('dae',6,2);
    return {core:true, midi, 'midi-dae':midi && dae, gambit:active('gambits-premades')};
}
export function resolveCapability(type, capabilities) {
    return EFFECT_CAPABILITIES[type]?.find(provider=>capabilities[provider]) || 'manual';
}
