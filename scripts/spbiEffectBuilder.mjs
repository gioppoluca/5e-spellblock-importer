import {resolveCapability} from './spbiCapabilities.mjs';

const attackTypes=['mwak','rwak','msak','rsak'];
const specialDurations={nextAttack:'1Attack',nextHit:'1Hit',isAttacked:'isAttacked',isDamaged:'isDamaged',
    nextSpell:'1Spell',nextReaction:'1Reaction',nextSave:'isSave',nextSuccessfulSave:'isSaveSuccess',movementExpiry:'isMoved'};
const movementTypes={flying:'fly',swimming:'swim',climbing:'climb',burrowing:'burrow'};
const labels={condition:'Condition',armorClass:'Armor Class',movementBonus:'Speed Modifier',movementMultiplier:'Speed Modifier',movementSpeed:'Movement Speed',damageResistance:'Damage Resistance',damageImmunity:'Damage Immunity',damageVulnerability:'Damage Vulnerability',conditionImmunity:'Condition Immunity',sense:'Sense',attackMode:'Attack Roll Modifier',saveMode:'Saving Throw Modifier',checkMode:'Ability Check Modifier',skillMode:'Skill Check Modifier',attackBonus:'Attack Roll Bonus',saveBonus:'Saving Throw Bonus',checkBonus:'Ability Check Bonus'};
const escapeHTML=text=>text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

function coreChanges(effect) {
    const change=(key,type,value)=>({key,type,value:String(value)});
    const add=(key,value=effect.value)=>[change(key,'add',value)];
    switch (effect.type) {
        case 'condition': return [];
        case 'armorClass': return add('system.attributes.ac.bonus');
        case 'movementBonus': return add('system.attributes.movement.bonus');
        case 'movementMultiplier': return [change('system.attributes.movement.multiplier','multiply',effect.value)];
        case 'movementSpeed': return [change(`system.attributes.movement.speeds.${movementTypes[effect.movement]}`,'upgrade',effect.value)];
        case 'damageResistance': return add('system.traits.dr.value',effect.damageType);
        case 'damageImmunity': return add('system.traits.di.value',effect.damageType);
        case 'damageVulnerability': return add('system.traits.dv.value',effect.damageType);
        case 'conditionImmunity': return add('system.traits.ci.value',effect.condition);
        case 'sense': return [change(`system.attributes.senses.ranges.${effect.sense}`,'upgrade',effect.value)];
        case 'attackMode': case 'attackBonus': return attackTypes.filter(t=>effect.attackType!=='weapon' || t.endsWith('wak')).map(t=>change(`system.rolls.attack.${t}.${effect.type==='attackMode'?'mode':'bonus'}`,'add',effect.value));
        case 'saveMode': case 'saveBonus': return add(`system.rolls.ability.save.${effect.type==='saveMode'?'mode':'bonus'}`);
        case 'skillMode': return effect.skills.map(skill=>change(`system.skills.${skill}.roll.mode`,'add',effect.value));
        case 'checkMode': case 'checkBonus': return add(`system.rolls.ability.check.${effect.type==='checkMode'?'mode':'bonus'}`);
        default: return [];
    }
}
function nativeDuration(duration) {
    if (duration?.limit) return nativeDuration(duration.limit);
    if (duration?.type==='turnExpiry') return {expiry:`${duration.subject}${duration.edge==='start'?'Start':'End'}`,value:null};
    if (duration?.type==='timedExpiry') return {expiry:null,value:duration.value,units:`${duration.unit}s`};
    return {expiry:null,value:null};
}
export function buildEffect(spell, effect, capabilities, randomID) {
    const statusRegistry=globalThis.CONFIG?.statusEffects;
    const status=effect.type==='condition' && (Array.isArray(statusRegistry)
        ? statusRegistry.find(entry=>entry.id===effect.condition)
        : statusRegistry?.[effect.condition]);
    const provider=effect.type==='condition' && statusRegistry && !status?'manual':resolveCapability(effect.type,capabilities);
    const durationProvider=resolveCapability(effect.duration?.type,capabilities);
    const special=effect.duration?.type==='nextSkill' ? effect.duration.skills.map(skill=>`isSkill.${skill}`) : specialDurations[effect.duration?.type];
    const eventDuration=effect.duration && !['turnExpiry','timedExpiry'].includes(effect.duration.type);
    const manual=provider==='manual' || (eventDuration && durationProvider==='manual');
    const description=effect.description + (eventDuration ? ' Remove this effect when the stated event occurs if automated expiry is unavailable.' : '')
        + (manual && !eventDuration && effect.type!=='opportunityAttackProvoked' && effect.type!=='voluntaryMovement' ? ' Resolve manually.' : '');
    const changes=provider==='core'?coreChanges(effect):[];
    const data={_id:randomID(),type:'base',name:`${spell.name}: ${effect.name || (effect.type==='condition'?effect.condition[0].toUpperCase()+effect.condition.slice(1):labels[effect.type]) || 'Conditional Effect'}`,
        img:status?.img || spell.img || 'icons/svg/aura.svg',transfer:false,disabled:false,
        system:{magical:true,changes:changes.map(c=>({...c,_id:randomID()}))},
        statuses:provider==='core' && effect.type==='condition'?[...new Set([effect.condition,...(status?.statuses ?? [])])]:[],
        description:`<p>${escapeHTML(description)}</p>`,duration:nativeDuration(effect.duration)};
    if (special && durationProvider==='midi-dae') data.flags={dae:{specialDuration:Array.isArray(special)?special:[special]}};
    return data;
}

// A deferred roll must not be discovered by Midi as an automatic Other Activity.
// This is an interop safeguard, not an automation provider.
export function protectDeferredActivities(entries, capabilities) {
    if (!capabilities.midi) return;
    const deferred=action=>Boolean(action.trigger || action.noTemplatePrompt || action.name==='Repeat Attack');
    if (!entries.some(({action})=>deferred(action))) return;
    const hasImmediateSecondary=entries.some(({action})=>action.secondary && !deferred(action));
    for (const {action,activity} of entries) {
        // If Midi leaves the native Activity classes untouched, do not emit its fields.
        const schema=globalThis.CONFIG?.DND5E?.activityTypes?.[activity.type]?.documentClass?.schema?.fields;
        if (deferred(action) && schema?.midiProperties?.fields?.otherActivityCompatible) {
            activity.midiProperties={...activity.midiProperties,otherActivityCompatible:false};
        }
        if (!hasImmediateSecondary && !action.secondary && schema?.otherActivityId) activity.otherActivityId='none';
    }
}
