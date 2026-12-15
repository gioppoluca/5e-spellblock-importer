import { skills, conditions, parseEffectDuration } from './spbiEffectParser.mjs';
import { splitItemPowers, parseItemProperties } from './spbiItemParser.mjs';

const abilities = { strength:'str', dexterity:'dex', constitution:'con', intelligence:'int', wisdom:'wis', charisma:'cha' };
const damageTypes = 'acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder';
const normalize = text => text.replace(/\*\*|__|\*/g, '').replace(/[’‘]/g, "'").trim();
const object = '(?:it|them|(?:this|the|these) (?:magic |magical )?(?:ring|cloak|robe|armor|suit of armor|shield|weapon|sword|blade|staff|wand|rod|boots|gloves|gauntlets|belt|amulet|necklace|pendant|bracers|goggles|helm|helmet|hat|mask|circlet|crown|item|tattoo|brooch|periapt|stone|gem|crystal))';
const scope = `(?:wearing|holding|wielding|attuned to|wearing and attuned to|holding and attuned to) ${object}|you (?:wear|hold|wield|are attuned to) ${object}`;
const rollNames = { 'ac':'armorClass', 'armor class':'armorClass', 'saving throws':'saveBonus', 'ability checks':'checkBonus', 'attack rolls':'attackBonus', 'spell attack rolls':'attackBonus', 'spell save dc':'spellDC', 'initiative rolls':'initiativeBonus' };
const rollPattern = Object.keys(rollNames).sort((a,b)=>b.length-a.length).join('|');

