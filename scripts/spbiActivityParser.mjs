import {parseEffects, parseEffectDuration, skills, conditions, isRollModifierReference} from './spbiEffectParser.mjs';
const abilities = {strength:'str', dexterity:'dex', constitution:'con', intelligence:'int', wisdom:'wis', charisma:'cha'};
const ability = Object.keys(abilities).join('|');
const damageType = 'acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder';
const formula = '(\\d+d\\d+|\\d+)(?:\\s*(?:\\+|plus)\\s*(your spellcasting ability modifier|your spellcasting modifier|\\d+))?';
const numbers = {a:1, an:1, one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10};
function part(base, bonus, types) {
    const dice = /^(\d+)d(\d+)$/i.exec(base);
    const extra = bonus?.includes('modifier') ? '@mod' : (bonus || '');
    return {number: dice ? Number(dice[1]) : 0, denomination: dice ? Number(dice[2]) : 0,
        bonus: dice ? extra : [base, extra].filter(Boolean).join(' + '), types};
}
function damageParts(text) {
    const re = new RegExp(`(?<![\\w])${formula}\\s+(${damageType})(?:\\s+or\\s+(${damageType}))?\\s+damage`, 'gi');
    const equal = new RegExp(`\\b(${damageType}) damage equal to ${formula}`, 'gi');
    return [
        ...[...text.matchAll(re)].map(m=>({index:m.index,value:part(m[1],m[2],[m[3],m[4]].filter(Boolean).map(s=>s.toLowerCase()))})),
        ...[...text.matchAll(equal)].map(m=>({index:m.index,value:part(m[2],m[3],[m[1].toLowerCase()])}))
    ].sort((a,b)=>a.index-b.index).map(m=>m.value);
}
const countWord = 'a|an|one|two|three|four|five|six|seven|eight|nine|ten|\\d+';
function countValue(value) { return String(numbers[value] ?? value); }
export function parseTarget(text) {
    text=text.toLowerCase();
    const area = /\b(\d+)[ -](?:foot|feet|ft\.?)[ -](?:(?:radius|long|wide|tall|high|side)[ -])?(spheres?|cones?|cubes?|cylinders?|lines?|emanations?|circles?|squares?|walls?)\b/.exec(text);
    const radius = /\b(\d+)[ -](?:foot|feet)[ -]radius\b/.exec(text);
    const length = /\b(\d+)[ -](?:feet|foot)[ -]long\b/.exec(text);
    const width = /\b(\d+)[ -](?:feet|foot)[ -]wide\b/.exec(text);
    const height = /\b(\d+)[ -](?:feet|foot)[ -](?:tall|high)\b/.exec(text);
    const thickness = /\b(\d+)[ -](?:feet|foot)[ -]thick\b/.exec(text);
    const cylinder = radius && /\bcylinder\b/.test(text);
    const line = length && /\bline\b/.test(text);
    const wall = length && /\bwall\b/.test(text);
    const count = new RegExp(`\\b(up to )?(${countWord}) (willing )?(creatures?|humanoids?|objects?|targets?)( or (?:an? )?objects?)?\\b`).exec(text);
    let affects;
    if (count) {
        const noun=count[4].replace(/s$/, '');
        const type=count[5]?'creatureOrObject':count[3]?'willing':noun==='humanoid'?'creature':noun==='target'?'any':noun;
        affects={count:countValue(count[2]),type,...(count[1]?{choice:true}:{}),...(noun==='humanoid'?{special:'Humanoid'}:{})};
    }
    if (area || radius || line || cylinder || wall) {
        const shape=area?.[2].replace(/s$/, '');
        const type=cylinder?'cylinder':line?'line':wall?'wall':shape==='emanation'?'radius':shape || 'radius';
        const template={type,size:(cylinder?radius:line||wall?length:area||radius)[1],units:'ft'};
        if (width && type==='line') template.width=width[1];
        if (thickness && type==='wall') template.width=thickness[1];
        if (height && ['cylinder','wall'].includes(type)) template.height=height[1];
        const areas=new RegExp(`\\b(${countWord}) \\d+[ -](?:feet|foot)[ -](?:radius[ -])?(?:spheres|cubes|cylinders|cones|lines|walls)\\b`).exec(text);
        if (areas) template.count=countValue(areas[1]);
        // In an area, a reference to a creature is not a limit of one target.
        if (!count?.[1] && /\b(?:each|every|all|any) creatures?\b|\ba creature (?:enters|starts|ends)\b/.test(text)) affects={type:'creature'};
        return {template,...(affects?{affects}:{})};
    }
    if (affects) return {affects};
}
export function parseSpellRange(text) {
    const match=/\brange:[ \t]*(?:(\d+)[ \t-]*)?(self|touch|feet|foot|ft\.?|miles?|sight|special(?:, see below)?|varies|unlimited)(?:[ \t]*\(([^)\n]+)\))?/i.exec(text);
    if (!match) return;
    const unit=match[2].toLowerCase();
    const units=/^(?:feet|foot|ft)/.test(unit)?'ft':unit.startsWith('mile')?'mi':unit==='unlimited'?'any':['self','touch'].includes(unit)?unit:'spec';
    return {match:match[0],range:{value:match[1] || null,units},target:match[3]?parseTarget(match[3]):undefined};
}
function applyScaling(actions, scaling, level) {
    const half=/(?:each|every) two (?:spell )?(?:slot )?levels/.test(scaling);
    const perSlot=half || /(?:each|every|per) (?:spell )?slot level|for each level|per level/.test(scaling);
    if (Number(level)!==0 && !perSlot) return;
    const all=[...new Set(actions.flatMap(a=>a.parts))];
    // Explicit cantrip progressions may describe multiple independently
    // scaling damage rolls. Only infer scaling for unambiguous die sizes.
    if (Number(level)===0 && /\b(?:5th level|level 5)\b/.test(scaling)
        && /\b(?:11th level|level 11)\b/.test(scaling) && /\b(?:17th level|level 17)\b/.test(scaling)) {
        const dice=[...scaling.matchAll(/\b(\d+)d(\d+)\b/g)];
        for (const p of all) {
            if (!p.number || all.filter(q=>q.denomination===p.denomination).length!==1) continue;
            if ([2,3,4].every(n=>dice.some(m=>Number(m[1])===n*p.number && Number(m[2])===p.denomination))) {
                p.scaling={mode:'whole',number:p.number};
            }
        }
    }
    const scale=/(?:increases? by|additional|extra)\s+(\d+)d(\d+)(?:\s+([a-z]+))?/.exec(scaling);
    if (scale) {
        const candidates=all.filter(p=>p.denomination===Number(scale[2]) && (!scale[3] || !damageType.split('|').includes(scale[3]) || p.types.includes(scale[3])));
        if (candidates.length===1) candidates[0].scaling={mode:half?'half':'whole',number:Number(scale[1])};
    } else if (Number(level)===0 && all.length===1) {
        const progression=[...scaling.matchAll(/\b([234])d(\d+)\b/g)];
        const p=all[0];
        if (progression.length===3 && progression.every((m,i)=>Number(m[1])===p.number*(i+2) && Number(m[2])===p.denomination)) p.scaling={mode:'whole',number:p.number};
    }
    const fixed=/(?:damage|healing|hit points) increases? by (\d+)\b(?!d)/.exec(scaling);
    if (!scale && fixed && all.length===1) all[0].scaling={mode:half?'half':'whole',number:0,formula:fixed[1]};
    const extra=new RegExp(`(?:additional|extra|more) (${countWord}) (?:creatures?|humanoids?|targets?|rays?|beams?|darts?)|(${countWord}) (?:additional|extra|more) (?:creatures?|humanoids?|targets?|rays?|beams?|darts?)`).exec(scaling);
    const projectile=actions.find(a=>a.projectiles);
    const candidates=actions.filter(a=>a.target?.affects?.count);
    const a=projectile || (candidates.length===1?candidates[0]:undefined);
    if (a && (extra || (Number(level)===0 && projectile && /two beams.*three beams.*four beams/.test(scaling)))) {
        const n=extra?Number(countValue(extra[1]||extra[2])):1;
        const base=Number(a.target.affects.count);
        if (base && n) a.target.affects.count=`${base} + ${n===1?'':`${n} * `}${half?'floor(@scaling.increase / 2)':'@scaling.increase'}`;
    }
    const dimension=/\b(radius|length|width|height|thickness) increases? by (\d+) (?:feet|foot)\b/.exec(scaling);
    const templates=[...new Set(actions.map(a=>a.target?.template).filter(Boolean))];
    if (dimension && templates.length===1) {
        const key=['radius','length'].includes(dimension[1])?'size':dimension[1]==='thickness'?'width':dimension[1];
        const t=templates[0];
        if (Number(t[key])) t[key]=`${t[key]} + ${dimension[2]} * ${half?'floor(@scaling.increase / 2)':'@scaling.increase'}`;
    }
}
export function parseActivities(description, level, spellTarget, spellDuration) {
    const text = description.replace(/<[^>]+>/g,' ').replace(/[*_]/g,'').replace(/[–—−]/g,'-').replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim().toLowerCase();
    const header = text.search(/\b(?:at higher levels|using a higher-level spell slot|cantrip upgrade|using a higher level spell slot|(?:the spell.s |this spell.s |the )damage increases (?:by|when|to)[^.!?]*?(?:5th level|level 5)|the spell creates more than one beam)\b/);
    const threshold = Number(level) === 0 ? text.search(/\b(?:at|when you reach|starting at) (?:character )?(?:5th level|level 5)\b/) : -1;
    const split = header < 0 ? threshold : threshold < 0 ? header : Math.min(header, threshold);
    let body = split < 0 ? text : text.slice(0,split);
    const scaling = split < 0 ? '' : text.slice(split);
    // Delayed damage is not a damage part of the initial attack. Keep the
    // trigger text for manual resolution and remove it from the roll parser.
    const delayed = [];
    body = body.replace(/\b(?:if|when|whenever|the first time) (?:the target|that target|that creature|the creature|it|a creature affected by this spell) (?:(?:willingly|voluntarily|ever|subsequently|then|also) )*(?:moves?\b|provokes? (?:an? |any )?(?:opportunity attacks?|attacks? of opportunity)\b|uses? (?:its|their) movement\b)[^.!?]*[.!?]?/g, sentence => {
        if (!damageParts(sentence).length) return sentence;
        delayed.push(sentence);
        return ' ';
    });
    const marker = new RegExp(`\\b(melee|ranged) spell attack\\b|\\b(${ability}) saving throw\\b|\\b(${ability})(?: \\(([^)]+)\\))? (?:ability )?check\\b`, 'gi');
    const matches = [...body.matchAll(marker)].filter(m => !isRollModifierReference(body, m.index));
    const actions = [];
    for (let i=0;i<matches.length;i++) {
        const m = matches[i];
        const end = matches[i+1]?.index ?? body.length;
        const section = body.slice(m.index,end);
        // A DC often occurs immediately before the roll marker.
        const prefix = body.slice(i ? matches[i-1].index + matches[i-1][0].length : 0,m.index).split(/[.!?;]/).pop();
        const dc = /\bdc\s+(\d+)\b/.exec(prefix + ' ' + section);
        const parts = damageParts(section);
        const a = {parts, target:parseTarget(prefix + ' ' + section.split(/[.!?;]/)[0])};
        const nearby = /within (\d+) feet/.exec(prefix);
        if (nearby && m[2] && i && matches[i-1][1]) a.target={template:{type:'sphere',size:nearby[1],units:'ft'}};
        if (m[1]) Object.assign(a,{type:'attack', attack:m[1]});
        else if (m[2]) Object.assign(a,{type:'save', ability:abilities[m[2]], dc:dc?.[1], half:/half (?:as much|the) damage|half damage|half as much on a success/.test(section)});
        else {
            Object.assign(a,{type:'check', ability:abilities[m[3]], skill:skills[m[4]], dc:dc?.[1]});
            // An affected creature can spend its own action to escape a condition.
            // This is a manual follow-up, not a second cast by the spellcaster.
            const escape=new RegExp(String.raw`^\s*while (?:${conditions})(?: in this way)?[,]? (?:the creature|the target|it) (?:can|may) use (?:its|their) (action|bonus action) to make (?:a|an)\s*$`).exec(prefix);
            if (i>0 && escape && !parts.length && /^(?:strength|dexterity|constitution|intelligence|wisdom|charisma)(?: \([^)]+\))? (?:ability )?check against your spell save dc\b/.test(section)) {
                Object.assign(a,{name:'Escape Check',secondary:true,activation:escape[1]==='action'?'action':'bonus',spellDC:true,
                    trigger:prefix.trim()+' '+section.split(/[.!?;]/)[0]+'. Resolve only when the affected creature attempts to escape; on success follow the spell description.',target:{affects:{type:'creature',count:'1'}}});
            }
        }
        // Repeated saves without additional damage are not additional casts.
        if (a.type==='save' && !parts.length && actions.some(x=>x.type==='save' && x.ability===a.ability)) continue;
        actions.push(a);
    }
    const heals = new RegExp(`${formula}\\s+(temporary hit points|hit points)`, 'gi');
    for (const m of body.matchAll(heals)) {
        const before = body.slice(Math.max(0,m.index-100),m.index);
        if (!/\b(?:regains?|restores?|heals?|gains?|receives?|recover[s]?)\b[^.!?]*$/.test(before)) continue;
        actions.push({type:'heal', target:parseTarget(before), parts:[part(m[1],m[2],[m[3].startsWith('temporary')?'temphp':'healing'])]});
    }
    const healsEqual = new RegExp(`\\b(?:regains?|restores?|gains?|receives?|recovers?) (?:a number of )?(temporary hit points|hit points) equal to ${formula}`, 'gi');
    for (const m of body.matchAll(healsEqual)) {
        const before=body.slice(Math.max(0,m.index-100),m.index);
        actions.push({type:'heal',target:parseTarget(before),parts:[part(m[2],m[3],[m[1].startsWith('temporary')?'temphp':'healing'])]});
    }
    if (!matches.length) {
        const parts = damageParts(body);
        if (parts.length) actions.unshift({type:'damage',parts});
    }
    if (!actions.length) actions.push({type:'utility',parts:[]});
    if (actions.length===1) {
        const fullTarget=parseTarget(body);
        if (fullTarget?.template) actions[0].target=fullTarget;
        else actions[0].target ??= fullTarget;
    }
    for (const a of actions) {
        if (!a.target && a.type==='heal' && /\byou (?:gain|regain|recover)\b/.test(body)) a.target={affects:{type:'self'}};
    }
    // The Range header can specify an area that is not repeated in the description.
    if (spellTarget?.template) {
        const initial=actions[0];
        if (!initial.target?.template) {
            initial.target={...spellTarget,...initial.target};
            if (!initial.target.affects?.choice) initial.target.affects={type:initial.target.affects?.type || 'creature'};
        } else if (initial.target.template.type===spellTarget.template.type) {
            initial.target.template={...spellTarget.template,...initial.target.template};
        }
    }
    // Projectiles are separate rolls, not additional damage dice.
    const projectile=new RegExp(`\\b(${countWord}) (?:glowing |magical |fiery |of fire )?(darts|rays|beams)\\b`).exec(body);
    const projectileAction=actions.find(a=>['attack','damage'].includes(a.type));
    if (projectileAction && (projectile || /\ba beam\b/.test(body) && /two beams/.test(scaling))) {
        projectileAction.projectiles=true;
        projectileAction.target={affects:{type:'creature',count:projectile?countValue(projectile[1]):'1',choice:true}};
    }
    // Repeated damage from an enduring area is a separate manual resolution.
    const recurring=/\b(?:starts? (?:its|their) turn|enters? (?:the|that) (?:area|sphere|cylinder|emanation)|ends? (?:its|their) turn|(?:start|end) of (?:its|their) turn)\b/.test(body);
    if (recurring && actions.length===1 && ['save','damage'].includes(actions[0].type) && actions[0].target?.template) {
        const effect=actions[0];
        effect.target={...effect.target,affects:{type:'creature'}};
        effect.secondary=true;
        effect.name='Resolve Damage';
        effect.noTemplatePrompt=true;
        actions.unshift({type:'utility',name:'Cast',parts:[],target:effect.target});
    }
    const repeatAttack=/\b(?:as a (bonus action|action) on (?:each of )?your (?:subsequent|later) turns|as a (bonus action|action) on your turn|on (?:each of )?your (?:subsequent|later) turns,? (?:you can|you may) (?:use|take) (?:a|your) (bonus action|action))\b/.exec(body);
    if (repeatAttack && actions.length===1 && actions[0].type==='attack' && /(?:repeat the attack|make (?:the|another) attack|attack again)/.test(body)) {
        const initial=actions[0];
        actions.push({...initial,name:'Repeat Attack',secondary:true,activation:(repeatAttack[1]||repeatAttack[2]||repeatAttack[3])==='bonus action'?'bonus':'action'});
    }
    for (let i=1;i<actions.length;i++) {
        const a=actions[i];
        // Explicit alternative cast modes retain their own slot consumption.
        if (!/(?:choose|select) (?:one of (?:the following|these)|either|one (?:option|effect))|one of the following (?:effects|options)/.test(body)) a.secondary=true;
        if (a.secondary && actions[i-1].type==='attack' && a.type==='save') a.name='Secondary Saving Throw';
    }
    for (const trigger of delayed) {
        const parts = damageParts(trigger);
        const duration = parseEffectDuration(trigger);
        const source = actions.find(a=>a.type==='attack' || a.type==='save');
        const name = /opportunity attacks?|attacks? of opportunity/.test(trigger)?'Opportunity Attack Damage':'Movement Damage';
        if (source && duration) {
            const removal = /(?:the spell|the effect) ends\b/.test(trigger) ? ' Remove this effect after resolving the conditional damage.' : '';
            (source.effects ??= []).push({type:/opportunity attacks?|attacks? of opportunity/.test(trigger)?'opportunityAttackProvoked':'voluntaryMovement', name:'Conditional Damage', description:`${trigger} Resolve manually using the ${name} activity.${removal}`, duration});
        }
        actions.push({type:'damage',name,parts,secondary:true,trigger,target:{affects:{type:'creature',count:'1'}}});
    }
    const effects=parseEffects(body,actions,spellDuration,spellTarget);
    if (effects.length) (actions.find(a=>!a.secondary).effects ??= []).push(...effects);
    applyScaling(actions,scaling,level);
    return {actions,target:actions[0].target};
}
