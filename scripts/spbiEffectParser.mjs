// Semantic parser: no Foundry data paths, flags or module checks here.
export const skills = {athletics:'ath', acrobatics:'acr', 'sleight of hand':'slt', stealth:'ste', arcana:'arc', history:'his', investigation:'inv', nature:'nat', religion:'rel', 'animal handling':'ani', insight:'ins', medicine:'med', perception:'prc', survival:'sur', deception:'dec', intimidation:'itm', performance:'prf', persuasion:'per'};
const skillName=Object.keys(skills).join('|');
const skillReference=String.raw`(?:(?:strength|dexterity|constitution|intelligence|wisdom|charisma) \((${skillName})\)|(${skillName}))`;
// A roll mentioned as the subject of a modifier is not a request to roll it.
export function isRollModifierReference(body, index) {
    const prefix=body.slice(0,index).split(/[.!?;]/).pop();
    const modifier=/\b(?:advantage|disadvantage) on\b([^.!?;]*)$/.exec(prefix);
    if (!modifier) return false;
    const rollReference=String.raw`(?:${skillReference}(?: (?:skill )?checks?)?|(?:strength|dexterity|constitution|intelligence|wisdom|charisma)(?: (?:ability )?checks?| saving throws?)|(?:melee |ranged )?(?:spell |weapon )?attacks?(?: rolls?)?|(?:ability |skill )?checks?|saving throws?)`;
    // Only skip references in the modifier's roll list, not a later request.
    return new RegExp(String.raw`^ (?:(?:the|its|their|your|all|next|any|a|an) )*(?:${rollReference}(?:,? (?:or|and) |, ))*$`).test(modifier[1]);
}

