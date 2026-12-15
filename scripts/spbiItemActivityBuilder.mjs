import { parseItemPowers, parseItemUses } from './spbiItemParser.mjs';
import { parseActivities, parseTarget } from './spbiActivityParser.mjs';
import { getCapabilities, resolveCapability } from './spbiCapabilities.mjs';
import { parseActivatedItemEffects, parseWeaponActivation, parseRecurringItemPower } from './spbiItemEffectParser.mjs';
import { protectDeferredActivities, buildEffect } from './spbiEffectBuilder.mjs';

const escapeHTML = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const activationTypes = { action: 'action', 'bonus action': 'bonus', reaction: 'reaction' };
const labels = { attack: 'Spell Attack', save: 'Saving Throw', damage: 'Damage', heal: 'Healing', check: 'Ability Check', utility: 'Use' };
const normalize = text => text.trim().toLowerCase();

async function findSpell(name, rules) {
    const pack = game.packs.get(rules === '2014' ? 'dnd5e.spells' : 'dnd5e.spells24');
    if (!pack) return null;
    const index = await pack.getIndex();
    const matches = index.filter(entry => entry.type === 'spell' && normalize(entry.name) === normalize(name));
    if (matches.length !== 1) return null;
    const spell = await pack.getDocument(matches[0]._id);
    if (spell?.type !== 'spell' || !spell.uuid || (spell.system.source?.rules && spell.system.source.rules !== rules)) return null;
    return spell;
}

// A pool is configured by phase 3. Assign its cost only where the text establishes a link.
function powerCost(power, resource, count, explicitCost) {
    if (resource?.ambiguous || resource?.unavailable) return null;
    if (explicitCost !== undefined && resource?.kind !== 'charges') return null;
    if (resource?.singleUse || resource?.kind === 'doses' || resource?.kind === 'limited') {
        return count === 1 ? { value: 1 } : null;
    }
    if (resource?.kind === 'charges') {
        if (explicitCost !== undefined) return explicitCost > 0 && explicitCost <= resource.capacity ? { value: explicitCost } : null;
        if (/\bwithout (?:expending|spending|consuming) (?:any |a |one |\d+ )?charges?\b/i.test(power.text) || /\bat will\b/i.test(power.text) && !/\b(?:expend|spend|consume)\b/i.test(power.text)) return { value: 0 };
        if (power.trigger && /\b(?:expend|spend|consume)\b[^.!?\n]*\bcharges?\b/i.test(power.trigger)) return { value: 0 }; // The charge was spent by the triggering action.
        if (!/\b(?:expend|spend|consume)\b[^.!?\n]*\bcharges?\b/i.test(power.text)) return null;
        const local = parseItemUses({ kind: '', description: `Charges: ${resource.capacity}\n${power.text}` });
        if (local.costs.length !== 1) return null;
        return { value: local.costs[0], max: local.variableMax };
    }
    if (/\b(?:expend|spend|consume)\b[^.!?\n]*\bcharges?\b|\b(?:once|twice|\d+ times) (?:per|each|a) (?:day|(?:short|long) rest)\b/i.test(power.text)) return null;
    return { value: 0 };
}

function consumption(cost) {
    return { spellSlot: false, scaling: cost?.max ? { allowed: true, max: String(cost.max) } : { allowed: false },
        targets: cost?.value ? [{ type: 'itemUses', target: '', value: String(cost.value), ...(cost.max ? { scaling: { mode: 'amount', formula: '1' } } : {}) }] : [] };
}