function parseSentence(sentence, item, system, native, sectionText) {
    let text = sentence.toLowerCase().trim();
    const prefix = text.match(new RegExp(`^while (${scope}),\\s*`));
    const suffix = text.match(new RegExp(` while (${scope})$`));
    if (prefix) text = text.slice(prefix[0].length);
    if (suffix) text = text.slice(0, -suffix[0].length);
    // Core gates transfer effects by equipment AND attunement. Never pretend that
    // possession, proximity or activation is equivalent to being equipped.
    if (/\battuned to\b/.test(`${prefix?.[1] || ''} ${suffix?.[1] || ''}`) && !item.attunement) return null;
    if (/\b(?:if|unless|when|whenever|while|until|before|after|against|next|only|or|for \d+|can(?=\s)|may)\b/.test(text)) return null;
    const effect = (type, data) => ({ type, ...data, subject:'source', description:sentence });
    // Roll filters are semantic; the shared builder maps them to native rule changes.
    const attackFilter = words => ({ ...(words.includes('melee') ? {range:'melee'} : words.includes('ranged') ? {range:'ranged'} : {}), ...(words.includes('weapon') ? {classification:'weapon'} : words.includes('spell') ? {classification:'spell'} : {}) });
    const filteredAttack = text.match(/^you (?:gain|have) (?:(?:a )?([+-]?\d+(?:d\d+)?) (bonus|penalty)|(advantage|disadvantage)) (?:to|on) ((?:(?:melee|ranged|weapon|spell) )+)attack rolls$/);
    if (filteredAttack && /^(?:(?:melee|ranged) )?(?:(?:weapon|spell) )?$/.test(filteredAttack[4])) {
        const value = filteredAttack[3] ? (filteredAttack[3] === 'advantage' ? 1 : -1) : (filteredAttack[2] === 'penalty' ? '-' : '') + filteredAttack[1].replace(/^[+-]/,'');
        return [effect('rollRule',{category:'attack',rule:filteredAttack[3]?'advantage':'bonus',value,filter:attackFilter(filteredAttack[4])})];
    }
    let rule = text.match(/^you (?:gain|have) (?:a )?([+-]?\d+(?:d\d+)?) (bonus|penalty) (?:to|on) (\w+) damage rolls$/);
    if (rule && damageTypes.split('|').includes(rule[3])) return [effect('rollRule',{category:'damage',rule:'bonus',value:(rule[2]==='penalty'?'-':'')+rule[1].replace(/^[+-]/,''),filter:{damageType:rule[3]}})];
    rule = text.match(/^you (?:gain|have) (advantage|disadvantage) on (strength|dexterity|constitution|intelligence|wisdom|charisma)(?:-based)? d20 tests$/);
    if (rule) return [effect('rollRule',{category:'d20',rule:'advantage',value:rule[1]==='advantage'?1:-1,filter:{ability:abilities[rule[2]]}})];
    rule = text.match(/^you (?:have|gain) a (minimum|maximum) (?:d20 roll|roll on the d20) of (\d+) on ((?:(?:melee|ranged|weapon|spell) )+)attack rolls$/);
    if (rule && +rule[2]>=1 && +rule[2]<=20 && /^(?:(?:melee|ranged) )?(?:(?:weapon|spell) )?$/.test(rule[3])) return [effect('rollRule',{category:'attack',rule:rule[1],value:rule[2],filter:attackFilter(rule[3])})];
    let m = text.match(new RegExp(`^you (?:gain|have) (?:a )?([+-]?\\d+(?:d\\d+)?) (bonus|penalty) (?:to|on) (?:all )?((?:${rollPattern})(?:(?:,? and |, )(?:${rollPattern}))*)$`));
    if (m) {
        const value = (m[2] === 'penalty' ? '-' : '') + m[1].replace(/^[+-]/, '');
        const targets = m[3].split(/,? and |, /);
        // A native armor enhancement already contributes to AC. Do not duplicate it.
        return targets.flatMap(target => {
            const type = rollNames[target];
            if (type === 'armorClass' && (item.kind === 'armor' || item.kind === 'shield' || ['light','medium','heavy','shield'].includes(system.type?.value))) {
                return native.armorBonus && String(system.armor?.magicalBonus) === value ? [] : [effect(type,{value})];
            }
            return [effect(type,{value,...(target === 'spell attack rolls' ? {attackType:'spell'} : {})})];
        });
    }
    m = text.match(new RegExp(`^you (?:gain|have|are) (resistance|resistant|immunity|immune|vulnerability|vulnerable) to ((?:${damageTypes})(?:(?:,? and |, )(?:${damageTypes}))*) damage$`));
    if (m) return m[2].split(/,? and |, /).map(damageType=>effect(({resistance:'damageResistance',resistant:'damageResistance',immunity:'damageImmunity',immune:'damageImmunity',vulnerability:'damageVulnerability',vulnerable:'damageVulnerability'})[m[1]],{damageType}));
    m = text.match(new RegExp(`^you (?:(?:gain|have|are) (?:immunity|immune) to (?:the )?|(?:can't|cannot) be )(${conditions})(?: condition)?$`));
    if (m) return [effect('conditionImmunity',{condition:m[1]})];
    m = text.match(/^(?:your (strength|dexterity|constitution|intelligence|wisdom|charisma) score (?:is|becomes|is set to) (\d+))$/);
    if (m) {
        const guard = new RegExp(`(?:no effect on you if your ${m[1]}(?: score)? is (?:already )?${m[2]} or higher|no effect on you if your ${m[1]}(?: score)? is (?:already )?higher than ${Number(m[2])-1})`, 'i');
        return [effect('abilityScore',{ability:abilities[m[1]],value:Number(m[2]),operation:guard.test(sectionText)?'upgrade':'override'})];
    }
    m = text.match(/^your (strength|dexterity|constitution|intelligence|wisdom|charisma) score increases by (\d+)(?:,? to a maximum of (\d+))?$/);
    if (m) return [effect('abilityScore',{ability:abilities[m[1]],value:m[3]?`${m[2]} <= ${m[3]}`:m[2],operation:'add'})];
    m = text.match(/^your (?:hit point maximum|maximum hit points) increases? by (\d+)$/);
    if (m) return [effect('maxHP',{value:Number(m[1])})];
    m = text.match(/^you (?:gain|have) (?:a )?(flying|swimming|climbing|burrowing) speed (?:of (\d+) feet|equal to your walking speed)$/);
    if (m) return [effect('movementSpeed',{movement:m[1],value:m[2] || '@attributes.movement.speed'})];
    m = text.match(/^your (?:walking )?speed (?:is )?(increases|decreases|increased|reduced) by (\d+) feet$/);
    if (m) return [effect('walkingSpeed',{value:(/increase/.test(m[1])?1:-1)*Number(m[2])})];
    m = text.match(/^your (?:walking )?speed (?:is )?(doubled|halved)$/);
    if (m) return [effect('walkingMultiplier',{value:m[1]==='doubled'?2:0.5})];
    m = text.match(/^you (?:gain|have) (darkvision|blindsight|tremorsense|truesight) (?:out )?to (?:a range of )?(\d+) feet$/);
    if (m) return [effect('sense',{sense:m[1],value:Number(m[2])})];
    m = text.match(/^you (?:have|gain) (advantage|disadvantage) on (?:all )?(attack rolls|spell attack rolls|weapon attack rolls|saving throws|ability checks)$/);
    if (m) return [effect(m[2].includes('attack')?'attackMode':m[2]==='saving throws'?'saveMode':'checkMode',{value:m[1]==='advantage'?1:-1,attackType:m[2].startsWith('spell')?'spell':m[2].startsWith('weapon')?'weapon':'all'})];
    m = text.match(/^you (?:have|gain) (advantage|disadvantage) on (strength|dexterity|constitution|intelligence|wisdom|charisma) (saving throws|(?:ability )?checks)$/);
    if (m) return [effect('abilityRollMode',{ability:abilities[m[2]],roll:m[3]==='saving throws'?'save':'check',value:m[1]==='advantage'?1:-1})];
    m = text.match(/^you (?:gain|have) (?:a )?([+-]?\d+(?:d\d+)?) (bonus|penalty) (?:to|on) (.+?) (?:skill )?checks$/);
    if (m) {
        const selected = m[3].split(/,? and |, /).map(s=>skills[s.replace(/^(?:strength|dexterity|constitution|intelligence|wisdom|charisma) \((.+)\)$/, '$1')]);
        if (selected.every(Boolean)) return [effect('skillBonus',{skills:selected,value:(m[2]==='penalty'?'-':'')+m[1].replace(/^[+-]/,'')})];
    }
    m = text.match(/^you (?:have|gain) (advantage|disadvantage) on (.+?) (?:skill )?checks$/);
    if (m) {
        const selected = m[2].split(/,? and |, /).map(s=>skills[s.replace(/^(?:strength|dexterity|constitution|intelligence|wisdom|charisma) \((.+)\)$/, '$1')]);
        if (selected.every(Boolean)) return [effect('skillMode',{skills:selected,value:m[1]==='advantage'?1:-1})];
    }
    return null;
}

