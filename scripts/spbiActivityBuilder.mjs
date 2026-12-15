import {parseActivities} from './spbiActivityParser.mjs';
import {getCapabilities} from './spbiCapabilities.mjs';
import {buildEffect, protectDeferredActivities} from './spbiEffectBuilder.mjs';
export function supportsActivities(game) {
    return Number(game.release?.generation)===14 && game.system?.id==='dnd5e' && /^6\./.test(game.system.version);
}
export function addActivities(spell, text, randomID) {
    const system=spell.system;
    if (system.activation?.cost !== undefined) {
        system.activation.value=Number(system.activation.cost);
        delete system.activation.cost;
    }
    if (system.target?.type) {
        system.target={template:{type:system.target.type,size:String(system.target.value),units:system.target.units || 'ft'}};
    }
    const capabilities=getCapabilities();
    const spellTarget=system.target || (system.range?.units==='self'?{affects:{type:'self'}}:undefined);
    const parsed=parseActivities(text,system.level,spellTarget,system.duration);
    if (parsed.target) system.target=parsed.target;
    if (!system.target && system.range?.units==='self') system.target={affects:{type:'self'}};
    system.activities={};
    const entries=[];
    for (const [i,a] of parsed.actions.entries()) {
        const id=randomID();
        const activity={_id:id,type:a.type,name:a.name || ({attack:'Spell Attack',save:'Saving Throw',damage:'Damage',heal:'Healing',check:'Ability Check',utility:'Cast'})[a.type],sort:(i+1)*1000,
            consumption:{spellSlot:Number(system.level)>0 && !a.secondary,targets:[]}};
        // The first activity inherits the spell target, including an area in the Range header.
        if (i===0 && system.target) activity.target={...system.target,override:true};
        else if (a.target) activity.target={...a.target,override:true};
        if (a.noTemplatePrompt) activity.target.prompt=false;
        if (a.projectiles) activity.description={chatFlavor:'Resolve each projectile separately; the target count includes all projectiles.'};
        if (a.secondary) {
            if (!a.target && system.target?.template) activity.target={override:true,affects:{type:'creature'}};
            activity.activation={override:true,type:a.activation || '',value:a.activation?1:0};
            activity.duration={override:true,units:'inst',concentration:false};
            activity.range={override:true,units:'spec'};
        }
        if (a.type==='attack') {
            activity.attack={ability:'',type:{value:a.attack,classification:'spell'}};
            activity.damage={includeBase:false,parts:a.parts};
        } else if (a.type==='save') {
            activity.save={ability:[a.ability],dc:{calculation:a.dc?'':'spellcasting',formula:a.dc||''}};
            activity.damage={parts:a.parts,onSave:a.half?'half':'none'};
        } else if (a.type==='damage') activity.damage={parts:a.parts,critical:{allow:false}};
        else if (a.type==='heal') activity.healing=a.parts[0];
        else if (a.type==='check') activity.check={ability:a.ability,associated:a.skill?[a.skill]:[],dc:{calculation:a.spellDC?'spellcasting':'',formula:a.dc||''}};
        if (a.secondary && a.parts.some(p=>p.scaling)) {
            activity.description={...activity.description,chatFlavor:'Use the original casting level when resolving this activity; no additional spell slot is consumed.'};
        }
        if (a.trigger) {
            activity.activation={override:true,type:a.activation || 'special',value:a.activation?1:0,condition:a.trigger};
            activity.description={...activity.description,chatFlavor:a.trigger};
        }
        for (const effect of a.effects ?? []) {
            const data=buildEffect(spell,effect,capabilities,randomID);
            (spell.effects ??= []).push(data);
            (activity.effects ??= []).push({_id:data._id,...(a.type==='save'?{onSave:false}:{})});
        }
        system.activities[id]=activity;
        entries.push({action:a,activity});
    }
    protectDeferredActivities(entries,capabilities);
    return spell;
}