// Use the shared language parser, but do not inherit spell slots, cantrip scaling, or effect application.
function directAction(power) {
    if (power.deferred || power.castReference || power.activationAmbiguous || !power.direct.length) return null;
    const { actions } = parseActivities(power.text, 1);
    if (actions.length !== 1) return null; // Compound/alternate uses need an unambiguous resolution order.
    const action = actions[0];
    if (!power.direct.includes(action.type) || action.secondary || action.trigger) return null;
    if (['damage', 'heal'].includes(action.type) && !action.parts?.length) return null;
    // Never use the wearer's spell DC for an item unless the text actually specifies it.
    if (['save', 'check'].includes(action.type) && !action.dc && !/\b(?:your|the wearer['’]s|the wielder['’]s) spell save DC\b/i.test(power.text)) return null;
    if (action.parts?.some(part => part.scaling || /@mod/.test(part.bonus || ''))) return null;
    return action;
}

function configureRoll(activity, action) {
    if (action.target) activity.target = { ...action.target, override: true };
    if (action.type === 'attack') {
        activity.attack = { ability: '', type: { value: action.attack, classification: 'spell' } };
        activity.damage = { includeBase: false, parts: action.parts };
    } else if (action.type === 'save') {
        activity.save = { ability: [action.ability], dc: { calculation: action.dc ? '' : 'spellcasting', formula: action.dc || '' } };
        activity.damage = { parts: action.parts, onSave: action.half ? 'half' : 'none' };
    } else if (action.type === 'check') {
        activity.check = { ability: action.ability, associated: action.skill ? [action.skill] : [], dc: { calculation: action.dc ? '' : 'spellcasting', formula: action.dc || '' } };
    } else if (action.type === 'damage') activity.damage = { parts: action.parts, critical: { allow: false } };
    else if (action.type === 'heal') activity.healing = action.parts[0];
}

async function configureCast(activity, power, spellName, cost, rules) {
    if (power.deferred || !cost || power.activationAmbiguous) return false;
    const spell = await findSpell(spellName, rules);
    if (!spell) return false;
    const baseLevel = Number(spell.system.level);
    if (!Number.isInteger(baseLevel) || baseLevel < 0 || baseLevel > 9) return false;
    const levels = [...new Set([...power.text.matchAll(/\bcast\b[^.!?\n]{0,100}?\bat (\d+)(?:st|nd|rd|th)[ -]level\b|\bcast (?:the )?(\d+)(?:st|nd|rd|th)[ -]level version\b/gi)].map(m => Number(m[1] || m[2])))];
    if (!levels.length && /\b\d+(?:st|nd|rd|th)[ -]level\b/i.test(power.text)) return false;
    if (levels.length > 1) return false;
    const level = levels[0] ?? baseLevel;
    if (level < baseLevel || level > 9) return false;
    // A variable cost maps to upcasting only for an explicit one-charge-per-level rule.
    const upcast = /\b(?:increase|increases) (?:the )?(?:spell(?:'s)? (?:slot )?level|level of the spell) by (?:one|1) for each additional charge\b|\beach additional charge increases (?:the )?(?:spell(?:'s)? (?:slot )?level|level of the spell) by (?:one|1)\b/i.test(power.text);
    if (cost.max && (!upcast || cost.value !== 1 || level !== baseLevel || baseLevel < 1 || baseLevel >= 9)) return false;
    if (!cost.max && /\b(?:higher level|higher-level|additional charge|each charge|spell slot level)\b/i.test(power.text)) return false;
    if (/\b(?:requires?|must provide|must supply) (?:the |any |its )?(?:verbal|somatic|material|spell) components?\b/i.test(power.text)) return false;
    const saves = [...new Set([...power.text.matchAll(/\b(?:spell save DC|save DC|DC)\s*(\d+)\b/gi)].map(m => m[1]))];
    const attacks = [...new Set([...power.text.matchAll(/(?:\+?(\d+)\s+(?:bonus )?(?:to )?spell attack(?: bonus| rolls?)?\b|\bspell attack bonus (?:of )?\+?(\d+)\b)/gi)].map(m => m[1] || m[2]))];
    if (saves.length > 1 || attacks.length > 1) return false;
    const abilities = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };
    const ability = power.text.match(/\b(?:using (?:your )?(strength|dexterity|constitution|intelligence|wisdom|charisma) as (?:your|the) spellcasting ability|spellcasting ability is (strength|dexterity|constitution|intelligence|wisdom|charisma))\b/i);
    const abilityId = ability ? abilities[(ability[1] || ability[2]).toLowerCase()] : undefined;
    activity.type = 'cast';
    if (cost.max) activity.consumption.scaling.max = String(Math.min(cost.max, 10 - baseLevel));
    activity.spell = { uuid: spell.uuid, level, spellbook: false, ...(abilityId ? { ability: abilityId } : {}),
        properties: ['vocal', 'somatic', 'material'], challenge: { override: !!(saves.length || attacks.length), save: saves[0] || '', attack: attacks[0] || '' } };
    if (!power.name && spell.name) activity.name = spell.name;
    if (!power.activation) delete activity.activation; // Inherit the linked spell's casting time.
    delete activity.range;
    delete activity.target;
    return true;
}