export function parsePassiveItemEffects(item, system, type) {
    if (!['equipment','weapon'].includes(type)) return [];
    const native = parseItemProperties(item);
    const result = [];
    for (const section of splitItemPowers(item.description)) {
        const text = normalize(section.text);
        if (!text || /^(?:appearance|lore|history|charges?|recharge|recovery|weight|price|cost|properties|damage|ac)$/i.test(section.name)) continue;
        // Keep activated, conditional and mixed powers out of the passive path.
        if (/\b(?:as (?:an action|a bonus action|a reaction)|command word|expend|spend|activate[ds]?|once per|times per|when you|whenever|while active|for \d+ (?:rounds?|minutes?|hours?|days?))\b/i.test(text)) continue;
        const sentences = text.split(/[.!?;]+/).map(s=>s.trim()).filter(Boolean);
        const effects = [];
        let complete = true;
        for (const sentence of sentences) {
            const guard = /^(?:they|it|this [a-z ]+) (?:have|has) no effect on you if your (strength|dexterity|constitution|intelligence|wisdom|charisma)(?: score)? is (?:already )?(?:(\d+) or higher|higher than (\d+))(?: without (?:it|them))?$/i.exec(sentence);
            if (guard && effects.some(e=>e.type==='abilityScore' && e.ability===abilities[guard[1].toLowerCase()] && e.operation==='upgrade' && e.value===(guard[2]?Number(guard[2]):Number(guard[3])+1))) continue;
            const parsed = parseSentence(sentence,item,system,native,text);
            if (parsed === null) { complete = false; break; }
            effects.push(...parsed);
        }
        if (complete && effects.length) result.push({name:section.name, text, effects});
    }
    return result;
}