export const conditions = 'blinded|charmed|deafened|frightened|grappled|incapacitated|invisible|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious';
const damageTypes = 'acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder';
const subject = '(?:the target|that target|the creature|that creature|each target|each creature|a willing creature|you|its|the target\'s|the creature\'s|your|it)';
const turn = /(?:until|before) the (start|end) of (your|(?:the target|the creature|its|their)(?:'s)?) next turn\b/;
export function parseEffectDuration(text) {
    const m=turn.exec(text);
    const limit=m ? {type:'turnExpiry',subject:m[2]==='your'?'source':'target',edge:m[1]} : undefined;
    const timed=/\bfor (\d+|one) (rounds?|minutes?|hours?|days?|seconds?)\b/.exec(text);
    const timedLimit=timed ? {type:'timedExpiry',value:timed[1]==='one'?1:Number(timed[1]),unit:timed[2].replace(/s$/,'')} : undefined;
    const events=[
        ['nextWeaponAttack', /on (?:the next|(?:its|your|the target's) next) weapon attack roll\b/],
        ['nextAttack', /(?:until (?:the next time )?(?:the target|it|you) (?:makes?|make) an attack(?: roll)?|on (?:the next|its next|your next|the target's next) attack roll)\b(?!\s+against)/],
        ['nextHit', /until (?:the next time )?(?:the target|it|you) hits? with an attack\b/],
        ['isAttacked', /until (?:the next time )?(?:the target|it|you) (?:is|are) attacked\b/],
        ['isDamaged', /until (?:the next time )?(?:the target|it|you) takes? damage\b/],
        ['nextSpell', /until (?:the next time )?(?:the target|it|you) casts? a spell\b/],
        ['nextReaction', /until (?:the next time )?(?:the target|it|you) takes? a reaction\b/],
        ['nextSuccessfulSave', /until (?:the next time )?(?:the target|it|you) succeeds? on a saving throw\b/],
        ['nextSave', /until (?:the next time )?(?:the target|it|you) makes? a saving throw\b/],
        ['movementExpiry', /until (?:the next time )?(?:the target|it|you) moves?\b(?!\s+(?:willingly|voluntarily|at least|more than|\d))/]
    ];
    const event=events.find(([,re])=>re.test(text));
    if (event) {
        const found=event[1].exec(text);
        const match=found[0];
        // A qualified event is not equivalent to the generic DAE expiry.
        const tail=text.slice(found.index+match.length);
        if (/^\s+(?:against|from|by|with|using|of|to|into|out of|away|at least|more than|willingly|voluntarily|\d)/.test(tail)) return {type:'qualifiedEvent',subject:/\b(?:you|your)\b/.test(match)?'source':'target',limit:limit || timedLimit};
        return {type:event[0],subject:/\b(?:you|your)\b/.test(match)?'source':'target',limit:limit || timedLimit};
    }
    return limit || timedLimit;
}
export function parseEffects(body, actions, spellDuration, spellTarget) {
    // Multiple primary rolls, recurring areas and alternative choices need
    // contextual binding; do not attach a guessed effect to the wrong roll.
    const primary=actions.filter(a=>!a.secondary);
    if (primary.length!==1 || primary[0].target?.template || spellTarget?.template) return [];
    const action=primary[0];
    if (actions.some(a=>a.secondary && !a.trigger) || /\b(?:choose (?:one(?! (?:creature|target|humanoid|object)\b)|either)|one of the following|repeat the saving throw|repeat this saving throw|can (?:make|repeat) (?:another|the|this) saving throw)\b/.test(body)) return [];
    const results=[];
    const spellHasDuration=Number(spellDuration?.value)>0 && /^(?:round|minute|hour|day|month|year)$/.test(spellDuration?.units);
    let failedSave=false;
    const namedEffects=new Set();
    for (const raw of body.split(/[.!?;]+/)) {
        const sentence=raw.trim();
        if (/\b(?:saving throw|on a success|on a successful save)\b/.test(sentence)) failedSave=false;
        if (/\b(?:on a failed save|on a failure|if (?:the target|it|the creature) fails)\b/.test(sentence)) failedSave=true;
        const combined=/^whenever (?:a|the|each) target( that fails (?:this|the) saving throw)? makes an attack roll or a saving throw before the spell ends, (?:the target|it) (?:can|must) roll (?:a )?(\d*d\d+) and (add|subtract) the number rolled (?:to|from) the attack roll or saving throw$/.exec(sentence);
        if (combined && spellHasDuration && ((action.type==='save' && combined[1]) || (action.type==='utility' && !combined[1]))) {
            const value=(combined[3]==='subtract'?'-':'')+(combined[2].startsWith('d')?'1':'')+combined[2];
            const duration={type:'timedExpiry',value:Number(spellDuration.value),unit:spellDuration.units};
            for (const type of ['attackBonus','saveBonus']) results.push({type,value,subject:'target',duration,description:sentence});
            continue;
        }
        // A named condition defined by the spell is not a system status. Bind
        // its definition only to a preceding, explicit application to the target.
        const applied=/\b(?:the target|the creature|it)\b[^.!?;]*?\b(?:is inflicted with|is afflicted with|gains|suffers) ([a-z][a-z -]*?)(?:,|$)/.exec(sentence);
        if (applied && !/\b(?:or|if|unless|instead)\b/.test(applied[0])) namedEffects.add(applied[1].trim());
        const named=/^(?:a|the|any) creature (?:affected by|afflicted with|with) (.+?) (?:has|gains) /.exec(sentence);
        const skillMode=new RegExp(String.raw`^(?:on a hit,? )?(?:${subject}|(?:a|the|any) creature (?:affected by|afflicted with|with) [a-z -]+?) (?:has|have|gains?) (advantage|disadvantage) on (?:(?:the|its|their|your) )?(?:(next) |all )?((?:${skillReference})(?: (?:or|and) ${skillReference})*)(?: skill)? checks?\b(.*)$`).exec(sentence);
        if (skillMode) {
            const self=(action.target?.affects?.type || spellTarget?.affects?.type)==='self';
            const caster=/^(?:on a hit,? )?you\b/.test(sentence);
            const explicitTarget=named ? namedEffects.has(named[1]) : /^(?:on a hit,? )?(?:the target|that target|the creature|that creature|each target|each creature)\b/.test(sentence);
            const limit=parseEffectDuration(sentence) || (/\b(?:for the duration|until the spell ends)\b/.test(sentence) && spellHasDuration ? {type:'timedExpiry',value:Number(spellDuration.value),unit:spellDuration.units} : undefined);
            const tail=skillMode.at(-1);
            // Do not widen qualified or optional rolls into unconditional effects.
            const scope=/^(?: (?:they|it|you) (?:make|makes))?(?: (?:before|until) the (?:start|end) of (?:your|(?:the target|the creature|its|their)(?:'s)?) next turn| for (?:\d+|one) (?:rounds?|minutes?|hours?|days?|seconds?)| for the duration| until the spell ends)?$/.test(tail);
            if (scope && limit && !(skillMode[2] && /\band\b/.test(skillMode[3])) && (self?caster:explicitTarget) && (action.type!=='save' || failedSave)) {
                const selected=[...skillMode[3].matchAll(new RegExp(skillReference,'g'))].map(m=>skills[m[1]||m[2]]);
                const duration=skillMode[2]?{type:'nextSkill',skills:[...new Set(selected)],limit}:limit;
                results.push({type:'skillMode',skills:[...new Set(selected)],value:skillMode[1]==='advantage'?1:-1,subject:self?'source':'target',duration,description:sentence,...(named?{name:named[1].replace(/\b[a-z]/g,c=>c.toUpperCase())}:{})});
                continue;
            }
        }
        if (!sentence || /\b(?:unless|instead|or|if|when|whenever|while|only|can't|cannot|doesn't|does not|not|no longer|on a success|on a successful save)\b/.test(sentence.replace(/\bif (?:the target|it|the creature) fails\b/,''))) continue;
        if (action.type==='save' && !failedSave) continue;
        // Do not infer the recipient of a caster/target mixed effect.
        const self=(action.target?.affects?.type || spellTarget?.affects?.type)==='self';
        const isSelf=/^(?:on a hit,? )?you (?:gain|have|are|become|get)\b|\byour (?:ac|speed|armor class)\b/.test(sentence);
        if (!self && (isSelf || /\byou (?:gain|have|are|become|get)\b|\byour (?:ac|speed|armor class)\b/.test(sentence))) continue;
        if (self && /\b(?:the target|the creature|each target|each creature)\b/.test(sentence)) continue;
        const duration=parseEffectDuration(sentence) || (/\b(?:for (?:the duration|(?:the spell's|this spell's|its) duration)|until the spell ends)\b/.test(sentence) && spellHasDuration ? {type:'timedExpiry',value:Number(spellDuration.value),unit:spellDuration.units} : undefined);
        const add=(type,data={})=>{
            if (!duration && !(type==='condition' && data.condition==='prone')) return;
            if (duration?.subject && !['turnExpiry','timedExpiry'].includes(duration.type) && duration.subject!==(self?'source':'target')) return;
            results.push({type,...data,subject:self?'source':'target',duration,description:sentence});
        };
        let m;
        m=new RegExp(`\\b${subject} (?:is|are|becomes?|has the|have the|is knocked|is rendered) (${conditions})(?: condition)?\\b`).exec(sentence);
        // The second coordinated predicate may inherit the explicit target:
        // 'the target takes damage and is restrained'. Do not match other subjects.
        if (!m) m=new RegExp(String.raw`\b${subject} takes? [^,;.!?]+? damage(?:,)? and (?:is|are|becomes?|is knocked|is rendered) (${conditions})\b`).exec(sentence);
        if (m && !/\b(?:immune to|immunity to)\b/.test(sentence)) add('condition',{condition:m[1]});
        m=/\b(?:the target's|the creature's|its|your) speed (?:is |becomes? )?(?:reduced|decreased|increased) by (\d+) (?:feet|foot)\b/.exec(sentence);
        if (m) add('movementBonus',{value:(/increased/.test(m[0])?1:-1)*Number(m[1])});
        m=/\b(?:the target's|the creature's|its|your) speed (?:is |becomes? )?(halved|doubled|0|zero)\b/.exec(sentence);
        if (m) add('movementMultiplier',{value:m[1]==='halved'?0.5:m[1]==='doubled'?2:0});
        m=new RegExp(`\\b${subject} (?:gains?|has|have) (?:a )?(flying|swimming|climbing|burrowing) speed of (\\d+) feet\\b`).exec(sentence);
        if (m) add('movementSpeed',{movement:m[1],value:Number(m[2])});
        m=new RegExp(`\\b${subject} (?:gains?|has|have) (?:a )?([+-]?\\d+) (bonus|penalty) to (?:its |your |the target's )?(?:ac|armor class)\\b`).exec(sentence);
        if (m) add('armorClass',{value:(m[2]==='penalty'?-1:1)*Math.abs(Number(m[1]))});
        m=new RegExp(`\\b${subject} (?:gains?|has|have|is|are) (resistance|immunity|vulnerability|resistant|immune|vulnerable) to (${damageTypes}) damage\\b`).exec(sentence);
        if (m) add(({resistance:'damageResistance',resistant:'damageResistance',immunity:'damageImmunity',immune:'damageImmunity',vulnerability:'damageVulnerability',vulnerable:'damageVulnerability'})[m[1]],{damageType:m[2]});
        m=new RegExp(`\\b${subject} (?:gains?|has|have|is|are) (?:immunity|immune) to (?:the )?(${conditions})(?: condition)?\\b`).exec(sentence);
        if (m) add('conditionImmunity',{condition:m[1]});
        m=new RegExp(`\\b${subject} (?:gains?|has|have) (blindsight|darkvision|tremorsense|truesight) (?:out )?to (?:a range of )?(\\d+) feet\\b`).exec(sentence);
        if (m) add('sense',{sense:m[1],value:Number(m[2])});
        m=new RegExp(`\\b${subject} (?:has|have|gains?) (advantage|disadvantage) on (?:the next|its next|your next|the target's next) (weapon )?attack roll\\b`).exec(sentence);
        if (m && ['nextAttack','nextWeaponAttack'].includes(duration?.type) && !/\b(?:against|using|made by|made against)\b/.test(sentence)) add('attackMode',{value:m[1]==='advantage'?1:-1,attackType:m[2]?'weapon':'all'});
        m=new RegExp(`\\b${subject} (?:has|have|gains?) (advantage|disadvantage) on (?:all )?(attack rolls|saving throws|ability checks)\\b`).exec(sentence);
        if (m && !/\b(?:against|with|using|made by|made against)\b/.test(sentence)) add(({ 'attack rolls':'attackMode','saving throws':'saveMode','ability checks':'checkMode'})[m[2]],{value:m[1]==='advantage'?1:-1});
        m=new RegExp(`\\b${subject} (?:gains?|has|have) (?:a )?([+-]?\\d+(?:d\\d+)?) (bonus|penalty) (?:to|on) (?:all )?(attack rolls|saving throws|ability checks)\\b`).exec(sentence);
        if (m && !/\b(?:against|with|using|made by|made against)\b/.test(sentence)) add(({'attack rolls':'attackBonus','saving throws':'saveBonus','ability checks':'checkBonus'})[m[4]],{value:(m[3]==='penalty'?'-':'')+m[2].replace(/^[+-]/,'')});
    }
    return results;
}