export async function addItemActivities(system, type, parsed, resource, manualIds, warnings, passiveGroups = [], effects = []) {
    if (!['weapon', 'equipment', 'consumable', 'tool'].includes(type) || system.type?.value === 'ammo') return;
    const powers = parseItemPowers(parsed).filter(power => !passiveGroups.some(group => group.name === power.name && group.text === power.text.trim()));
    if (!powers.length) return;
    const entries = [];
    const assigned = new Set();
    for (const power of powers) {
        const choices = !power.deferred && power.choices.length ? power.choices : [null];
        for (const choice of choices) {
            const spellName = choice?.name || (power.spells.length === 1 && !/^(?:its|this|that)\b/i.test(power.spells[0]) ? power.spells[0] : null) || (power.castReference && ['scroll', 'spell scroll'].includes(parsed.kind) && parsed.base ? parsed.base : null);
            const cost = powerCost(power, resource, powers.length, choice?.cost);
            const weaponActivation = type === 'weapon' ? parseWeaponActivation(power) : null;
            const conditionalWeaponDamage = type === 'weapon' && !power.direct.some(t => ['attack','save','check','heal'].includes(t)) && /\b(?:while|when)\b[^.!?]*\b(?:active|activated|ignited|ablaze|lit)\b[^.!?]*\b(?:extra|additional)\b[^.!?]*\bdamage\b/i.test(power.text);
            const recurring = parseRecurringItemPower(power);
            const action = !recurring && !weaponActivation && !conditionalWeaponDamage && !spellName && cost && !cost.max ? directAction(power) : null;
            const id = foundry.utils.randomID();
            const name = choice ? (power.name ? `${power.name}: ${choice.name}` : choice.name) : power.name || spellName || labels[action?.type] || 'Use';
            const activity = { _id: id, name, type: action?.type || 'utility',
                activation: { type: activationTypes[power.activation] || 'special', value: power.activation ? 1 : null, ...(power.trigger ? { condition: power.trigger } : {}), override: true },
                consumption: consumption(cost),
                range: { units: 'spec', override: true },
                description: { value: `<p>${escapeHTML(power.text).replace(/\n/g, '</p><p>')}</p>`, chatFlavor: escapeHTML(power.text) },
                visibility: { requireMagic: parsed.rarities.length > 0 || parsed.attunement, requireAttunement: parsed.attunement } };
            if (power.range) activity.range = { units: 'ft', value: power.range, override: true };
            if (power.chosenCreatures) activity.target = { affects: { type: 'creature', choice: true }, override: true, prompt: false };
            else if (!power.deferred) {
                const target = parseTarget(power.text);
                if (target) activity.target = { ...target, override: true };
            }
            if (action) {
                configureRoll(activity, action);
                if (action.effects?.length) activity.description.chatFlavor += '\nApply the other effects as described; they are not automated by this activity.';
            }
            if (spellName && await configureCast(activity, power, spellName, cost, system.source.rules)) {
                // The linked spell consumes the item's pool through the Cast Activity, not an actor slot.
            } else if (spellName || power.castReference || !action) {
                activity.type = 'utility';
                // A manual reminder must not create an inferred template, or trigger another attack.
                if (activity.target?.template) delete activity.target.template;
                activity.description.chatFlavor = `Manual resolution: ${activity.description.chatFlavor}`;
                if (spellName || power.castReference) warnings.push(`${name}: spell link or casting parameters not fully recognized. Resolve manually.`);
            }
            // The core Teleport Activity plans the initial move from the chat card.
            // Return-to-origin and other later events remain manual.
            const teleport = power.text.match(/\b(?:you can|you may|to) teleport(?: yourself)? (?:up to|to (?:an? )?(?:unoccupied )?space (?:you can see )?within) (\d+) (?:feet|foot|ft\.?)(?=\s|[.,;]|$)/i);
            if (teleport && cost && !cost.max && power.activation && !power.activationAmbiguous && !spellName && !power.castReference && !power.direct.length && globalThis.CONFIG?.DND5E?.activityTypes?.teleport && !/\b(?:if|unless|instead|or)\b/i.test(power.text.slice(0,teleport.index))) {
                activity.type = 'teleport';
                activity.teleport = {override:true,units:'ft',value:teleport[1]};
                activity.target = {affects:{type:'self'},override:true,prompt:false};
                activity.range = {units:'self',override:true};
                activity.description.chatFlavor = `${escapeHTML(power.text)}\nSelect only the travelling token. Check destination restrictions and resolve any return movement manually.`;
            }
            // Native self-enchantments toggle on repeated use. Only use this for
            // a free, explicit toggle on an unambiguous weapon attack.
            if (weaponActivation?.toggle && cost?.value === 0 && !cost.max) {
                const attacks = Object.values(system.activities || {}).filter(a => a.type === 'attack');
                const otherAttacks = powers.some(p => p !== power && p.direct.includes('attack'));
                if (attacks.length === 1 && attacks[0].damage?.includeBase !== false && attacks[0].attack?.type?.classification !== 'spell' && !otherAttacks) {
                    const effect = {_id:foundry.utils.randomID(), type:'enchantment', name:`${parsed.name}: ${power.name || 'Activated Weapon'}`,
                        transfer:false, disabled:false, img:'icons/svg/aura.svg',
                        system:{magical:system.properties?.includes('mgc') === true, changes:weaponActivation.parts.map(part => ({_id:foundry.utils.randomID(), key:'activities[attack].damage.parts', type:'add', value:JSON.stringify(part)}))},
                        description:`<p>${escapeHTML(power.text)}</p>`};
                    effects.push(effect);
                    activity.type = 'enchant';
                    activity.enchant = {self:true};
                    activity.restrictions = {type:'weapon', allowMagical:true};
                    activity.effects = [{_id:effect._id}];
                    activity.target = {affects:{type:'self'}, override:true, prompt:false};
                    activity.range = {units:'self', override:true};
                    activity.description.chatFlavor = `${escapeHTML(power.text)}\nUse again to end the enchantment. Other ending conditions and lighting are manual.`;
                }
            }
            // Bind effects only to a resolved use, never to an unrelated inherited attack.
            if (cost && !cost.max && !weaponActivation && !spellName && !power.castReference && !power.deferred) {
                const semantic = parseActivatedItemEffects(power, parsed, system, action);
                const self = semantic.length && semantic.every(effect => effect.subject === 'source');
                // A heal aimed at somebody else cannot also apply a self buff.
                const compatible = !self || ((!action || action.type === 'utility' || activity.target?.affects?.type === 'self') && !activity.target?.template && (!activity.target?.affects?.type || activity.target.affects.type === 'self'));
                if (compatible) {
                    const groups = new Map();
                    for (const effect of semantic) {
                        const data = buildEffect({name: parsed.name}, {...effect, name: power.name || effect.name}, getCapabilities(), foundry.utils.randomID);
                        if (!data.system.changes.length && !data.statuses.length) continue;
                        data.system.magical = system.properties?.includes('mgc') === true;
                        if (effect.duration.type === 'timedExpiry') data.duration.expiry = 'turnStart';
                        const key = JSON.stringify(effect.duration);
                        const previous = groups.get(key);
                        if (previous) {
                            for (const change of data.system.changes) {
                                if (!previous.system.changes.some(c => c.key === change.key && c.type === change.type && c.value === change.value && c.conditions === change.conditions)) previous.system.changes.push(change);
                            }
                            previous.statuses = [...new Set([...previous.statuses, ...data.statuses])];
                            previous.description += data.description;
                        } else groups.set(key, data);
                    }
                    for (const data of groups.values()) {
                        effects.push(data);
                        (activity.effects ??= []).push({_id:data._id, ...(activity.type === 'save' ? {onSave:false} : {})});
                    }
                    if (self && activity.effects?.length) {
                        activity.target = {affects:{type:'self'}, override:true, prompt:false};
                        activity.range = {units:'self', override:true};
                    }
                    if (groups.size === 1 && semantic.length) {
                        const duration = semantic[0].duration;
                        if (duration.type === 'timedExpiry') activity.duration = {value:String(duration.value), units:duration.unit, concentration:false, override:true};
                        else activity.duration = {units:'spec', expiry:`${duration.subject}${duration.edge === 'start' ? 'Start' : 'End'}`, concentration:false, override:true};
                    }
                    if (activity.effects?.length) {
                        activity.description.chatFlavor = activity.description.chatFlavor.replace(/^Manual resolution: /, '').replace('\nApply the other effects as described; they are not automated by this activity.', '');
                        activity.description.chatFlavor += '\nApply the linked effect as appropriate; resolve any remaining instructions manually.';
                    }
                }
            }
            if (recurring && cost && !cost.max && !power.activationAmbiguous && !spellName && !power.castReference && !system.uses?.autoDestroy && !activity.effects?.length && activity.type === 'utility' && (!recurring.initial || (Array.isArray(globalThis.CONFIG?.statusEffects) ? globalThis.CONFIG.statusEffects.some(e=>e.id===recurring.initial.condition) : globalThis.CONFIG?.statusEffects?.[recurring.initial.condition]))) {
                const rollId = foundry.utils.randomID();
                const dice = /^(\d+)d(\d+)$/i.exec(recurring.formula || '');
                const part = {number:dice?Number(dice[1]):0,denomination:dice?Number(dice[2]):0,bonus:dice?'':recurring.formula,types:[recurring.damageType]};
                const roll = {_id:rollId,type:recurring.type,name:`${name}: Each Turn`,activation:{type:'special',value:0,override:true,condition:`At the ${recurring.edge} of each of ${recurring.subject==='source'?'your':"the affected creature’s"} turns while the effect lasts.`},consumption:consumption({value:0}),target:{affects:{type:'self'},override:true,prompt:false},range:{units:'self',override:true},description:{chatFlavor:'Resolve only while the linked effect is active.'},visibility:{requireMagic:activity.visibility.requireMagic,requireAttunement:activity.visibility.requireAttunement}};
                if (recurring.initial) {
                    activity.type='save';
                    activity.save={ability:[recurring.initial.ability],dc:{calculation:'',formula:recurring.initial.dc}};
                    activity.damage={parts:[],onSave:'none'};
                    roll.target={affects:{type:'creature',count:'1'},override:true,prompt:false};
                    roll.range={units:'spec',override:true};
                    roll.description.chatFlavor='Target only the affected creature. Resolve only while the linked effect is active.';
                }
                if (roll.type==='heal') roll.healing=part;
                else if (roll.type==='save') {
                    roll.save={ability:[recurring.initial.ability],dc:{calculation:'',formula:recurring.initial.dc}};
                    roll.damage={parts:[],onSave:'none'};
                    roll.description.chatFlavor+=' On a successful save, remove the linked effect.';
                } else roll.damage={parts:[part],critical:{allow:false}};
                const caps=getCapabilities();
                const schema=globalThis.CONFIG?.DND5E?.activityTypes?.[roll.type]?.documentClass?.schema?.fields;
                const capability={heal:'recurringHealing',damage:'recurringDamage',save:'recurringSave'}[roll.type];
                const provider=resolveCapability(capability,caps);
                const auto=provider==='midi-dae' && schema?.isOverTimeFlag && schema?.overTimeProperties?.fields?.turnChoice && schema?.overTimeProperties?.fields?.rollAs && schema?.overTimeProperties?.fields?.saveRemoves && schema?.midiProperties?.fields?.identifier && schema?.midiProperties?.fields?.otherActivityCompatible;
                const effect=buildEffect({name:parsed.name},{type:recurring.initial?'condition':capability,condition:recurring.initial?.condition,name:power.name || 'Recurring Effect',description:power.text,duration:recurring.duration},caps,foundry.utils.randomID);
                effect.system.magical=system.properties?.includes('mgc')===true;
                effect.duration.expiry='turnStart';
                if (auto) {
                    const identifier=`spbi-${rollId.toLowerCase()}`;
                    roll.isOverTimeFlag=true;
                    roll.overTimeProperties={turnChoice:recurring.edge,rollAs:recurring.initial?'source':'target',saveRemoves:!!recurring.removeOnSave};
                    roll.midiProperties={identifier,otherActivityCompatible:false};
                    effect.system.changes.push({_id:foundry.utils.randomID(),key:'flags.midi-qol.ActivityOverTime',type:'override',value:identifier});
                }
                effect.description += '<p>If periodic automation is unavailable, use the separate Each Turn activity manually. Do not roll it twice.</p>';
                effects.push(effect);
                activity.effects=[{_id:effect._id,...(recurring.initial?{onSave:false}:{})}];
                activity.target={affects:recurring.initial?{type:'creature',count:'1'}:{type:'self'},override:true,prompt:false};
                activity.range=recurring.initial?{units:'ft',value:recurring.initial.range,override:true}:{units:'self',override:true};
                activity.duration={value:String(recurring.duration.value),units:recurring.duration.unit,concentration:false,override:true};
                activity.description.chatFlavor=`${escapeHTML(power.text)}\nApply the linked effect${recurring.initial?' only on a failed save':''}. Resolve each turn using the separate Activity if automation is unavailable.`;
                (system.activities ??= {})[rollId]=roll;
                entries.push({action:{trigger:'recurring item power'},activity:roll});
            }
            if (!cost) {
                activity.description.chatFlavor = `Resource cost not assigned; resolve consumption manually. ${activity.description.chatFlavor}`;
                warnings.push(`${name}: resource cost is ambiguous. Review manually.`);
            } else if (cost.value) assigned.add(`${cost.value}:${cost.max || ''}`);
            if (!power.name && entries.some(e => e.activity.name === activity.name)) {
                const stem = activity.name;
                let suffix = 2;
                while (entries.some(e => e.activity.name === `${stem} ${suffix}`)) suffix++;
                activity.name = `${stem} ${suffix}`;
            }
            (system.activities ??= {})[id] = activity;
            entries.push({ action: { trigger: 'independent item power' }, activity });
        }
    }
    // Replace only the phase-3 placeholders whose costs are now associated with a power.
    // Never remove inherited attacks or other activities, including when a cost remains ambiguous.
    for (const id of manualIds) {
        const old = system.activities[id];
        const cost = old?.consumption?.targets?.[0];
        const key = `${cost?.value}:${old?.consumption?.scaling?.max || ''}`;
        if (assigned.has(key)) delete system.activities[id];
    }
    // Independent item powers must not be automatically linked as extra damage by Midi-QOL.
    protectDeferredActivities(entries, getCapabilities());
}