// Only bind an explicitly activated, bounded modifier to its own power.
// A timed modifier is not a transferable equipment effect.
export function parseActivatedItemEffects(power, item, system, action) {
    if (power.deferred || power.castReference || power.activationAmbiguous || (!action && power.direct.length)) return [];
    const text = normalize(power.text).replace(/\s+/g, ' ').replace(/\bfor the next (?=\d+|one\b)/gi, 'for ');
    const native = parseItemProperties(item);
    const result = [];
    const sentences = text.split(/[.!?;]+/).map(s => s.trim()).filter(Boolean);
    const activation = /^(?:(?:as (?:an action|a bonus action|a reaction),? you can |you can use (?:an action|a bonus action|a reaction) to )(?:expend (?:one|a|\d+) charges? to )?|when you (?:drink|consume) (?:this potion|it),? |(?:after|upon) drinking (?:this potion|it),? )/i;
    const explicit = sentences.some(s => activation.test(s)) || !!power.activation || action?.type === 'save' || action?.type === 'attack';
    if (/\b(?:while activated|while active|until deactivated|until you deactivate|until you (?:speak|remove)|up to a total of|total of \d+ minutes|concentration)\b/i.test(text)) return [];
    if (!explicit) return [];
    for (const sentence of sentences) {
        let clause = sentence.replace(activation, '');
        if (sentence !== clause && /^(?:gain|have|are|become|double)\b/i.test(clause)) clause = 'you ' + clause;
        const duration = parseEffectDuration(clause.toLowerCase());
        if (!duration || !['timedExpiry', 'turnExpiry'].includes(duration.type) || duration.value === 0) continue;
        // Require the duration to qualify this exact predicate, not an adjacent event.
        const suffix = / (?:for (?:\d+|one) (?:rounds?|minutes?|hours?|days?|seconds?)|(?:until|before) the (?:start|end) of (?:your|(?:the target|the creature|its|their)(?:'s)?) next turn)$/i;
        const prefix = /^(?:for (?:\d+|one) (?:rounds?|minutes?|hours?|days?|seconds?),? )/i;
        if (!suffix.test(clause) && !prefix.test(clause)) continue;
        clause = clause.replace(suffix, '').replace(prefix, '');
        // A self modifier on a target-directed attack/save needs a different recipient.
        if (!action || action.type === 'utility' || action.type === 'heal') {
            if (/^(?:you |your )/i.test(clause) && (duration.type !== 'turnExpiry' || duration.subject === 'source')) {
                const selfClause = clause.replace(/^you double your (walking )?speed$/i, 'your walking speed is doubled');
                const status = new RegExp(`^you (?:are|become|gain the) (${conditions})(?: condition)?$`, 'i').exec(selfClause);
                const parsed = status ? [{type:'condition', condition:status[1].toLowerCase(), subject:'source'}] : parseSentence(selfClause, item, system, native, selfClause);
                if (parsed?.length) result.push(...parsed.map(effect => ({...effect, duration, description:sentence})));
            }
        }
        if (action?.type === 'save' || action?.type === 'attack') {
            const gate = action.type === 'save' ? 'on a failed save' : 'on a hit';
            // Never attach a success-only or conditional status to a failed-save link.
            const match = new RegExp(`^${gate},? (?:the target|the creature) (?:is|becomes|is knocked|is rendered) (${conditions})$`, 'i').exec(clause);
            const combined = new RegExp(`^${gate},? (?:the target|the creature) takes [^,;]+ damage(?:,)? and (?:is|becomes) (${conditions})$`, 'i').exec(clause);
            const condition = (match || combined)?.[1]?.toLowerCase();
            if (condition && !/\b(?:or|if|unless|instead)\b/i.test(clause)) result.push({type:'condition', condition, subject:'target', duration, description:sentence});
            // Reuse the same modifier vocabulary for explicit failed-save/on-hit predicates.
            const target = new RegExp(`^${gate},? (?:the target|the creature) (has|gains|is) (.+)$`, 'i').exec(clause);
            if (target && !condition) {
                const verb = {has:'have', gains:'gain', is:'are'}[target[1].toLowerCase()];
                const parsed = parseSentence(`you ${verb} ${target[2]}`, item, system, native, clause);
                if (parsed?.length) result.push(...parsed.map(effect => ({...effect, subject:'target', duration, description:sentence})));
            }
        }
    }
    // Do not mix recipients or silently turn self buffs into target effects.
    if (new Set(result.map(e => e.subject)).size > 1) return [];
    return result;
}

// A switched-on weapon damage part belongs to that weapon, not to the actor's rolls.
// This pattern describes an activation state, rather than a new damage roll.
export function parseWeaponActivation(power) {
    const text = normalize(power.text).replace(/\s+/g, ' ');
    const weapon = '(?:(?:this|the) (?:magic |magical )?(?:weapon|sword|blade|axe|dagger|bow|staff|hammer|mace|spear|rapier|club))';
    const match = new RegExp(`(?:^|[.!?] )while ${weapon} is (?:active|activated|ignited|ablaze|lit), (?:it|${weapon}) deals (?:an? )?(?:extra|additional) (\\d+)d(\\d+) (${damageTypes}) damage(?: to (?:any|a) (?:target|creature) it hits| on (?:a|every) hit)?(?=[.!?]|$)`, 'gi');
    const matches = [...text.matchAll(match)];
    const parts = matches.map(m => ({number:Number(m[1]), denomination:Number(m[2]), types:[m[3].toLowerCase()]}));
    if (!parts.length) return null;
    const action = power.activation;
    const sameActivation = action && new RegExp(`(?:use (?:an?|your) ${action} to|as (?:an?|your) ${action},? you can) (?:speak [^.!?]*?command word again|deactivate ${weapon})`, 'i').test(text);
    const start = /\b(?:speak [^.!?]*?command word|activate (?:this|the) (?:magic |magical )?(?:weapon|sword|blade|axe|dagger|bow|staff|hammer|mace|spear|rapier|club))\b/i.test(text.slice(0, matches[0].index));
    const explicitPair = action && new RegExp(`^(?:as (?:an?|your) ${action},? you can|you can use (?:an?|your) ${action} to) activate ${weapon}\\. .+\\. (?:as (?:an?|your) ${action},? you can|you can use (?:an?|your) ${action} to) deactivate ${weapon}\\.?$`, 'i').test(text) && [...text.matchAll(/\b(?:as|use) (?:an?|your) (?:bonus action|action|reaction)\b/gi)].length === 2;
    return {parts, toggle:!!(sameActivation && start && (!power.activationAmbiguous || explicitPair) && !power.deferred && !power.castReference && !/\b(?:once per|times per|for \d+|concentration|critical hit)\b/i.test(text))};
}

// Recognize bounded recurring rolls separately from the initial use. Reject
// additional clauses rather than treating qualified recurrence as unconditional.
export function parseRecurringItemPower(power) {
    const text = normalize(power.text).replace(/\s+/g,' ');
    const self = text.match(new RegExp(`^(?:as (?:an action|a bonus action|a reaction),? you can (?:expend|spend) (?:one|a|\\d+) charges? to |as (?:an action|a bonus action|a reaction),? you can )activate (?:this|the) [a-z ]+\\. For (\\d+|one) (rounds?|minutes?|hours?),? you (regain|take) (\\d+d\\d+|\\d+) (hit points|(?:${damageTypes}) damage) at the (start|end) of each of your turns\\.?$`, 'i'));
    if (self && Number(self[1].toLowerCase()==='one'?1:self[1]) > 0) {
        const healing = self[3].toLowerCase()==='regain';
        if (healing !== (self[5].toLowerCase()==='hit points')) return null;
        return {subject:'source', type:healing?'heal':'damage', formula:self[4], damageType:healing?'healing':self[5].toLowerCase().split(' ')[0], edge:self[6].toLowerCase(), duration:{type:'timedExpiry',value:self[1].toLowerCase()==='one'?1:Number(self[1]),unit:self[2].toLowerCase().replace(/s$/,'')}};
    }
    const target = text.match(new RegExp(`^as (?:an action|a bonus action|a reaction),? you can (?:(?:expend|spend) (?:one|a|\\d+) charges? to )?choose one creature within (\\d+) (?:feet|foot)\\. (?:it|the target|the creature) must make a DC (\\d+) (${Object.keys(abilities).join('|')}) saving throw\\. On a failed save, (?:it|the target|the creature) (?:is|becomes) (${conditions}) for (\\d+|one) (rounds?|minutes?|hours?)\\. At the (start|end) of each of its turns, (?:it|the target|the creature) (.+?)\\.?$`, 'i'));
    if (target && Number(target[1]) > 0 && Number(target[2]) > 0 && Number(target[5].toLowerCase()==='one'?1:target[5]) > 0) {
        const initial={range:target[1],dc:target[2],ability:abilities[target[3].toLowerCase()],condition:target[4].toLowerCase()};
        const common={subject:'target',initial,edge:target[7].toLowerCase(),duration:{type:'timedExpiry',value:target[5].toLowerCase()==='one'?1:Number(target[5]),unit:target[6].toLowerCase().replace(/s$/,'')}};
        const repeat = /^(?:can |may |must )?repeat(?:s)? the saving throw, ending the effect (?:on itself )?on a success$/i.test(target[8]);
        if (repeat) return {...common,type:'save',removeOnSave:true};
        const damage = target[8].match(new RegExp(`^takes (\\d+d\\d+|\\d+) (${damageTypes}) damage$`,'i'));
        if (damage) return {...common,type:'damage',formula:damage[1],damageType:damage[2].toLowerCase()};
    }
    return null;
}
